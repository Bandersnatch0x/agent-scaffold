// scaffold-stamp: agent-scaffold/templates/runtime/automation-policy.mjs@{{template-commit}}
// 本仓自加:无外部副作用的准入评估入口;输出不能替代真实平台复查或执行授权。
import { createHmac, sign, verify } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const MAX_INPUT_BYTES = 1024 * 1024;
const MAX_OBSERVATION_AGE_MS = 60_000;
const actions = new Set(['read', 'edit', 'commit', 'push', 'record', 'open-pr', 'watch', 'merge', 'run']);
const codes = { eligible: 0, invalid: 2, blocked: 3, unknown: 4, complete: 5 };
const result = (state, reason, extra = {}) => ({ state, reason, evaluationOnly: true, performed: [], ...extra });
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value) => typeof value === 'string' && value.length > 0 && value.length <= 1024 && value === value.trim();
const strings = (value) => Array.isArray(value) && value.every(text) && new Set(value).size === value.length;
const acceptanceVersion = (value) => record(value) && text(value.ref)
  && typeof value.revision === 'string' && /^sha256:[a-f0-9]{64}$/.test(value.revision);
const acceptanceStatuses = new Set(['passed', 'failed', 'unknown', 'not-run']);
const repo = (value) => typeof value === 'string' && value.length <= 256 && /^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i.test(value);
const sha = (value) => typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
export const parseAuthorizationTime = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value ? time : null;
};

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function authorizationMac(payload, secret) {
  if (typeof secret !== 'string' || secret.length < 16) return null;
  return createHmac('sha256', secret).update(canonical(payload)).digest('hex');
}

export function authorizationPayload(input) {
  return {
    method: input.method ?? 'squash',
    request: input.request,
    grant: input.grant,
    run: input.run,
    snapshot: input.snapshot,
    evidence: input.evidence,
  };
}

export function createAuthorization(input, privateKey) {
  if (!privateKey) return null;
  const payload = authorizationPayload(input);
  const signature = sign(null, Buffer.from(canonical(payload)), privateKey).toString('base64');
  return { version: 2, algorithm: 'ed25519', payload, signature };
}

export function verifyAuthorization(authorization, publicKey) {
  if (!authorization || authorization.version !== 2 || authorization.algorithm !== 'ed25519' || !record(authorization.payload) || typeof authorization.signature !== 'string' || !publicKey) return null;
  let signature;
  try { signature = Buffer.from(authorization.signature, 'base64'); } catch { return null; }
  if (!verify(null, Buffer.from(canonical(authorization.payload)), publicKey, signature)) return null;
  return authorization.payload;
}

export function assess(input, publicKey = process.env.AGENT_SCAFFOLD_AUTH_PUBLIC_KEY) {
  if (!record(input) || !record(input.request) || !record(input.grant) || !record(input.run)) return result('invalid', 'input_shape');
  const signed = verifyAuthorization(input.authorization, publicKey);
  if (!signed) return result('unknown', 'authorization_unavailable');
  if (canonical(signed) !== canonical(authorizationPayload(input))) return result('invalid', 'authorization_mismatch');
  const { request: q, grant: g, run } = input;
  const method = input.method ?? 'squash';
  if (!['merge', 'squash', 'rebase'].includes(method)) return result('invalid', 'method_invalid');
  if (!text(q.runId) || !repo(q.repo) || !text(q.taskId) || q.action !== 'merge' || !Number.isSafeInteger(q.pr) || q.pr < 1) return result('invalid', 'request_shape');
  if (!text(g.runId) || !repo(g.repo) || !strings(g.taskIds) || !strings(g.actions) || !strings(g.holds)) return result('invalid', 'grant_shape');
  if (!g.actions.every((action) => actions.has(action)) || !g.holds.every((action) => action === '*' || actions.has(action)) || (g.stopWhen !== undefined && !text(g.stopWhen))) return result('invalid', 'grant_shape');
  if (g.runId !== q.runId || g.repo !== q.repo || !g.taskIds.includes(q.taskId)) return result('blocked', 'scope_mismatch');
  if (!g.actions.includes(q.action)) return result('blocked', 'action_not_granted');
  if (!Array.isArray(g.targets) || !g.targets.every((target) => record(target) && text(target.taskId) && Number.isSafeInteger(target.pr) && target.pr > 0)) return result('invalid', 'grant_targets_invalid');
  if (g.targets.filter((target) => target.taskId === q.taskId && target.pr === q.pr).length !== 1) return result('blocked', 'pr_not_granted');
  if (run.runId !== q.runId) return result('blocked', 'run_mismatch');
  if (!['revoked', 'paused', 'budgetExceeded', 'stopReached'].every((key) => typeof run[key] === 'boolean')) return result('unknown', 'run_state_unknown');
  if (run.revoked || run.paused || run.budgetExceeded || run.stopReached || g.holds.includes(q.action) || g.holds.includes('*')) return result('blocked', 'run_stopped');
  if (typeof run.leaseCurrent !== 'boolean') return result('unknown', 'lease_unknown');
  if (!run.leaseCurrent) return result('blocked', 'lease_lost');
  const expires = g.expiresAt === undefined ? null : parseAuthorizationTime(g.expiresAt);
  if (g.expiresAt !== undefined && expires === null) return result('invalid', 'grant_time_invalid');
  if (expires === null) return result('invalid', 'grant_unbounded');
  if (expires !== null && expires <= Date.now()) return result('blocked', 'grant_expired');
  const { snapshot: p, evidence: e } = input;
  if (!record(p) || p.repo !== q.repo || p.pr !== q.pr) return result('blocked', 'snapshot_target_mismatch');
  if (p.state === 'MERGED') return result('complete', 'already_merged');
  if (p.state === 'CLOSED') return result('blocked', 'closed_without_merge');
  if (p.state !== 'OPEN') return result('unknown', 'platform_state_unknown');
  if (!sha(p.headSha) || !sha(p.baseSha) || !text(p.authorId)) return result('invalid', 'snapshot_shape');
  const observed = parseAuthorizationTime(p.checkedAt);
  const now = Date.now();
  if (observed === null || observed > now || now - observed > MAX_OBSERVATION_AGE_MS) return result('unknown', 'snapshot_stale');
  if (typeof p.isDraft !== 'boolean') return result('unknown', 'draft_state_unknown');
  if (p.isDraft) return result('blocked', 'draft');
  if (p.mergeable === 'CONFLICTING') return result('blocked', 'conflict');
  if (p.mergeable !== 'MERGEABLE') return result('unknown', 'mergeability_unknown');
  if (p.mergeState === 'UNKNOWN' || !text(p.mergeState)) return result('unknown', 'merge_state_unknown');
  if (p.mergeState !== 'CLEAN') return result('blocked', 'merge_state_blocked');
  if (!record(p.protection) || p.protection.known !== true || typeof p.protection.satisfied !== 'boolean') return result('unknown', 'protection_unknown');
  if (!p.protection.satisfied) return result('blocked', 'protection_blocked');
  if (p.protection.enforcesCurrentBase !== true) return result('blocked', 'base_gate_missing');
  if (!record(p.reviews) || p.reviews.known !== true) return result('unknown', 'reviews_unknown');
  if (!Number.isSafeInteger(p.reviews.unresolved) || p.reviews.unresolved < 0) return result('invalid', 'reviews_shape');
  if (p.reviews.unresolved > 0) return result('blocked', 'unresolved_threads');
  if (!['APPROVED', 'NOT_REQUIRED'].includes(p.reviews.decision)) return result('blocked', 'review_required');
  if (!record(p.checks) || p.checks.known !== true) return result('unknown', 'checks_unknown');
  if (!strings(p.checks.required) || !Array.isArray(p.checks.results)) return result('invalid', 'checks_shape');
  const byName = new Map();
  for (const check of p.checks.results) {
    if (!record(check) || !text(check.name)) return result('invalid', 'checks_shape');
    const matches = byName.get(check.name) ?? [];
    matches.push(check);
    byName.set(check.name, matches);
  }
  for (const name of p.checks.required) {
    const matches = byName.get(name) ?? [];
    if (matches.length !== 1) return result('unknown', 'required_check_missing_or_ambiguous');
    if (matches[0].headSha !== p.headSha) return result('blocked', 'check_head_stale');
    if (matches[0].state !== 'SUCCESS') return result('blocked', 'check_not_successful');
  }
  if (!record(e) || e.runId !== q.runId || e.taskId !== q.taskId || e.repo !== q.repo || e.pr !== q.pr || e.headSha !== p.headSha || e.baseSha !== p.baseSha) return result('blocked', 'evidence_target_mismatch');
  if (!text(e.verifierId) || e.verifierId === p.authorId) return result('blocked', 'independent_verifier_required');
  if (e.verdict !== 'pass' || e.unresolved !== 0) return result('blocked', 'verification_not_passed');
  if (!strings(e.refs) || e.refs.length === 0) return result('blocked', 'evidence_missing');
  const evidenceExpires = parseAuthorizationTime(e.expiresAt);
  if (evidenceExpires === null || evidenceExpires <= now) return result('blocked', 'evidence_expired');
  if (!g.targets.every(({ acceptance }) => acceptanceVersion(acceptance)
    && strings(acceptance.requirements) && acceptance.requirements.length > 0)) return result('invalid', 'acceptance_shape');
  const contract = g.targets.find((target) => target.taskId === q.taskId && target.pr === q.pr).acceptance;
  const coverage = e.acceptance;
  if (!acceptanceVersion(coverage) || !Array.isArray(coverage.results)
    || !coverage.results.every((item) => record(item) && text(item.requirementId)
      && acceptanceStatuses.has(item.status) && strings(item.refs))) return result('invalid', 'acceptance_shape');
  if (coverage.ref !== contract.ref || coverage.revision !== contract.revision) return result('blocked', 'acceptance_mismatch');
  const covered = new Set(coverage.results.map((item) => item.requirementId));
  if (covered.size !== coverage.results.length || covered.size !== contract.requirements.length
    || !contract.requirements.every((id) => covered.has(id))) return result('blocked', 'acceptance_incomplete');
  if (coverage.results.some((item) => item.status !== 'passed')) return result('blocked', 'acceptance_not_passed');
  if (coverage.results.some((item) => item.refs.length === 0 || !item.refs.every((ref) => e.refs.includes(ref)))) {
    return result('blocked', 'acceptance_incomplete');
  }
  return result('eligible', 'preflight_passed', {
    pin: { repo: q.repo, pr: q.pr, headSha: p.headSha, baseSha: p.baseSha },
    next: ['refresh_platform', 'conditional_write'],
    authorization: input.authorization,
  });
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

async function main() {
let output;
if (process.argv.length === 3 && process.argv[2] === '--help') {
  console.log([
    '标准输入接收 request / grant / run / snapshot / evidence;仅评估,不读平台、不执行合并。',
    'authorization:受信控制面用 Ed25519 私钥签发的 claims 回执;本入口只用 AGENT_SCAFFOLD_AUTH_PUBLIC_KEY 验签。',
    'request: runId/repo/taskId/action=merge/pr; grant: runId/repo/taskIds/actions/targets[{taskId,pr,acceptance}]/holds/expiresAt或stopWhen。',
    'target.acceptance: ref/revision/requirements; revision为sha256:加64位小写十六进制,要求集合非空且唯一。',
    'run: runId/revoked/paused/budgetExceeded/leaseCurrent/stopReached; holds只接受动作名或*。',
    'snapshot: repo/pr/state/headSha/baseSha/authorId/checkedAt/isDraft/mergeable/mergeState/protection/checks/reviews。',
    'protection: known/satisfied/enforcesCurrentBase; checks: known/required/results[{name,state,headSha}]; reviews: known/unresolved/decision。',
    'evidence: runId/taskId/repo/pr/headSha/baseSha/verifierId/verdict/unresolved/expiresAt/refs;字段类型见公开入口测试。',
    'evidence.acceptance: ref/revision/results[{requirementId,status,refs}];必须逐项覆盖授权要求,版本匹配且全部passed。',
    '逐项状态只接受passed/failed/unknown/not-run;通过项必须有证据引用且属于evidence.refs。旧格式缺契约时拒绝。',
    '输入上限1MiB,时间采用带毫秒的UTC格式,观察不超过60秒;候选通过还必须带受信控制面授权回执。',
    '授权回执由受信控制面用私钥签发;本入口只用 AGENT_SCAFFOLD_AUTH_PUBLIC_KEY 验签,不持有签发私钥。',
    '退出码:0 候选通过,2 输入非法,3 阻塞,4 未知,5 已观察到合并。通过后仍需即时平台复查与条件写入。',
  ].join('\n'));
} else {
  try {
    output = process.argv.length === 2 ? assess(await readInput()) : result('invalid', 'unexpected_arguments');
  } catch {
    output = result('invalid', 'input_invalid');
  }
  process.stdout.write(`${JSON.stringify(output)}\n`);
  process.exitCode = codes[output.state];
}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
