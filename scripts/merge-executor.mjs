#!/usr/bin/env node
// 本仓自加(不在装配模板内):条件合并执行器——评估入口 next:['refresh_platform','conditional_write'] 的第二步。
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
// 运行日志(#44):每次发起条件写入都写一份人可见日志;在日志目录放置名为 STOP 的文件即可叫停后续动作。
//
// 用法:node scripts/merge-executor.mjs < input.json    # 输入为评估入口的输出(须 state=eligible 且带 pin)

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OBSERVER = join(ROOT, 'scripts', 'platform-observer.mjs');
const DEFAULT_LOG_DIR = join(ROOT, '.agents', 'merge-runs');
const CLI_TIMEOUT_MS = 20_000;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const MAX_INPUT_BYTES = 1024 * 1024;
const MERGE_FLAG = { merge: '--merge', squash: '--squash', rebase: '--rebase' };
const CODES = { merged: 0, merged_by_other: 0, refused: 3, unknown: 4, invalid: 2 };
const STOP_FILE = 'STOP';

const result = (state, reason, extra = {}) => ({ state, reason, action: 'merge', performed: [], ...extra });
const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const repo = (v) => typeof v === 'string' && v.length <= 256 && /^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i.test(v);
const sha = (v) => typeof v === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(v);

/** 「同一次执行」的标识:由 pin 四要素确定,同一 pin 恒得同一标识——它是幂等重放的键,也是日志文件名。 */
export function executionId(pin) {
  return createHash('sha256').update([pin.repo, pin.pr, pin.headSha, pin.baseSha].join('\n')).digest('hex').slice(0, 16);
}

/** 跑宿主 CLI。`.mjs/.cjs/.js` 视为测试桩,以 node 拉起——Windows 无法把脚本当可执行件直接 spawn。 */
function spawnCli(cli, args) {
  const script = /\.(?:mjs|cjs|js)$/i.test(cli);
  return spawnSync(script ? process.execPath : cli, script ? [cli, ...args] : args, {
    encoding: 'utf8', timeout: CLI_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES,
  });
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
function readRecord(logDir, id) {
  const path = recordPath(logDir, id);
  if (!existsSync(path)) return null;
  try {
    const r = JSON.parse(readFileSync(path, 'utf8'));
    return record(r) && typeof r.state === 'string' ? r : null;
  } catch {
    return null;
  }
}

/** 收束:记结论行;`persist` 为真时另落终态记录(仅在**已发起写入**后调用,使重跑不再产生动作)。 */
function finish(log, outcome, persist = null) {
  if (persist) writeFileSync(recordPath(persist.logDir, persist.id), `${JSON.stringify({ id: persist.id, ...outcome, at: new Date().toISOString() })}\n`);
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
  const read = options.readPlatform ?? ((pin) => readSnapshot(pin, { ...process.env, PLATFORM_CLI: cli }));

  if (!record(input) || input.state !== 'eligible' || !record(input.pin)) return result('invalid', 'not_eligible');
  const pin = input.pin;
  if (!repo(pin.repo) || !Number.isSafeInteger(pin.pr) || pin.pr < 1 || !sha(pin.headSha) || !sha(pin.baseSha)) return result('invalid', 'pin_invalid');
  const method = input.method === undefined ? 'squash' : input.method;
  if (typeof MERGE_FLAG[method] !== 'string') return result('invalid', 'method_invalid');

  const id = executionId(pin);
  const log = openLog(logDir, id, pin);

  // 幂等重放:此前已就同一 pin 发起过写入 ⇒ 回放其终态,绝不产生第二次合并动作。
  const prior = readRecord(logDir, id);
  if (prior) {
    logEvent(log, `幂等重放:此前已发起写入,终态 ${prior.state}(${prior.reason})`);
    return { ...prior, replayed: true };
  }

  // 叫停:操作者回看日志后置 STOP 即可阻止后续动作。叫停不落终态记录——撤除 STOP 后同一 pin 可重跑。
  if (existsSync(join(logDir, STOP_FILE))) {
    logEvent(log, `叫停信号存在(${STOP_FILE}):拒绝动作`);
    return finish(log, result('refused', 'stopped'));
  }

  const before = read(pin);
  if (!before || before.state === 'UNKNOWN') {
    logEvent(log, `重读平台不可用(${before ? '结构未知' : '读数失败'}):拒绝动作,结果未知`);
    return finish(log, result('unknown', 'refresh_failed'));
  }
  logEvent(log, `重读平台: state=${before.state} headSha=${before.headSha} baseSha=${before.baseSha} protection=${JSON.stringify(before.protection)}`);

  if (before.state === 'MERGED') {
    logEvent(log, '写入前平台已显示已合并:不发起写入');
    return finish(log, result('merged_by_other', 'already_merged_before_write'));
  }
  if (before.headSha !== pin.headSha || before.baseSha !== pin.baseSha) {
    logEvent(log, `pin 失配(headSha ${before.headSha === pin.headSha ? '=' : '≠'} pin, baseSha ${before.baseSha === pin.baseSha ? '=' : '≠'} pin):拒绝动作`);
    return finish(log, result('refused', 'pin_changed'));
  }
  const prot = before.protection;
  if (!record(prot) || prot.known !== true) {
    logEvent(log, '保护条件不可知:拒绝动作');
    return finish(log, result('refused', 'protection_unknown'));
  }
  if (prot.satisfied !== true || prot.enforcesCurrentBase !== true) {
    logEvent(log, `保护条件不满足(${JSON.stringify(prot)}):拒绝动作`);
    return finish(log, result('refused', 'protection_not_satisfied'));
  }
  if (before.state !== 'OPEN') {
    logEvent(log, `平台状态非 OPEN(${before.state}):拒绝动作`);
    return finish(log, result('refused', 'platform_state_not_open'));
  }

  // 条件写入:唯一一次。退出码只用于归因,判定一律以回读为准。
  const write = mergeWrite(pin, method, cli);
  logEvent(log, `条件写入: ${cli} ${write.args.join(' ')} → 退出码 ${write.exit}`);

  const after = read(pin);
  if (!after || after.state === 'UNKNOWN') {
    logEvent(log, '写入后回读不可用:结果未知,落终态以免二次动作');
    return finish(log, result('unknown', 'readback_failed', { performed: ['merge'] }), { logDir, id });
  }
  logEvent(log, `回读: state=${after.state}`);
  if (after.state === 'MERGED') {
    return finish(log, write.ok
      ? result('merged', 'merged', { performed: ['merge'] })
      : result('merged_by_other', 'merged_concurrently'), { logDir, id });
  }
  if (!write.ok) return finish(log, result('refused', 'write_rejected'), { logDir, id });
  return finish(log, result('unknown', 'write_success_but_not_merged', { performed: ['merge'] }), { logDir, id });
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
  '标准输入接收评估入口的输出:须 state=eligible 且带 pin{repo,pr,headSha,baseSha};可选 method(merge/squash/rebase,默认 squash)。',
  '每次动作前自行重读平台(独立进程调观察器),确认 headSha 与 baseSha 仍等于 pin;任一变化即拒绝,不顺延。',
  '条件写入用宿主 CLI 的 --match-head-commit(只守 head);base 靠重读后的显式比较。失败不重试。',
  '结果四态(判定依据是写入后的回读,不是命令退码):merged / merged_by_other / refused / unknown。',
  '退出码:0 已合并或已被他人合并,2 输入非法,3 拒绝,4 未知。',
  '运行日志落在日志目录(默认 .agents/merge-runs,可用 MERGE_LOG_DIR 覆盖);置 STOP 文件即叫停后续动作。',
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
