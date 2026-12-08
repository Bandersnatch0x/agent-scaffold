#!/usr/bin/env node
// scaffold-stamp: agent-scaffold/templates/runtime/merge-executor.mjs@{{template-commit}}
// 运行辅助资产(与装配模板成对):条件合并执行器——评估入口 next:['refresh_platform','conditional_write'] 的第二步。
//
// 位置(#34):评估入口的 eligible 是执行的必要条件,不是执行许可。本件每次动作前自己重读平台,
// 并用条件写入保证「读到的就是我写的」。宿主 CLI 的 --match-head-commit 只守 head;
// base 无原语可守,只能靠重读后的显式比较(见 execute 的 pin 失配段)。任一变化即拒绝,不顺延。
//
// 凭据(#44):由宿主既有已认证 CLI 提供;本组件不建凭据存储、不持有令牌。
// 进程边界(#44):本件是独立进程,吃标准输入;平台读数由观察器(scripts/platform-observer.mjs)
// 以独立进程产出,本件不重复实现平台读取。
//
// 结果四态:merged / merged_by_other / refused / unknown。判定依据是**合并动作后的回读**,不是命令退码。
// 运行日志(#44):每次发起条件写入都写一份人可见日志;STOP 是本地预检信号,控制面重验证才是写入授权的权威叫停。
// 承重门:平台读数之后、创建写入意图之前再次向控制面确认完整回执,匹配原 runId/taskId/目标/pin/method
// 与 attempt/fence;拒绝即零意图零写入。回执只证明签发时刻,不收回已发出的网络请求。
//
// 用法:node scripts/merge-executor.mjs < input.json    # 输入为评估入口的输出(须 state=eligible 且带 pin)

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assess, authorizationMac, parseAuthorizationTime, verifyAuthorization } from './automation-policy.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OBSERVER = fileURLToPath(new URL('./platform-observer.mjs', import.meta.url));
const DEFAULT_LOG_DIR = join(ROOT, '.agents', 'merge-runs');
const CLI_TIMEOUT_MS = 20_000;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const MAX_INPUT_BYTES = 1024 * 1024;
const MERGE_FLAG = { merge: '--merge', squash: '--squash', rebase: '--rebase' };
const CODES = { merged: 0, merged_by_other: 0, refused: 3, unknown: 4, invalid: 2 };
const STOP_FILE = 'STOP';
const TERMINAL_STATES = new Set(['merged', 'merged_by_other', 'refused', 'unknown']);

const result = (state, reason, extra = {}) => ({ state, reason, action: 'merge', performed: [], ...extra });
const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => typeof v === 'string' && v.length > 0 && v.length <= 1024 && v === v.trim();
const repo = (v) => typeof v === 'string' && v.length <= 256 && /^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i.test(v);
const sha = (v) => typeof v === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(v);
const stable = (v) => Array.isArray(v)
  ? `[${v.map(stable).join(',')}]`
  : v && typeof v === 'object'
    ? `{${Object.keys(v).sort().map((key) => `${JSON.stringify(key)}:${stable(v[key])}`).join(',')}}`
    : JSON.stringify(v);
const sameTarget = (a, b) => Boolean(a && b) && stable(a) === stable(b);
const targetOf = (grant, taskId, pr) => Array.isArray(grant?.targets)
  ? grant.targets.filter((target) => target?.taskId === taskId && target?.pr === pr)
  : [];

/** pin 级副作用屏障的键,不随运行或尝试改变;结果归属另由 MAC 内的完整 identity 确定。 */
export function executionId(pin) {
  return createHash('sha256').update([pin.repo, pin.pr, pin.headSha, pin.baseSha].join('\n')).digest('hex').slice(0, 16);
}

/** 跑宿主 CLI。`.mjs/.cjs/.js` 视为测试桩,以 node 拉起——Windows 无法把脚本当可执行件直接 spawn。 */
function spawnCli(cli, args, options = {}) {
  const script = /\.(?:mjs|cjs|js)$/i.test(cli);
  return spawnSync(script ? process.execPath : cli, script ? [cli, ...args] : args, {
    encoding: 'utf8', timeout: CLI_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES,
    env: options.env ?? process.env, input: options.input,
  });
}

/**
 * 写入前重验证:把原 token、期望 attempt/fence、method 与 pin 交给控制面。
 * 固定 argv + stdin JSON,不拼 shell;控制面拒绝时返回 {state,reason},失败关闭。
 */
function reauthorizeBeforeWrite(expected, options, cli) {
  if (options.reauthorize) return options.reauthorize(expected);
  if (options.readAuthorization) {
    const token = options.readAuthorization(expected.token, expected);
    return token ? { token } : { state: 'unknown', reason: 'authorization_revalidation_unavailable' };
  }
  const revalidator = options.authRevalidator ?? process.env.AGENT_SCAFFOLD_AUTH_REVALIDATOR;
  if (!revalidator) return { state: 'unknown', reason: 'authorization_revalidation_unavailable' };
  const r = spawnCli(revalidator, [
    '--run-id', expected.runId, '--task-id', expected.taskId,
    '--attempt-id', expected.attemptId, '--fence', String(expected.fence), '--expect-json',
  ], {
    env: { ...process.env, AGENT_SCAFFOLD_REPO_ROOT: ROOT },
    input: JSON.stringify({ token: expected.token, method: expected.method, pin: expected.pin }),
  });
  if (r.error || r.status === null) return { state: 'unknown', reason: 'authorization_revalidation_unavailable' };
  let parsed = null;
  try { parsed = JSON.parse(r.stdout.trim()); } catch { parsed = null; }
  if (r.status === 0 && parsed) return { token: parsed };
  if (r.status === 3 && parsed?.state === 'refused') return { state: 'refused', reason: parsed.reason ?? 'authorization_revalidation_refused' };
  if (r.status === 2 && parsed?.state === 'invalid') return { state: 'invalid', reason: parsed.reason ?? 'authorization_revalidation_invalid' };
  if (r.status === 4 && parsed?.state === 'unknown') return { state: 'unknown', reason: parsed.reason ?? 'authorization_revalidation_unknown' };
  return { state: 'unknown', reason: 'authorization_revalidation_unavailable' };
}

/** 重读平台:以独立进程调观察器,取其单行 snapshot;不可用(非零退出/超时/非 JSON)即返回 null。 */
export function readSnapshot(pin, env) {
  const r = spawnSync(process.execPath, [OBSERVER, pin.repo, String(pin.pr)], {
    encoding: 'utf8', timeout: CLI_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES, env,
  });
  if (r.error || r.status !== 0) return null;
  try { return JSON.parse(r.stdout.trim()); } catch { return null; }
}

/** 条件写入:唯一一次宿主 CLI 合并,条件含 head;失败不重试。返回退出码供归因(不是判定依据)。 */
export function mergeWrite(pin, method, cli) {
  const args = ['pr', 'merge', String(pin.pr), '--repo', pin.repo, '--match-head-commit', pin.headSha, MERGE_FLAG[method]];
  const r = spawnCli(cli, args);
  return { ok: !r.error && r.status === 0, exit: r.status ?? null, args };
}

/** 打开(必要时新建)本次执行的人可见日志,返回其路径。 */
function openLog(logDir, id, pin) {
  mkdirSync(logDir, { recursive: true });
  const path = join(logDir, `${id}.log`);
  if (!existsSync(path)) {
    writeFileSync(path, [
      '# 自动合并运行日志',
      `执行标识: ${id}`,
      `目标: ${pin.repo}#${pin.pr}`,
      `pin.headSha: ${pin.headSha}`,
      `pin.baseSha: ${pin.baseSha}`,
      `日志目录: ${logDir}`,
      `叫停: 在日志目录放置名为 ${STOP_FILE} 的文件即可阻止后续动作`,
      '---',
      '',
    ].join('\n'));
  }
  return path;
}
const logEvent = (path, msg) => appendFileSync(path, `[${new Date().toISOString()}] ${msg}\n`);

const recordPath = (logDir, id) => join(logDir, `${id}.json`);
const samePin = (a, b) => a?.repo === b?.repo && a?.pr === b?.pr && a?.headSha === b?.headSha && a?.baseSha === b?.baseSha;
const recordBody = ({ mac, ...body }) => body;
const signedRecord = (body, secret) => ({ ...body, mac: authorizationMac(body, secret) });

const IDENTITY_KEYS = ['runId', 'taskId', 'repo', 'pr', 'headSha', 'baseSha', 'attemptId', 'fence'];
const identityShape = (value) => record(value) && Object.keys(value).length === IDENTITY_KEYS.length
  && IDENTITY_KEYS.every((key) => Object.hasOwn(value, key)) && text(value.runId) && text(value.taskId)
  && repo(value.repo) && Number.isSafeInteger(value.pr) && value.pr > 0 && sha(value.headSha) && sha(value.baseSha)
  && text(value.attemptId) && Number.isSafeInteger(value.fence) && value.fence > 0;
const sameIdentity = (a, b) => IDENTITY_KEYS.every((key) => a?.[key] === b?.[key]);
const identityOf = (request, run, pin) => ({
  runId: request?.runId, taskId: request?.taskId, ...pin, attemptId: run?.attemptId, fence: run?.fence,
});
function deadlineFailure(authorization) {
  const now = Date.now();
  for (const value of [authorization.grant?.expiresAt, authorization.evidence?.expiresAt, authorization.run?.leaseExpiresAt]) {
    const expiry = parseAuthorizationTime(value);
    if (expiry === null) return result('invalid', 'authorization_time_invalid');
    if (expiry <= now) return result('refused', 'authorization_expired');
  }
  return null;
}
function bindingFailure(authorization, expected) {
  const { request, run, grant, snapshot, evidence } = authorization;
  if (!record(request) || !record(run) || !record(grant) || !record(snapshot) || !record(evidence)
    || authorization.method !== expected.method || request.action !== 'merge'
    || request.runId !== expected.runId || request.taskId !== expected.taskId
    || !samePin(request, expected.pin) || run.runId !== expected.runId
    || grant.runId !== expected.runId || grant.repo !== expected.pin.repo || !samePin(snapshot, expected.pin)) {
    return 'authorization_mismatch';
  }
  if (run.attemptId !== expected.attemptId || run.fence !== expected.fence
    || request.attemptId !== expected.attemptId || request.fence !== expected.fence) return 'authorization_attempt_mismatch';
  if (!sameIdentity(evidence, expected.identity)) return 'evidence_target_mismatch';
  const targets = targetOf(grant, expected.taskId, expected.pin.pr);
  if (targets.length === 1 && !record(targets[0].acceptance)) return 'acceptance_shape';
  if (targets.length !== 1 || !sameTarget(targets[0], expected.target)) return 'authorization_target_mismatch';
  return null;
}

function readRecord(logDir, id, pin, secret) {
  const path = recordPath(logDir, id);
  if (!existsSync(path)) return null;
  try {
    const r = JSON.parse(readFileSync(path, 'utf8'));
    if (!record(r) || r.version !== 2 || !identityShape(r.identity) || !samePin(r.identity, pin)
      || r.id !== id || r.action !== 'merge' || !samePin(r.pin, pin) || typeof r.state !== 'string') return { invalid: true };
    if (!TERMINAL_STATES.has(r.state) && r.state !== 'intent') return { invalid: true };
    const expected = authorizationMac(recordBody(r), secret);
    if (!expected || r.mac !== expected) return { invalid: true };
    return r;
  } catch {
    return { invalid: true };
  }
}

function persistRecord(logDir, id, body, secret) {
  const path = recordPath(logDir, id);
  const temp = `${path}.tmp-${process.pid}`;
  writeFileSync(temp, `${JSON.stringify(signedRecord(body, secret))}\n`, { flag: 'w' });
  renameSync(temp, path);
}

function createIntent(logDir, id, pin, identity, secret) {
  const path = recordPath(logDir, id);
  const body = { version: 2, id, identity, action: 'merge', state: 'intent', reason: 'write_started', performed: [], pin, at: new Date().toISOString() };
  try {
    writeFileSync(path, `${JSON.stringify(signedRecord(body, secret))}\n`, { flag: 'wx' });
    return true;
  } catch (error) {
    if (error?.code === 'EEXIST') return false;
    throw error;
  }
}

/** 收束:记结论行;`persist` 为真时另落终态记录(仅在已持久化意图后调用,使重跑不再产生动作)。 */
function finish(log, outcome, persist = null) {
  if (persist) persistRecord(persist.logDir, persist.id, {
    version: 2,
    id: persist.id,
    action: 'merge',
    ...outcome,
    pin: persist.pin,
    at: new Date().toISOString(),
  }, persist.secret);
  logEvent(log, `结论: ${outcome.state}(${outcome.reason})`);
  return outcome;
}

/**
 * 执行一次条件合并。输入为评估入口的输出(须 state=eligible 且带 pin)。
 * options.readPlatform(pin) 覆盖平台重读(测试注入);options.cli / options.logDir 覆盖宿主 CLI 与日志目录。
 */
export function execute(input, options = {}) {
  const logDir = options.logDir ?? process.env.MERGE_LOG_DIR ?? DEFAULT_LOG_DIR;
  const cli = options.cli ?? process.env.PLATFORM_CLI ?? 'gh';
  const authPublicKey = options.authPublicKey ?? process.env.AGENT_SCAFFOLD_AUTH_PUBLIC_KEY;
  const recordSecret = options.recordSecret ?? process.env.AGENT_SCAFFOLD_RECORD_SECRET;
  const read = options.readPlatform ?? ((pin) => readSnapshot(pin, { ...process.env, PLATFORM_CLI: cli }));

  if (!record(input) || input.state !== 'eligible' || !record(input.pin)) return result('invalid', 'not_eligible');
  const pin = input.pin;
  if (!repo(pin.repo) || !Number.isSafeInteger(pin.pr) || pin.pr < 1 || !sha(pin.headSha) || !sha(pin.baseSha)) return result('invalid', 'pin_invalid');
  const method = input.method === undefined ? 'squash' : input.method;
  if (typeof MERGE_FLAG[method] !== 'string') return result('invalid', 'method_invalid');
  if (!authPublicKey || !recordSecret) return result('invalid', 'authorization_unavailable');
  const original = verifyAuthorization(input.authorization, authPublicKey);
  if (!original) return result('invalid', 'authorization_invalid');
  const identity = identityOf(original.request, original.run, pin);
  if (!identityShape(identity)) return result('refused', 'authorization_attempt_missing');
  const targets = targetOf(original.grant, identity.taskId, pin.pr);
  if (targets.length !== 1) return result('invalid', 'authorization_target_mismatch');
  const expected = { ...identity, identity, method, pin, target: targets[0], token: input.authorization };
  const originalFailure = bindingFailure(original, expected);
  if (originalFailure) return result('invalid', originalFailure);
  const outcome = (state, reason, extra = {}) => result(state, reason, { identity, ...extra });
  const originalTimeFailure = deadlineFailure(original);
  if (originalTimeFailure) return { ...originalTimeFailure, identity };
  const refreshed = reauthorizeBeforeWrite(expected, options, cli);
  if (!refreshed?.token) return outcome(refreshed?.state ?? 'unknown', refreshed?.reason ?? 'authorization_revalidation_unavailable');
  const currentToken = refreshed.token;
  const authorization = verifyAuthorization(currentToken, authPublicKey);
  if (!authorization) return outcome('unknown', 'authorization_revalidation_invalid');
  const binding = bindingFailure(authorization, expected);
  if (binding) return outcome(binding === 'acceptance_shape' ? 'invalid' : 'refused', binding);
  const authorizedRun = authorization.run;
  const authorizedGrant = authorization.grant;
  if (authorizedRun.revoked || authorizedRun.paused || authorizedRun.budgetExceeded || authorizedRun.stopReached || authorizedRun.leaseCurrent !== true) {
    return outcome('refused', 'authorization_stopped');
  }
  const timeFailure = deadlineFailure(authorization);
  if (timeFailure) return { ...timeFailure, identity };

  const id = executionId(pin);
  const log = openLog(logDir, id, pin);

  // pin 级屏障始终保留;只有同一八要素身份的终态才属于本次调用。
  const prior = readRecord(logDir, id, pin, recordSecret);
  if (prior?.invalid) {
    logEvent(log, '运行记录校验失败:拒绝动作');
    return outcome('invalid', 'record_tampered');
  }
  if (prior) {
    if (!sameIdentity(prior.identity, identity)) {
      logEvent(log, '同 pin 记录属于另一运行或尝试:保留屏障,不回放旧结果');
      return outcome('refused', 'record_identity_mismatch');
    }
    if (prior.state === 'intent' || prior.state === 'unknown') {
      const recovery = read(pin);
      if (recovery?.state === 'MERGED') {
        return finish(log, outcome('merged_by_other', prior.state === 'intent' ? 'recovered_after_intent' : 'recovered_after_unknown'), { logDir, id, pin, secret: recordSecret });
      }
      logEvent(log, '运行意图仍未有远端终态:保留 intent,等待下次对账');
      return outcome('unknown', 'recovery_required');
    }
    logEvent(log, `幂等重放:此前已发起写入,终态 ${prior.state}(${prior.reason})`);
    return { ...prior, replayed: true };
  }

  const admission = assess({ ...authorization, authorization: currentToken }, authPublicKey);
  if (admission.state !== 'eligible' && admission.state !== 'complete') {
    logEvent(log, `重验证准入未通过(${admission.state}: ${admission.reason}):不触平台也不写入`);
    return finish(log, outcome(admission.state === 'invalid' ? 'invalid' : admission.state === 'unknown' ? 'unknown' : 'refused', admission.reason));
  }

  // 叫停:操作者回看日志后置 STOP 即可阻止后续动作。叫停不落终态记录——撤除 STOP 后同一 pin 可重跑。
  if (existsSync(join(logDir, STOP_FILE))) {
    logEvent(log, `叫停信号存在(${STOP_FILE}):拒绝动作`);
    return finish(log, outcome('refused', 'stopped'));
  }

  const before = read(pin);
  if (!before || before.state === 'UNKNOWN') {
    logEvent(log, `重读平台不可用(${before ? '结构未知' : '读数失败'}):拒绝动作,结果未知`);
    return finish(log, outcome('unknown', 'refresh_failed'));
  }
  logEvent(log, `重读平台: state=${before.state} headSha=${before.headSha} baseSha=${before.baseSha} protection=${JSON.stringify(before.protection)}`);

  if (before.state === 'MERGED') {
    logEvent(log, '写入前平台已显示已合并:不发起写入');
    return finish(log, outcome('merged_by_other', 'already_merged_before_write'));
  }
  // complete 只允许对账或重放,不能充当新写入的准入许可。
  if (admission.state === 'complete') {
    return finish(log, outcome('unknown', 'authorization_snapshot_conflict'));
  }
  if (before.headSha !== pin.headSha || before.baseSha !== pin.baseSha) {
    logEvent(log, `pin 失配(headSha ${before.headSha === pin.headSha ? '=' : '≠'} pin, baseSha ${before.baseSha === pin.baseSha ? '=' : '≠'} pin):拒绝动作`);
    return finish(log, outcome('refused', 'pin_changed'));
  }
  const prot = before.protection;
  if (!record(prot) || prot.known !== true) {
    logEvent(log, '保护条件不可知:拒绝动作');
    return finish(log, outcome('refused', 'protection_unknown'));
  }
  if (prot.satisfied !== true || prot.enforcesCurrentBase !== true) {
    logEvent(log, `保护条件不满足(${JSON.stringify(prot)}):拒绝动作`);
    return finish(log, outcome('refused', 'protection_not_satisfied'));
  }
  if (before.state !== 'OPEN') {
    logEvent(log, `平台状态非 OPEN(${before.state}):拒绝动作`);
    return finish(log, outcome('refused', 'platform_state_not_open'));
  }

  // 承重门:平台读数之后、创建写入意图之前,再向控制面确认完整回执。
  // 这里拒绝即零意图零写入;同一回执仍不证明从平台返回到网络写入的原子撤销。
  logEvent(log, `写入前控制面重验证: attempt=${expected.attemptId} fence=${expected.fence}`);
  const fresh = reauthorizeBeforeWrite(expected, options, cli);
  if (!fresh?.token) {
    const why = fresh?.reason ?? 'authorization_revalidation_unavailable';
    logEvent(log, `写入前控制面重验证拒绝(${why}):零意图零写入`);
    return finish(log, outcome(fresh?.state ?? 'unknown', why));
  }
  const freshAuthorization = verifyAuthorization(fresh.token, authPublicKey);
  if (!freshAuthorization) {
    logEvent(log, '写入前控制面回执验签失败:零意图零写入');
    return finish(log, outcome('unknown', 'authorization_revalidation_invalid'));
  }
  const freshRun = freshAuthorization.run;
  const freshGrant = freshAuthorization.grant;
  const freshBinding = bindingFailure(freshAuthorization, expected);
  if (freshBinding) return finish(log, outcome(freshBinding === 'acceptance_shape' ? 'invalid' : 'refused', freshBinding));
  if (freshGrant.expiresAt !== authorizedGrant.expiresAt) {
    logEvent(log, '写入前控制面回执改变了授权到期:零意图零写入');
    return finish(log, outcome('refused', 'authorization_expiry_changed'));
  }
  if (freshRun.revoked || freshRun.paused || freshRun.budgetExceeded || freshRun.stopReached || freshRun.leaseCurrent !== true) {
    logEvent(log, '写入前控制面回执显示运行已停止或租约失效:零意图零写入');
    return finish(log, outcome('refused', 'authorization_stopped'));
  }
  const freshTimeFailure = deadlineFailure(freshAuthorization);
  if (freshTimeFailure) return finish(log, { ...freshTimeFailure, identity });
  const freshAdmission = assess({ ...freshAuthorization, authorization: fresh.token }, authPublicKey);
  if (freshAdmission.state === 'complete') {
    logEvent(log, '写入前控制面快照显示已合并:不发起写入');
    return finish(log, outcome('merged_by_other', 'already_merged_before_write'));
  }
  if (freshAdmission.state !== 'eligible') {
    logEvent(log, `写入前完整准入未通过(${freshAdmission.state}: ${freshAdmission.reason}):零意图零写入`);
    return finish(log, outcome(freshAdmission.state === 'invalid' ? 'invalid' : freshAdmission.state === 'unknown' ? 'unknown' : 'refused', freshAdmission.reason));
  }
  logEvent(log, '写入前控制面重验证通过');

  // STOP 是本地预检信号,写入授权的硬门是紧邻此处的控制面重验证与 pin 检查。
  if (existsSync(join(logDir, STOP_FILE))) {
    logEvent(log, `写入前检测到叫停信号(${STOP_FILE}):拒绝动作`);
    return finish(log, outcome('refused', 'stopped'));
  }

  const beforeIntent = deadlineFailure(freshAuthorization) ?? deadlineFailure(original);
  if (beforeIntent) return finish(log, { ...beforeIntent, identity });
  try {
    if (!createIntent(logDir, id, pin, identity, recordSecret)) {
      logEvent(log, '并发执行已先创建运行意图:拒绝重复动作');
      return finish(log, outcome('unknown', 'concurrent_execution'));
    }
  } catch {
    logEvent(log, '运行意图无法持久化:拒绝动作');
    return finish(log, outcome('unknown', 'intent_persist_failed'));
  }

  // 持久化意图也会耗时;期限或STOP跨过这一步时保留同身份屏障,绝不发出请求。
  const callDeadlineFailure = deadlineFailure(freshAuthorization) ?? deadlineFailure(original);
  const beforeCall = existsSync(join(logDir, STOP_FILE)) ? outcome('refused', 'stopped') : callDeadlineFailure;
  if (beforeCall) return finish(log, { ...beforeCall, identity }, { logDir, id, pin, secret: recordSecret });

  // 条件写入:唯一一次。退出码只用于归因,判定一律以回读为准。
  const write = mergeWrite(pin, method, cli);
  logEvent(log, `条件写入: ${cli} ${write.args.join(' ')} → 退出码 ${write.exit}`);

  const after = read(pin);
  if (!after || after.state === 'UNKNOWN') {
    logEvent(log, '写入后回读不可用:结果未知,落终态以免二次动作');
    return finish(log, outcome('unknown', 'readback_failed', { performed: ['merge'] }), { logDir, id, pin, secret: recordSecret });
  }
  logEvent(log, `回读: state=${after.state}`);
  if (after.state === 'MERGED') {
    return finish(log, write.ok
      ? outcome('merged', 'merged', { performed: ['merge'] })
      : outcome('merged_by_other', 'merged_concurrently'), { logDir, id, pin, secret: recordSecret });
  }
  if (!write.ok) return finish(log, outcome('refused', 'write_rejected'), { logDir, id, pin, secret: recordSecret });
  return finish(log, outcome('unknown', 'write_success_but_not_merged', { performed: ['merge'] }), { logDir, id, pin, secret: recordSecret });
}

async function readInput() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_INPUT_BYTES) throw new Error('input_limit');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const HELP = [
  '标准输入接收带授权回执的评估入口输出:须 state=eligible、pin{repo,pr,headSha,baseSha} 和 authorization;可选 method(merge/squash/rebase,默认 squash)。',
  '每次动作前自行重读平台(独立进程调观察器),确认 headSha 与 baseSha 仍等于 pin;任一变化即拒绝,不顺延。',
  '条件写入用宿主 CLI 的 --match-head-commit(只守 head);base 靠重读后的显式比较。失败不重试。',
  '结果四态(判定依据是写入后的回读,不是命令退码):merged / merged_by_other / refused / unknown。',
  '退出码:0 已合并或已被他人合并,2 输入非法,3 拒绝,4 未知。',
  '运行日志落在日志目录(默认 .agents/merge-runs,可用 MERGE_LOG_DIR 覆盖);STOP 会阻止下一步预检,控制面重验证负责撤销写入授权。',
  '授权回执用 AGENT_SCAFFOLD_AUTH_PUBLIC_KEY 验签;运行记录用 AGENT_SCAFFOLD_RECORD_SECRET 校验;缺任一项时绝不写入。',
  '写入前通过 AGENT_SCAFFOLD_AUTH_REVALIDATOR 重新确认当前租约与停止状态;没有重验证器时保持未知并拒绝写入。',
  '申请新写入时,重验证器必须返回完整新签名回执,包括授权验收契约、逐项结果及60秒内完整快照;执行器复用全部准入检查。',
  '两轮重验证都以固定 argv 与 stdin 传最初已验签回执、attempt/fence、method 与 pin,不接受另一身份替换;',
  '意图前及请求前复核授权、证据和签名 run.leaseExpiresAt;同pin屏障不随attempt改变,跨身份不回放旧结果;',
  '回执的 runId/taskId/目标/pin/method/attempt/fence 必须与原回执匹配,拒绝即零意图零写入;回执不收回已发出的网络请求。',
  '凭据来自宿主既有已认证 CLI(默认 gh,可用 PLATFORM_CLI 覆盖);本组件不建凭据存储、不持有令牌。',
].join('\n');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length === 3 && process.argv[2] === '--help') {
    console.log(HELP);
  } else {
    let output;
    try {
      output = process.argv.length === 2 ? execute(await readInput()) : result('invalid', 'unexpected_arguments');
    } catch {
      output = result('invalid', 'input_invalid');
    }
    process.stdout.write(`${JSON.stringify(output)}\n`);
    process.exitCode = CODES[output.state];
  }
}
