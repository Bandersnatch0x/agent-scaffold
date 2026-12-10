#!/usr/bin/env node
// scaffold-stamp: agent-scaffold/templates/runtime/control-plane.mjs@{{template-commit}}
// 运行辅助资产(与装配模板成对):受信控制面 CLI——授权登记、单写者尝试与租约、签发、重验证、结果对账。
//
// 信任边界:本件必须由持有仓外 control-home 与签发私钥的受信账户运行。控制账户与 worker 账户分离
// 是信任前提;同账户运行只防误操作,不构成跨身份安全边界。本件不设置 ACL、不生成生产密钥、不启动
// 常驻服务。Windows 下文件 mode 与 chmod 不实现 owner/group/others 隔离,权限只能由外部账户与 ACL 保证。
//
// 状态:每个 runId 一份签名 JSON,原子替换 + 独占 wx 锁。open('wx') 只是创建时排他,不是操作系统级
// 强租约,也不是跨账户安全边界;租约是受信账户下的逻辑状态。锁残留不按时间抢占,只能人工核实后移除。
// 回执:用 automation-policy.mjs 的 createAuthorization 签发;签发前以独立进程调 platform-observer
// 取快照,再以独立进程调 automation-policy 做完整准入。#44 边界保持。
//
// 用法:见 --help。成功时 mint/revalidate 直接输出回执对象;失败输出 {ok:false,state,reason}。

import { createHash, createPrivateKey, createPublicKey, randomUUID, sign, verify } from 'node:crypto';
import {
  closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync,
  statSync, unlinkSync, writeFileSync, writeSync,
} from 'node:fs';
import { isAbsolute, dirname, join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createAuthorization, parseAuthorizationTime, verifyAuthorization } from './automation-policy.mjs';

const OBSERVER = fileURLToPath(new URL('./platform-observer.mjs', import.meta.url));
const POLICY = fileURLToPath(new URL('./automation-policy.mjs', import.meta.url));
const MAX_INPUT_BYTES = 1024 * 1024;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const childTimeoutMs = Number(process.env.AGENT_SCAFFOLD_CHILD_TIMEOUT_MS);
const CHILD_TIMEOUT_MS = Number.isSafeInteger(childTimeoutMs) && childTimeoutMs > 0 ? childTimeoutMs : 20_000;
const MAX_LEASE_MS = 60 * 60 * 1000;
const DEFAULT_LEASE_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 1000;
const STATE_VERSION = 2;
const PHASES = new Set(['active', 'paused', 'revoked', 'stopped']);
const ATTEMPT_STATES = new Set(['active', 'unknown']);
const RESULT_STATES = new Set(['merged', 'merged_by_other', 'refused', 'unknown', 'not-merged']);
const VERDICTS = new Set(['pass', 'fail', 'unknown', 'not-run']);
const ACCEPTANCE_STATUSES = new Set(['passed', 'failed', 'unknown', 'not-run']);
const ACTIONS = new Set(['read', 'edit', 'commit', 'push', 'record', 'open-pr', 'watch', 'merge', 'run']);
const METHODS = new Set(['merge', 'squash', 'rebase']);
const STATE_KEYS = new Set([
  'version', 'runId', 'repo', 'mode', 'taskIds', 'writePaths', 'actions', 'targets', 'holds', 'stopWhen', 'expiresAt', 'limits',
  'phase', 'lease', 'attempt', 'fenceSeq', 'usage', 'evidence', 'lastResult', 'createdAt', 'updatedAt',
]);
const GRANT_KEYS = new Set(['repo', 'mode', 'taskIds', 'writePaths', 'actions', 'targets', 'holds', 'stopWhen', 'expiresAt', 'limits']);
const TARGET_KEYS = new Set(['taskId', 'pr', 'acceptance']);
const ACCEPTANCE_KEYS = new Set(['ref', 'revision', 'requirements']);
const EVIDENCE_KEYS = new Set(['runId', 'taskId', 'repo', 'pr', 'headSha', 'baseSha', 'attemptId', 'fence', 'verifierId', 'verdict', 'unresolved', 'refs', 'expiresAt', 'acceptance']);
const EVIDENCE_ACCEPTANCE_KEYS = new Set(['ref', 'revision', 'results']);
const RESULT_ITEM_KEYS = new Set(['requirementId', 'status', 'refs']);
const LIMIT_KEYS = new Set(['maxAttempts']);
const LEASE_KEYS = new Set(['owner', 'attemptId', 'fence', 'expiresAt']);
const ATTEMPT_KEYS = new Set(['runId', 'taskId', 'repo', 'pr', 'headSha', 'baseSha', 'method', 'attemptId', 'fence', 'state']);
const LAST_RESULT_KEYS = new Set(['identity', 'state', 'at']);
const IDENTITY_KEYS = new Set(['runId', 'taskId', 'repo', 'pr', 'headSha', 'baseSha', 'attemptId', 'fence']);

class ControlError extends Error {
  constructor(state, reason, extra = {}) {
    super(reason);
    this.state = state;
    this.reason = reason;
    this.extra = extra;
    this.code = state === 'invalid' ? 2 : state === 'refused' ? 3 : 4;
  }
}

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value) => typeof value === 'string' && value.length > 0 && value.length <= 1024 && value === value.trim();
const strings = (value) => Array.isArray(value) && value.every(text) && new Set(value).size === value.length;
const repo = (value) => typeof value === 'string' && value.length <= 256 && /^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i.test(value);
const sha = (value) => typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
const revision = (value) => typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value);
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const nonNegative = (value) => Number.isSafeInteger(value) && value >= 0;
const time = (value) => parseAuthorizationTime(value) !== null;
const exactKeys = (value, keys) => record(value) && Object.keys(value).every((key) => keys.has(key));
const sameJson = (a, b) => canonical(a) === canonical(b);

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function fail(reason, state = 'invalid', extra = {}) {
  throw new ControlError(state, reason, extra);
}

function ensure(condition, reason, state = 'invalid') {
  if (!condition) fail(reason, state);
}

function acceptanceShape(value) {
  return exactKeys(value, ACCEPTANCE_KEYS) && text(value.ref) && revision(value.revision)
    && strings(value.requirements) && value.requirements.length > 0;
}

function targetShape(value, taskIds) {
  return exactKeys(value, TARGET_KEYS) && text(value.taskId) && taskIds.includes(value.taskId)
    && positive(value.pr) && acceptanceShape(value.acceptance);
}

function writePathShape(value) {
  if (!text(value) || isAbsolute(value)) return false;
  const parts = value.split(/[\\/]+/);
  return parts.length > 0 && parts.every((part) => part !== '' && part !== '..');
}

function evidenceShape(value) {
  if (!exactKeys(value, EVIDENCE_KEYS)) return false;
  if (!text(value.runId) || !text(value.attemptId) || !positive(value.fence)) return false;
  if (!text(value.taskId) || !repo(value.repo) || !positive(value.pr) || !sha(value.headSha) || !sha(value.baseSha)) return false;
  if (!text(value.verifierId) || !VERDICTS.has(value.verdict) || !nonNegative(value.unresolved) || !strings(value.refs)) return false;
  if (!time(value.expiresAt) || !exactKeys(value.acceptance, EVIDENCE_ACCEPTANCE_KEYS)) return false;
  if (!text(value.acceptance.ref) || !revision(value.acceptance.revision) || !Array.isArray(value.acceptance.results)) return false;
  return value.acceptance.results.every((item) => exactKeys(item, RESULT_ITEM_KEYS)
    && text(item.requirementId) && ACCEPTANCE_STATUSES.has(item.status) && strings(item.refs));
}

function coversAcceptance(evidence, acceptance) {
  const results = evidence.acceptance.results;
  const covered = new Set(results.map((item) => item.requirementId));
  if (covered.size !== results.length || covered.size !== acceptance.requirements.length) return false;
  if (!acceptance.requirements.every((id) => covered.has(id))) return false;
  if (evidence.acceptance.ref !== acceptance.ref || evidence.acceptance.revision !== acceptance.revision) return false;
  return results.every((item) => {
    if (item.refs.some((ref) => !evidence.refs.includes(ref))) return false;
    if (item.status === 'passed') return item.refs.length > 0;
    return true;
  });
}

function identityShape(value) {
  return exactKeys(value, IDENTITY_KEYS) && text(value.runId) && text(value.taskId) && repo(value.repo)
    && positive(value.pr) && sha(value.headSha) && sha(value.baseSha) && text(value.attemptId) && positive(value.fence);
}

function attemptShape(value) {
  return exactKeys(value, ATTEMPT_KEYS) && text(value.runId) && text(value.taskId) && repo(value.repo)
    && positive(value.pr) && sha(value.headSha) && sha(value.baseSha) && METHODS.has(value.method) && text(value.attemptId)
    && positive(value.fence) && ATTEMPT_STATES.has(value.state);
}

function leaseShape(value) {
  return exactKeys(value, LEASE_KEYS) && text(value.owner) && text(value.attemptId)
    && positive(value.fence) && time(value.expiresAt);
}

function validateState(state) {
  const corrupt = () => fail('state_corrupt', 'unknown');
  if (!exactKeys(state, STATE_KEYS)) corrupt();
  if (state.version !== STATE_VERSION || !text(state.runId) || !repo(state.repo) || state.mode !== 'merge') corrupt();
  if (!holdsShape(state.holds) || (state.stopWhen !== undefined && !text(state.stopWhen))) corrupt();
  if (!strings(state.taskIds) || !Array.isArray(state.writePaths) || !state.writePaths.every(writePathShape)) corrupt();
  if (!strings(state.actions) || !state.actions.every((action) => ACTIONS.has(action))) corrupt();
  if (!Array.isArray(state.targets) || state.targets.length === 0 || !state.targets.every((target) => targetShape(target, state.taskIds))) corrupt();
  const pairs = new Set(state.targets.map((target) => `${target.taskId}#${target.pr}`));
  if (pairs.size !== state.targets.length) corrupt();
  if (!time(state.expiresAt) || !exactKeys(state.limits, LIMIT_KEYS)) corrupt();
  if (!positive(state.limits.maxAttempts) || state.limits.maxAttempts > MAX_ATTEMPTS) corrupt();
  if (!PHASES.has(state.phase) || !nonNegative(state.fenceSeq)) corrupt();
  if (!exactKeys(state.usage, new Set(['attempts'])) || !nonNegative(state.usage.attempts)) corrupt();
  if (state.usage.attempts !== state.fenceSeq) corrupt();
  if (!time(state.createdAt) || !time(state.updatedAt)) corrupt();
  if ((state.attempt === null) !== (state.lease === null)) corrupt();
  if (state.attempt !== null) {
    if (!attemptShape(state.attempt) || !leaseShape(state.lease)) corrupt();
    if (state.attempt.runId !== state.runId || state.attempt.repo !== state.repo) corrupt();
    if (!state.taskIds.includes(state.attempt.taskId)) corrupt();
    if (!state.targets.some((target) => target.taskId === state.attempt.taskId && target.pr === state.attempt.pr)) corrupt();
    if (state.attempt.fence > state.fenceSeq || state.usage.attempts < 1) corrupt();
    if (state.lease.attemptId !== state.attempt.attemptId || state.lease.fence !== state.attempt.fence) corrupt();
  }
  if (!record(state.evidence)) corrupt();
  for (const [key, value] of Object.entries(state.evidence)) {
    if (!text(key) || !evidenceShape(value)) corrupt();
    if (key !== evidenceKey(value) || value.fence > state.fenceSeq) corrupt();
    if (value.runId !== state.runId || value.repo !== state.repo) corrupt();
    const target = state.targets.find((item) => item.taskId === value.taskId && item.pr === value.pr);
    if (!target || !coversAcceptance(value, target.acceptance)) corrupt();
  }
  if (state.lastResult !== null) {
    if (!exactKeys(state.lastResult, LAST_RESULT_KEYS) || !identityShape(state.lastResult.identity)) corrupt();
    if (!RESULT_STATES.has(state.lastResult.state) || !time(state.lastResult.at)) corrupt();
  }
}

const holdsShape = (value) => strings(value) && value.every((action) => action === '*' || ACTIONS.has(action));
const evidenceKey = (value) => createHash('sha256').update(canonical(identityOfAttempt(value))).digest('hex');

function validateGrant(grant) {
  ensure(exactKeys(grant, GRANT_KEYS), 'grant_shape');
  ensure(repo(grant.repo) && grant.mode === 'merge', 'grant_shape');
  ensure(grant.holds === undefined || holdsShape(grant.holds), 'grant_shape');
  ensure(grant.stopWhen === undefined || text(grant.stopWhen), 'grant_shape');
  ensure(strings(grant.taskIds), 'grant_shape');
  ensure(Array.isArray(grant.writePaths) && grant.writePaths.every(writePathShape), 'grant_shape');
  ensure(strings(grant.actions) && grant.actions.every((action) => ACTIONS.has(action)), 'grant_shape');
  ensure(grant.actions.includes('merge'), 'grant_shape');
  ensure(Array.isArray(grant.targets) && grant.targets.length > 0, 'grant_shape');
  ensure(grant.targets.every((target) => targetShape(target, grant.taskIds)), 'grant_shape');
  ensure(new Set(grant.targets.map((target) => `${target.taskId}#${target.pr}`)).size === grant.targets.length, 'grant_shape');
  ensure(time(grant.expiresAt), 'grant_shape');
  ensure(exactKeys(grant.limits, LIMIT_KEYS) && positive(grant.limits.maxAttempts) && grant.limits.maxAttempts <= MAX_ATTEMPTS, 'grant_shape');
}

function validateEvidenceInput(evidence, state, taskId) {
  ensure(evidenceShape(evidence), 'evidence_shape');
  ensure(Boolean(state.attempt), 'no_active_attempt', 'refused');
  ensure(state.attempt.state === 'active', 'attempt_unknown', 'refused');
  ensure(evidence.taskId === taskId && sameJson(identityOfAttempt(evidence), identityOfAttempt(state.attempt)), 'evidence_scope_mismatch');
  const target = state.targets.find((item) => item.taskId === evidence.taskId && item.pr === evidence.pr);
  ensure(Boolean(target), 'evidence_scope_mismatch');
  ensure(coversAcceptance(evidence, target.acceptance), 'acceptance_mismatch');
}

function assertOutsideRepo(abs, repoRoot, label) {
  const real = realpathSync(abs);
  const root = realpathSync(repoRoot);
  const rel = relative(root, real);
  const outside = rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel);
  if (!outside) fail(`${label}_inside_repo`, 'refused');
}

function repoRootOf(options) {
  const value = options.repoRoot ?? process.env.AGENT_SCAFFOLD_REPO_ROOT ?? process.cwd();
  const abs = resolve(value);
  ensure(existsSync(abs) && statSync(abs).isDirectory(), 'repo_root_unavailable', 'unknown');
  return realpathSync(abs);
}

function controlHomeOf(repoRoot) {
  const value = process.env.AGENT_SCAFFOLD_CONTROL_HOME;
  ensure(text(value), 'control_home_unavailable', 'unknown');
  const abs = resolve(value);
  ensure(existsSync(abs) && statSync(abs).isDirectory(), 'control_home_unavailable', 'unknown');
  assertOutsideRepo(abs, repoRoot, 'control_home');
  return realpathSync(abs);
}

function keyMaterialOf(repoRoot) {
  const value = process.env.AGENT_SCAFFOLD_CONTROL_SIGNING_KEY;
  ensure(text(value), 'signing_key_unavailable', 'unknown');
  const abs = resolve(value);
  ensure(existsSync(abs) && statSync(abs).isFile(), 'signing_key_unavailable', 'unknown');
  assertOutsideRepo(abs, repoRoot, 'signing_key');
  let privateKey;
  try { privateKey = createPrivateKey(readFileSync(abs, 'utf8')); } catch { fail('signing_key_unavailable', 'unknown'); }
  const publicKey = createPublicKey(privateKey);
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
  return { privateKey, publicKey, publicPem };
}

const stateFile = (home, runId) => join(home, 'runs', `${createHash('sha256').update(runId).digest('hex')}.json`);
const lockFile = (home, runId) => join(home, 'runs', `${createHash('sha256').update(runId).digest('hex')}.lock`);

function readJsonFile(path) {
  const abs = resolve(path);
  let stat;
  try { stat = statSync(abs); } catch { fail('file_unavailable', 'unknown'); }
  ensure(stat.isFile(), 'file_unavailable', 'unknown');
  ensure(stat.size <= MAX_INPUT_BYTES, 'input_limit');
  try { return JSON.parse(readFileSync(abs, 'utf8')); } catch { fail('input_invalid'); }
}

function readState(home, runId, publicKey) {
  const path = stateFile(home, runId);
  if (!existsSync(path)) fail('state_not_found');
  let envelope;
  try { envelope = JSON.parse(readFileSync(path, 'utf8')); } catch { fail('state_corrupt', 'unknown'); }
  if (!record(envelope) || typeof envelope.signature !== 'string') fail('state_corrupt', 'unknown');
  const { signature, ...state } = envelope;
  let ok = false;
  try { ok = verify(null, Buffer.from(canonical(state)), publicKey, Buffer.from(signature, 'base64')); } catch { ok = false; }
  if (!ok) fail('state_corrupt', 'unknown');
  validateState(state);
  if (state.runId !== runId) fail('state_corrupt', 'unknown');
  return state;
}

function writeState(home, runId, state, privateKey) {
  const path = stateFile(home, runId);
  const signature = sign(null, Buffer.from(canonical(state)), privateKey).toString('base64');
  const temp = `${path}.tmp-${process.pid}-${randomUUID()}`;
  try {
    writeFileSync(temp, `${JSON.stringify({ ...state, signature })}\n`, { flag: 'wx' });
    renameSync(temp, path);
  } catch {
    try { unlinkSync(temp); } catch { /* temp 未创建或已不存在 */ }
    fail('state_write_failed', 'unknown');
  }
}

// 独占锁只看 open('wx') 的成败;这是创建时排他,不是 OS 强租约或跨身份隔离。
// 不先 exists 再 open,也不按时间抢占残留锁。0o600 只是 POSIX 侧的尽力提示;Windows 不实现 owner/group/others,隔离须由外部账户权限保证。
function withLock(home, runId, fn) {
  const dir = join(home, 'runs');
  mkdirSync(dir, { recursive: true });
  const path = lockFile(home, runId);
  let fd;
  try {
    fd = openSync(path, 'wx', 0o600);
  } catch (error) {
    if (error?.code === 'EEXIST') fail('lock_held', 'refused');
    throw error;
  }
  let outcome = {};
  let releaseFailed = false;
  try {
    writeSync(fd, `${JSON.stringify({ pid: process.pid, at: new Date().toISOString() })}\n`);
  } catch (error) {
    outcome = { error };
  }
  try { closeSync(fd); } catch { releaseFailed = true; }
  if (!releaseFailed && !Object.hasOwn(outcome, 'error')) {
    try { outcome = { value: fn() }; } catch (error) { outcome = { error }; }
  }
  try { unlinkSync(path); } catch (error) {
    if (error?.code !== 'ENOENT') releaseFailed = true;
  }
  if (releaseFailed) {
    const extra = Object.hasOwn(outcome, 'error')
      ? { operationReason: outcome.error instanceof ControlError ? outcome.error.reason : 'internal_error' } : {};
    fail('lock_release_failed', 'unknown', extra);
  }
  if (Object.hasOwn(outcome, 'error')) throw outcome.error;
  return outcome.value;
}

function observe(state, pr) {
  const r = spawnSync(process.execPath, [OBSERVER, state.repo, String(pr)], {
    encoding: 'utf8', timeout: CHILD_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES, env: process.env,
  });
  if (r.error || r.status !== 0) fail('observation_unavailable', 'unknown');
  let snapshot;
  try { snapshot = JSON.parse(r.stdout.trim()); } catch { fail('observation_invalid', 'unknown'); }
  if (!record(snapshot) || snapshot.repo !== state.repo || snapshot.pr !== pr) fail('observation_invalid', 'unknown');
  if (snapshot.state === 'UNKNOWN') fail('observation_unknown', 'unknown');
  return snapshot;
}

function evaluate(input, publicPem) {
  const raw = JSON.stringify(input);
  ensure(Buffer.byteLength(raw) <= MAX_INPUT_BYTES, 'input_limit');
  const r = spawnSync(process.execPath, [POLICY], {
    input: raw, encoding: 'utf8', timeout: CHILD_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES,
    env: { ...process.env, AGENT_SCAFFOLD_AUTH_PUBLIC_KEY: publicPem },
  });
  if (r.error || !r.stdout) fail('policy_unavailable', 'unknown');
  let verdict;
  try { verdict = JSON.parse(r.stdout); } catch { fail('policy_invalid', 'unknown'); }
  if (!record(verdict) || typeof verdict.state !== 'string') fail('policy_invalid', 'unknown');
  if (verdict.state === 'eligible' || verdict.state === 'complete') return verdict;
  const state = verdict.state === 'invalid' ? 'invalid' : verdict.state === 'unknown' ? 'unknown' : 'refused';
  fail(verdict.reason ?? `policy_${verdict.state}`, state);
}

function issueReceipt(state, privateKey, publicPem, expected) {
  const now = Date.now();
  if (state.phase !== 'active') fail(`phase_${state.phase}`, 'refused');
  if (parseAuthorizationTime(state.expiresAt) <= now) fail('grant_expired', 'refused');
  const attempt = state.attempt;
  if (!attempt || attempt.taskId !== expected.taskId) fail('no_active_attempt', 'refused');
  if (attempt.state !== 'active') fail('attempt_unknown', 'refused');
  const lease = state.lease;
  if (!lease || lease.attemptId !== attempt.attemptId || lease.fence !== attempt.fence) fail('lease_mismatch', 'refused');
  if (parseAuthorizationTime(lease.expiresAt) <= now) fail('lease_expired', 'refused');
  if (expected.attemptId !== undefined && expected.attemptId !== attempt.attemptId) fail('attempt_mismatch', 'refused');
  if (expected.fence !== undefined && expected.fence !== attempt.fence) fail('attempt_mismatch', 'refused');
  if (expected.method !== undefined && expected.method !== attempt.method) fail('method_mismatch', 'refused');
  if (expected.pin !== undefined) {
    if (expected.pin.repo !== state.repo || expected.pin.pr !== attempt.pr
      || expected.pin.headSha !== attempt.headSha || expected.pin.baseSha !== attempt.baseSha) {
      fail('pin_mismatch', 'refused');
    }
  }
  const target = state.targets.find((item) => item.taskId === attempt.taskId && item.pr === attempt.pr);
  if (!target) fail('target_missing', 'refused');
  const evidence = state.evidence[evidenceKey(attempt)];
  if (!evidence) fail('evidence_missing', 'refused');
  if (evidence.runId !== state.runId || evidence.taskId !== attempt.taskId || evidence.repo !== state.repo
    || evidence.pr !== attempt.pr || evidence.headSha !== attempt.headSha || evidence.baseSha !== attempt.baseSha
    || evidence.attemptId !== attempt.attemptId || evidence.fence !== attempt.fence) {
    fail('evidence_target_mismatch', 'refused');
  }
  const snapshot = observe(state, attempt.pr);
  if (snapshot.headSha !== attempt.headSha || snapshot.baseSha !== attempt.baseSha) fail('pin_changed', 'refused');
  const grant = {
    runId: state.runId,
    repo: state.repo,
    mode: state.mode,
    taskIds: state.taskIds,
    writePaths: state.writePaths,
    actions: state.actions,
    targets: state.targets,
    holds: state.holds,
    ...(state.stopWhen === undefined ? {} : { stopWhen: state.stopWhen }),
    expiresAt: state.expiresAt,
  };
  const request = {
    runId: state.runId,
    repo: state.repo,
    taskId: attempt.taskId,
    action: 'merge',
    pr: attempt.pr,
    headSha: attempt.headSha,
    baseSha: attempt.baseSha,
    attemptId: attempt.attemptId,
    fence: attempt.fence,
  };
  const run = {
    runId: state.runId,
    revoked: state.phase === 'revoked',
    paused: state.phase === 'paused',
    budgetExceeded: false,
    leaseCurrent: true,
    leaseExpiresAt: lease.expiresAt,
    stopReached: state.phase === 'stopped',
    attemptId: attempt.attemptId,
    fence: attempt.fence,
  };
  const authorization = createAuthorization({ method: attempt.method, request, grant, run, snapshot, evidence }, privateKey);
  if (!authorization) fail('authorization_unavailable', 'unknown');
  evaluate({ ...authorization.payload, authorization }, publicPem);
  // 观察和评估会跨进程耗时;返回前重新核实三项期限,不能把旧布尔值当作仍有效。
  const completedAt = Date.now();
  if (state.phase !== 'active') fail(`phase_${state.phase}`, 'refused');
  if (parseAuthorizationTime(state.expiresAt) <= completedAt) fail('grant_expired', 'refused');
  if (parseAuthorizationTime(evidence.expiresAt) <= completedAt) fail('evidence_expired', 'refused');
  if (parseAuthorizationTime(lease.expiresAt) <= completedAt) fail('lease_expired', 'refused');
  return authorization;
}

function strictBind(state, token, publicKey, expected) {
  const payload = verifyAuthorization(token, publicKey);
  if (!payload) fail('token_invalid', 'refused');
  const { request, run, grant, snapshot, evidence } = payload;
  if (!record(request) || !record(run) || !record(grant) || !record(snapshot) || !record(evidence)) fail('token_invalid', 'refused');
  if (grant.runId !== state.runId || grant.repo !== state.repo) fail('token_mismatch', 'refused');
  if (request.runId !== state.runId || request.taskId !== expected.taskId || request.repo !== state.repo
    || request.pr !== expected.pin.pr || request.action !== 'merge') {
    fail('token_mismatch', 'refused');
  }
  if (payload.method !== expected.method || run.runId !== state.runId) fail('method_mismatch', 'refused');
  if (run.attemptId !== expected.attemptId || run.fence !== expected.fence
    || request.attemptId !== expected.attemptId || request.fence !== expected.fence) fail('attempt_mismatch', 'refused');
  if (snapshot.repo !== state.repo || snapshot.pr !== expected.pin.pr || snapshot.headSha !== expected.pin.headSha
    || snapshot.baseSha !== expected.pin.baseSha) {
    fail('pin_mismatch', 'refused');
  }
  if (evidence.runId !== state.runId || evidence.taskId !== expected.taskId || evidence.repo !== state.repo
    || evidence.pr !== expected.pin.pr || evidence.headSha !== expected.pin.headSha || evidence.baseSha !== expected.pin.baseSha
    || evidence.attemptId !== expected.attemptId || evidence.fence !== expected.fence) {
    fail('evidence_target_mismatch', 'refused');
  }
  const target = state.targets.find((item) => item.taskId === expected.taskId && item.pr === expected.pin.pr);
  const tokenTarget = Array.isArray(grant.targets)
    ? grant.targets.find((item) => item?.taskId === expected.taskId && item?.pr === expected.pin.pr)
    : null;
  if (!target || !tokenTarget || !sameJson(target, tokenTarget)) fail('target_mismatch', 'refused');
}

function identityOfAttempt(attempt) {
  return {
    runId: attempt.runId, taskId: attempt.taskId, repo: attempt.repo, pr: attempt.pr,
    headSha: attempt.headSha, baseSha: attempt.baseSha, attemptId: attempt.attemptId, fence: attempt.fence,
  };
}

function parseOptions(args, spec) {
  const out = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith('--')) fail('usage');
    const key = arg.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    const type = spec[key];
    if (!type) fail('usage');
    if (type === 'flag') {
      if (out[key] !== undefined) fail('usage');
      out[key] = true;
      continue;
    }
    const value = args[index + 1];
    if (value === undefined || value.startsWith('--') || out[key] !== undefined) fail('usage');
    out[key] = value;
    index += 1;
  }
  for (const [key, type] of Object.entries(spec)) {
    if (type === 'required' && out[key] === undefined) fail('usage');
  }
  return out;
}

function integer(value, reason, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  ensure(typeof value === 'string' && /^\d+$/.test(value), reason);
  const parsed = Number(value);
  ensure(Number.isSafeInteger(parsed) && parsed >= min && parsed <= max, reason);
  return parsed;
}

function commandRegister(options, home, keys) {
  ensure(text(options.runId), 'run_id_invalid');
  const grant = readJsonFile(options.file);
  validateGrant(grant);
  return withLock(home, options.runId, () => {
    if (existsSync(stateFile(home, options.runId))) fail('run_exists', 'refused');
    const now = new Date().toISOString();
    const state = {
      version: STATE_VERSION,
      runId: options.runId,
      repo: grant.repo,
      mode: grant.mode,
      holds: grant.holds ?? [],
      ...(grant.stopWhen === undefined ? {} : { stopWhen: grant.stopWhen }),
      taskIds: grant.taskIds,
      writePaths: grant.writePaths,
      actions: grant.actions,
      targets: grant.targets,
      expiresAt: grant.expiresAt,
      limits: grant.limits,
      phase: 'active',
      lease: null,
      attempt: null,
      fenceSeq: 0,
      usage: { attempts: 0 },
      evidence: {},
      lastResult: null,
      createdAt: now,
      updatedAt: now,
    };
    writeState(home, options.runId, state, keys.privateKey);
    return { body: { ok: true, command: 'register', runId: state.runId, repo: state.repo, phase: state.phase, expiresAt: state.expiresAt } };
  });
}

function commandRegisterEvidence(options, home, keys) {
  ensure(text(options.runId) && text(options.taskId), 'usage');
  const evidence = readJsonFile(options.file);
  return withLock(home, options.runId, () => {
    const state = readState(home, options.runId, keys.publicKey);
    validateEvidenceInput(evidence, state, options.taskId);
    const key = evidenceKey(evidence);
    if (state.evidence[key] && options.replace !== true) fail('evidence_exists', 'refused');
    state.evidence[key] = evidence;
    state.updatedAt = new Date().toISOString();
    writeState(home, options.runId, state, keys.privateKey);
    return { body: { ok: true, command: 'register-evidence', runId: state.runId, taskId: evidence.taskId, pr: evidence.pr, verdict: evidence.verdict } };
  });
}

function commandBegin(options, home, keys) {
  const pr = integer(options.pr, 'pin_invalid');
  const leaseMs = options.leaseMs === undefined ? DEFAULT_LEASE_MS : integer(options.leaseMs, 'lease_invalid', { max: MAX_LEASE_MS });
  const method = options.method ?? 'squash';
  ensure(METHODS.has(method), 'method_invalid');
  ensure(sha(options.headSha) && sha(options.baseSha), 'pin_invalid');
  ensure(text(options.owner), 'owner_invalid');
  ensure(text(options.taskId), 'task_invalid');
  return withLock(home, options.runId, () => {
    const state = readState(home, options.runId, keys.publicKey);
    const now = Date.now();
    if (state.phase !== 'active') fail(`phase_${state.phase}`, 'refused');
    if (parseAuthorizationTime(state.expiresAt) <= now) fail('grant_expired', 'refused');
    if (state.usage.attempts >= state.limits.maxAttempts) fail('budget_exhausted', 'refused');
    if (state.attempt || state.lease) fail('reconcile_required', 'refused');
    const target = state.targets.find((item) => item.taskId === options.taskId && item.pr === pr);
    if (!target) fail('target_not_registered', 'refused');
    const fence = state.fenceSeq + 1;
    const attemptId = randomUUID();
    state.fenceSeq = fence;
    state.usage.attempts += 1;
    state.attempt = {
      runId: state.runId, taskId: options.taskId, repo: state.repo, pr,
      headSha: options.headSha, baseSha: options.baseSha, method, attemptId, fence, state: 'active',
    };
    state.lease = { owner: options.owner, attemptId, fence, expiresAt: new Date(now + leaseMs).toISOString() };
    state.updatedAt = new Date(now).toISOString();
    writeState(home, options.runId, state, keys.privateKey);
    return { body: { ok: true, command: 'begin', runId: state.runId, attempt: state.attempt, lease: state.lease, budget: { used: state.usage.attempts, max: state.limits.maxAttempts } } };
  });
}

function commandMint(options, home, keys) {
  ensure(text(options.taskId), 'task_invalid');
  return withLock(home, options.runId, () => {
    const state = readState(home, options.runId, keys.publicKey);
    return { authorization: issueReceipt(state, keys.privateKey, keys.publicPem, { taskId: options.taskId }) };
  });
}

async function readStdin() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_INPUT_BYTES) fail('input_limit');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail('input_invalid'); }
}

async function commandRevalidate(options, home, keys) {
  ensure(text(options.taskId), 'task_invalid');
  const grouped = options.expectJson === true;
  ensure(grouped === (options.attemptId !== undefined) && grouped === (options.fence !== undefined), 'usage');
  if (!grouped) {
    return withLock(home, options.runId, () => {
      const state = readState(home, options.runId, keys.publicKey);
      return { authorization: issueReceipt(state, keys.privateKey, keys.publicPem, { taskId: options.taskId }) };
    });
  }
  ensure(text(options.attemptId), 'attempt_invalid');
  const fence = integer(options.fence, 'fence_invalid');
  const input = await readStdin();
  ensure(record(input) && record(input.pin) && record(input.token), 'input_invalid');
  ensure(text(input.method) && METHODS.has(input.method), 'method_invalid');
  ensure(repo(input.pin.repo) && positive(input.pin.pr) && sha(input.pin.headSha) && sha(input.pin.baseSha), 'pin_invalid');
  return withLock(home, options.runId, () => {
    const state = readState(home, options.runId, keys.publicKey);
    const expected = {
      taskId: options.taskId, attemptId: options.attemptId, fence, method: input.method, pin: input.pin,
    };
    strictBind(state, input.token, keys.publicKey, expected);
    return { authorization: issueReceipt(state, keys.privateKey, keys.publicPem, expected) };
  });
}

function resultIdentity(options) {
  return {
    runId: options.runId,
    taskId: options.taskId,
    repo: options.repo,
    pr: integer(options.pr, 'result_identity_invalid'),
    headSha: options.headSha,
    baseSha: options.baseSha,
    attemptId: options.attemptId,
    fence: integer(options.fence, 'result_identity_invalid'),
  };
}

function commandResult(options, home, keys) {
  const identity = resultIdentity(options);
  ensure(identityShape(identity), 'result_identity_invalid');
  ensure(text(options.owner), 'owner_invalid');
  ensure(['merged', 'merged_by_other', 'refused', 'unknown'].includes(options.state), 'result_state_invalid');
  return withLock(home, options.runId, () => {
    const state = readState(home, options.runId, keys.publicKey);
    if (!state.attempt) {
      if (state.lastResult && sameJson(state.lastResult.identity, identity) && state.lastResult.state === options.state) {
        return { body: { ok: true, command: 'result', runId: state.runId, attemptId: identity.attemptId, fence: identity.fence, state: options.state, replayed: true } };
      }
      fail('stale_result', 'refused');
    }
    if (!sameJson(identityOfAttempt(state.attempt), identity) || !state.lease || state.lease.owner !== options.owner) {
      fail('stale_result', 'refused');
    }
    state.lastResult = { identity, state: options.state, at: new Date().toISOString() };
    if (options.state === 'unknown') {
      state.attempt.state = 'unknown';
    } else {
      state.attempt = null;
      state.lease = null;
    }
    state.updatedAt = new Date().toISOString();
    writeState(home, options.runId, state, keys.privateKey);
    return { body: { ok: true, command: 'result', runId: state.runId, attemptId: identity.attemptId, fence: identity.fence, state: options.state } };
  });
}

function commandReconcile(options, home, keys) {
  const identity = resultIdentity(options);
  ensure(identityShape(identity), 'result_identity_invalid');
  ensure(text(options.owner), 'owner_invalid');
  ensure(options.resolution === 'merged' || options.resolution === 'not-merged', 'resolution_invalid');
  return withLock(home, options.runId, () => {
    const state = readState(home, options.runId, keys.publicKey);
    if (!state.attempt) fail('stale_result', 'refused');
    if (!sameJson(identityOfAttempt(state.attempt), identity) || !state.lease || state.lease.owner !== options.owner) {
      fail('stale_result', 'refused');
    }
    state.lastResult = { identity, state: options.resolution, at: new Date().toISOString() };
    state.attempt = null;
    state.lease = null;
    state.updatedAt = new Date().toISOString();
    writeState(home, options.runId, state, keys.privateKey);
    return { body: { ok: true, command: 'reconcile', runId: state.runId, attemptId: identity.attemptId, fence: identity.fence, resolution: options.resolution } };
  });
}

function commandPhase(options, home, keys, target) {
  return withLock(home, options.runId, () => {
    const state = readState(home, options.runId, keys.publicKey);
    if (state.phase === target) {
      return { body: { ok: true, command: options.command, runId: state.runId, phase: state.phase, replayed: true } };
    }
    if (target === 'active') {
      if (state.phase !== 'paused') fail('phase_terminal', 'refused');
      if (state.attempt || state.lease) fail('reconcile_required', 'refused');
    } else if (target === 'paused') {
      if (state.phase === 'revoked' || state.phase === 'stopped') fail('phase_terminal', 'refused');
    } else if (state.phase === 'revoked' || state.phase === 'stopped') {
      fail('phase_terminal', 'refused');
    }
    state.phase = target;
    state.updatedAt = new Date().toISOString();
    writeState(home, options.runId, state, keys.privateKey);
    return { body: { ok: true, command: options.command, runId: state.runId, phase: state.phase } };
  });
}

function commandStatus(options, home, keys) {
  const state = readState(home, options.runId, keys.publicKey);
  const now = Date.now();
  const lease = state.lease === null ? null : { ...state.lease, expired: parseAuthorizationTime(state.lease.expiresAt) <= now };
  const evidence = Object.entries(state.evidence).map(([key, value]) => ({
    key, ...identityOfAttempt(value), verifierId: value.verifierId, verdict: value.verdict, expiresAt: value.expiresAt,
  }));
  return {
    body: {
      ok: true, command: 'status', runId: state.runId, repo: state.repo, phase: state.phase,
      mode: state.mode, holds: state.holds, ...(state.stopWhen === undefined ? {} : { stopWhen: state.stopWhen }),
      expiresAt: state.expiresAt, expired: parseAuthorizationTime(state.expiresAt) <= now,
      targets: state.targets, limits: state.limits, usage: state.usage, lease, attempt: state.attempt,
      evidence, lastResult: state.lastResult, lock: existsSync(lockFile(home, options.runId)),
    },
  };
}

const SPECS = {
  register: { repoRoot: 'optional', runId: 'required', file: 'required' },
  'register-evidence': { repoRoot: 'optional', runId: 'required', taskId: 'required', file: 'required', replace: 'flag' },
  begin: { repoRoot: 'optional', runId: 'required', taskId: 'required', pr: 'required', headSha: 'required', baseSha: 'required', owner: 'required', leaseMs: 'optional', method: 'optional' },
  mint: { repoRoot: 'optional', runId: 'required', taskId: 'required' },
  revalidate: { repoRoot: 'optional', runId: 'required', taskId: 'required', attemptId: 'optional', fence: 'optional', expectJson: 'flag' },
  result: { repoRoot: 'optional', runId: 'required', taskId: 'required', repo: 'required', pr: 'required', headSha: 'required', baseSha: 'required', attemptId: 'required', fence: 'required', owner: 'required', state: 'required' },
  reconcile: { repoRoot: 'optional', runId: 'required', taskId: 'required', repo: 'required', pr: 'required', headSha: 'required', baseSha: 'required', attemptId: 'required', fence: 'required', owner: 'required', resolution: 'required' },
  pause: { repoRoot: 'optional', runId: 'required' },
  resume: { repoRoot: 'optional', runId: 'required' },
  revoke: { repoRoot: 'optional', runId: 'required' },
  stop: { repoRoot: 'optional', runId: 'required' },
  status: { repoRoot: 'optional', runId: 'required' },
};

const HELP = [
  '受信控制面:登记授权与验收、单写者尝试/租约、签发与重验证、结果对账。',
  '必须由持有仓外 control-home 与签发私钥的受信账户运行;同账户不是安全隔离,本件不设置 ACL。',
  '环境:AGENT_SCAFFOLD_CONTROL_HOME(仓外目录)、AGENT_SCAFFOLD_CONTROL_SIGNING_KEY(仓外 PKCS8 PEM 私钥路径)、',
  'AGENT_SCAFFOLD_REPO_ROOT(可选,默认当前目录);--repo-root 覆盖。control-home 与私钥不得在仓内或经链接回仓。',
  '命令:register --run-id R --file grant.json;grant必须mode=merge与expiresAt,holds为动作闭集,stopWhen仅记录描述不执行;',
  'begin后独立验收,register-evidence --run-id R --task-id T --file evidence.json [--replace];报告必须自带八要素身份,不自动补齐;',
  'begin --run-id R --task-id T --pr N --head-sha H --base-sha B --owner O [--lease-ms N] [--method m];',
  'mint --run-id R --task-id T;revalidate --run-id R --task-id T [--attempt-id A --fence N --expect-json](stdin: token/method/pin);',
  'result/reconcile 需 runId、taskId、repo、pr、headSha、baseSha、attemptId、fence、owner;result --state merged|merged_by_other|refused|unknown;',
  'reconcile --resolution merged|not-merged;pause/resume/revoke/stop/status --run-id R。',
  'mint/revalidate 以独立进程调 platform-observer 取快照,再以独立进程调 automation-policy 做完整准入;',
  '普通 mint/revalidate 只消费已登记范围与证据,不从 stdin 铸造授权;残留锁不按时间抢占,须人工核实后移除。',
  '成功时 mint/revalidate 直接输出回执对象;其余输出 {ok:true,...};失败输出 {ok:false,state,reason}。',
  'close失败或锁删除非ENOENT故障返回 unknown/lock_release_failed(退出4),不交付回执;业务失败仅附安全operationReason。',
  '清理失败时状态可能已持久化,不回滚、不自动解锁或重试;须人工核实状态与残留锁。',
  '退出码:0 成功,2 输入非法,3 拒绝,4 未知/不可用。',
].join('\n');

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  const known = argv[0] && Object.hasOwn(SPECS, argv[0]) ? SPECS[argv[0]] : null;
  const command = known ? argv[0] : argv[0]?.startsWith('--') ? 'revalidate' : null;
  if (!command) {
    fail('usage');
  }
  const options = parseOptions(known ? argv.slice(1) : argv, SPECS[command]);
  options.command = command;
  const repoRoot = repoRootOf(options);
  const home = controlHomeOf(repoRoot);
  const keys = keyMaterialOf(repoRoot);
  let result;
  if (command === 'register') result = commandRegister(options, home, keys);
  else if (command === 'register-evidence') result = commandRegisterEvidence(options, home, keys);
  else if (command === 'begin') result = commandBegin(options, home, keys);
  else if (command === 'mint') result = commandMint(options, home, keys);
  else if (command === 'revalidate') result = await commandRevalidate(options, home, keys);
  else if (command === 'result') result = commandResult(options, home, keys);
  else if (command === 'reconcile') result = commandReconcile(options, home, keys);
  else if (command === 'pause') result = commandPhase(options, home, keys, 'paused');
  else if (command === 'resume') result = commandPhase(options, home, keys, 'active');
  else if (command === 'revoke') result = commandPhase(options, home, keys, 'revoked');
  else if (command === 'stop') result = commandPhase(options, home, keys, 'stopped');
  else if (command === 'status') result = commandStatus(options, home, keys);
  else fail('usage');
  if (result.authorization) process.stdout.write(`${JSON.stringify(result.authorization)}\n`);
  else process.stdout.write(`${JSON.stringify(result.body)}\n`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    const known = error instanceof ControlError;
    const body = known
      ? { ok: false, state: error.state, reason: error.reason, ...error.extra }
      : { ok: false, state: 'unknown', reason: 'internal_error' };
    process.stdout.write(`${JSON.stringify(body)}\n`);
    process.exitCode = known ? error.code : 4;
  });
}
