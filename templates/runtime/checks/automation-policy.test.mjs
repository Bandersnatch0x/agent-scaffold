// scaffold-stamp: agent-scaffold/templates/runtime/checks/automation-policy.test.mjs@{{template-commit}}
// 本仓自加:通过真实标准输入/输出验证准入评估,不依赖内部函数。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createAuthorization } from '../automation-policy.mjs';

const entry = fileURLToPath(new URL('../automation-policy.mjs', import.meta.url));
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const AUTH_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'pem' });
const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const future = '2099-01-01T00:00:00.000Z';
const sample = () => {
  const input = {
  request: { runId: 'run-1', repo: 'example/repo', taskId: 'task-1', action: 'merge', pr: 7 },
  grant: { runId: 'run-1', repo: 'example/repo', taskIds: ['task-1'], actions: ['merge'], targets: [{ taskId: 'task-1', pr: 7 }], expiresAt: future, holds: [] },
  run: { runId: 'run-1', revoked: false, paused: false, budgetExceeded: false, leaseCurrent: true, stopReached: false },
  snapshot: {
    repo: 'example/repo', pr: 7, state: 'OPEN', headSha: head, baseSha: base, authorId: 'actor:1',
    checkedAt: new Date().toISOString(), isDraft: false, mergeable: 'MERGEABLE', mergeState: 'CLEAN',
    protection: { known: true, satisfied: true, enforcesCurrentBase: true },
    checks: { known: true, required: ['gate'], results: [{ name: 'gate', state: 'SUCCESS', headSha: head }] },
    reviews: { known: true, unresolved: 0, decision: 'APPROVED' },
  },
  evidence: { runId: 'run-1', taskId: 'task-1', repo: 'example/repo', pr: 7, headSha: head, baseSha: base,
    verifierId: 'actor:2', verdict: 'pass', unresolved: 0, expiresAt: future, refs: ['receipt:7'] },
  };
  input.grant.targets[0].acceptance = { ref: 'spec:13', revision: `sha256:${'c'.repeat(64)}`, requirements: ['AC-1', 'AC-2'] };
  input.evidence.acceptance = {
    ref: 'spec:13', revision: `sha256:${'c'.repeat(64)}`,
    results: [
      { requirementId: 'AC-1', status: 'passed', refs: ['receipt:7'] },
      { requirementId: 'AC-2', status: 'passed', refs: ['receipt:7'] },
    ],
  };
  input.authorization = createAuthorization(input, privateKey);
  return input;
};
function invoke(input) {
  if (typeof input !== 'string' && input?.request) input.authorization = createAuthorization(input, privateKey);
  const result = spawnSync(process.execPath, [entry], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8', timeout: 5_000,
    env: { ...process.env, AGENT_SCAFFOLD_AUTH_PUBLIC_KEY: AUTH_PUBLIC_KEY },
  });
  assert.equal(result.error, undefined);
  return { exit: result.status, value: JSON.parse(result.stdout), stderr: result.stderr };
}

test('准入:仅看守授权不能扩张为合并', () => {
  const input = sample(); input.grant.actions = ['watch'];
  const result = invoke(input);
  assert.equal(result.exit, 3);
  assert.deepEqual(result.value, { state: 'blocked', reason: 'action_not_granted', evaluationOnly: true, performed: [] });
});

test('准入:完整且当前的独立验收只产生候选通过,不执行合并', () => {
  const result = invoke(sample());
  assert.equal(result.exit, 0);
  assert.equal(result.value.state, 'eligible');
  assert.equal(result.value.reason, 'preflight_passed');
  assert.equal(result.value.evaluationOnly, true);
  assert.deepEqual(result.value.performed, []);
  assert.deepEqual(result.value.pin, { repo: 'example/repo', pr: 7, headSha: head, baseSha: base });
  assert.deepEqual(result.value.next, ['refresh_platform', 'conditional_write']);
  assert.equal(result.value.authorization.version, 2);
  assert.equal(result.value.authorization.algorithm, 'ed25519');
  assert.ok(result.value.authorization.signature);
});

test('准入:没有受信授权密钥时不得产生可执行候选', () => {
  const result = spawnSync(process.execPath, [entry], {
    input: JSON.stringify(sample()), encoding: 'utf8', timeout: 5_000,
    env: { ...process.env, AGENT_SCAFFOLD_AUTH_PUBLIC_KEY: '' },
  });
  assert.equal(result.status, 4);
  assert.equal(JSON.parse(result.stdout).reason, 'authorization_unavailable');
});

test('准入:请求与验收不能把任务授权移到另一份 PR', () => {
  const input = sample(); input.request.pr = 8; input.snapshot.pr = 8; input.evidence.pr = 8;
  const result = invoke(input);
  assert.equal(result.exit, 3);
  assert.equal(result.value.reason, 'pr_not_granted');
});

test('准入:同运行中的另一任务验收也不能借用', () => {
  const input = sample(); input.evidence.taskId = 'task-2';
  const result = invoke(input);
  assert.equal(result.exit, 3);
  assert.equal(result.value.reason, 'evidence_target_mismatch');
});

const cases = [
  ['旧授权缺契约', (x) => { delete x.grant.targets[0].acceptance; }, 2, 'acceptance_shape'],
  ['旧报告缺逐项结果', (x) => { delete x.evidence.acceptance; }, 2, 'acceptance_shape'],
  ['空要求集合', (x) => { x.grant.targets[0].acceptance.requirements = []; }, 2, 'acceptance_shape'],
  ['重复要求', (x) => { x.grant.targets[0].acceptance.requirements = ['AC-1', 'AC-1']; }, 2, 'acceptance_shape'],
  ['空要求编号', (x) => { x.grant.targets[0].acceptance.requirements = ['']; }, 2, 'acceptance_shape'],
  ['畸形授权版本', (x) => { x.grant.targets[0].acceptance.revision = 'latest'; }, 2, 'acceptance_shape'],
  ['畸形报告版本', (x) => { x.evidence.acceptance.revision = 'SHA256:' + 'C'.repeat(64); }, 2, 'acceptance_shape'],
  ['空契约位置', (x) => { x.grant.targets[0].acceptance.ref = ''; }, 2, 'acceptance_shape'],
  ['结果不是集合', (x) => { x.evidence.acceptance.results = null; }, 2, 'acceptance_shape'],
  ['版本不同', (x) => { x.evidence.acceptance.revision = 'sha256:' + 'd'.repeat(64); }, 3, 'acceptance_mismatch'],
  ['契约位置不同', (x) => { x.evidence.acceptance.ref = 'spec:14'; }, 3, 'acceptance_mismatch'],
  ['遗漏要求', (x) => { x.evidence.acceptance.results.pop(); }, 3, 'acceptance_incomplete'],
  ['重复结果', (x) => { x.evidence.acceptance.results[1] = x.evidence.acceptance.results[0]; }, 3, 'acceptance_incomplete'],
  ['额外要求', (x) => { x.evidence.acceptance.results.push({ requirementId: 'AC-3', status: 'passed', refs: ['receipt:7'] }); }, 3, 'acceptance_incomplete'],
  ['空覆盖', (x) => { x.evidence.acceptance.results = []; }, 3, 'acceptance_incomplete'],
  ...['failed', 'unknown', 'not-run'].map((status) => [`逐项${status}不能被总体pass掩盖`, (x) => { x.evidence.acceptance.results[1] = { requirementId: 'AC-2', status, refs: [] }; }, 3, 'acceptance_not_passed']),
  ['未定义状态', (x) => { x.evidence.acceptance.results[0].status = 'pass'; }, 2, 'acceptance_shape'],
  ['通过无证据', (x) => { x.evidence.acceptance.results[0].refs = []; }, 3, 'acceptance_incomplete'],
  ['逐项证据重复', (x) => { x.evidence.acceptance.results[0].refs = ['receipt:7', 'receipt:7']; }, 2, 'acceptance_shape'],
  ['逐项证据不在索引', (x) => { x.evidence.acceptance.results[0].refs = ['receipt:other']; }, 3, 'acceptance_incomplete'],
  ['授权新加要求不能沿用旧报告', (x) => { x.grant.targets[0].acceptance.requirements.push('AC-3'); }, 3, 'acceptance_incomplete'],
  ['仓库授权不可跨用', (x) => { x.grant.repo = 'example/other'; }, 3, 'scope_mismatch'],
  ['任务授权不可跨用', (x) => { x.request.taskId = 'task-2'; }, 3, 'scope_mismatch'],
  ['运行身份不可跨用', (x) => { x.run.runId = 'other'; }, 3, 'run_mismatch'],
  ['过期授权', (x) => { x.grant.expiresAt = '2000-01-01T00:00:00.000Z'; }, 3, 'grant_expired'],
  ['不可能的日历日期', (x) => { x.grant.expiresAt = '2099-02-30T00:00:00.000Z'; }, 2, 'grant_time_invalid'],
  ['无到期也无终止条件', (x) => { delete x.grant.expiresAt; }, 2, 'grant_unbounded'],
  ['撤销授权', (x) => { x.run.revoked = true; }, 3, 'run_stopped'],
  ['暂停', (x) => { x.run.paused = true; }, 3, 'run_stopped'],
  ['预算触顶', (x) => { x.run.budgetExceeded = true; }, 3, 'run_stopped'],
  ['结束谓词已满足', (x) => { x.run.stopReached = true; }, 3, 'run_stopped'],
  ['本动作人工硬门', (x) => { x.grant.holds = ['merge']; }, 3, 'run_stopped'],
  ['未知运行状态', (x) => { delete x.run.paused; }, 4, 'run_state_unknown'],
  ['未知租约', (x) => { delete x.run.leaseCurrent; }, 4, 'lease_unknown'],
  ['失效租约', (x) => { x.run.leaseCurrent = false; }, 3, 'lease_lost'],
  ['已合并不是候选通过', (x) => { x.snapshot.state = 'MERGED'; }, 5, 'already_merged'],
  ['关闭未合并', (x) => { x.snapshot.state = 'CLOSED'; }, 3, 'closed_without_merge'],
  ['平台状态未知', (x) => { x.snapshot.state = 'UNKNOWN'; }, 4, 'platform_state_unknown'],
  ['草稿', (x) => { x.snapshot.isDraft = true; }, 3, 'draft'],
  ['冲突', (x) => { x.snapshot.mergeable = 'CONFLICTING'; }, 3, 'conflict'],
  ['可合并性未知', (x) => { x.snapshot.mergeable = 'UNKNOWN'; }, 4, 'mergeability_unknown'],
  ['平台未允许合并', (x) => { x.snapshot.mergeState = 'BLOCKED'; }, 3, 'merge_state_blocked'],
  ['观察快照过期', (x) => { x.snapshot.checkedAt = '2000-01-01T00:00:00.000Z'; }, 4, 'snapshot_stale'],
  ['观察时间来自未来', (x) => { x.snapshot.checkedAt = future; }, 4, 'snapshot_stale'],
  ['保护条件未知', (x) => { x.snapshot.protection.known = false; }, 4, 'protection_unknown'],
  ['保护条件不满足', (x) => { x.snapshot.protection.satisfied = false; }, 3, 'protection_blocked'],
  ['没有基线新鲜度保障', (x) => { x.snapshot.protection.enforcesCurrentBase = false; }, 3, 'base_gate_missing'],
  ['未读完整评审', (x) => { x.snapshot.reviews.known = false; }, 4, 'reviews_unknown'],
  ['仍有未解决线程', (x) => { x.snapshot.reviews.unresolved = 1; }, 3, 'unresolved_threads'],
  ['仍缺批准', (x) => { x.snapshot.reviews.decision = 'REQUIRED'; }, 3, 'review_required'],
  ['未取得必需检查集合', (x) => { x.snapshot.checks = { known: false, required: [], results: [] }; }, 4, 'checks_unknown'],
  ['必需检查缺失', (x) => { x.snapshot.checks.results = []; }, 4, 'required_check_missing_or_ambiguous'],
  ['同名必需检查歧义', (x) => { x.snapshot.checks.results.push({ ...x.snapshot.checks.results[0] }); }, 4, 'required_check_missing_or_ambiguous'],
  ['必需检查仍属于旧提交', (x) => { x.snapshot.checks.results[0].headSha = base; }, 3, 'check_head_stale'],
  ['必需检查失败', (x) => { x.snapshot.checks.results[0].state = 'FAILURE'; }, 3, 'check_not_successful'],
  ['必需检查跳过不当作通过', (x) => { x.snapshot.checks.results[0].state = 'SKIPPED'; }, 3, 'check_not_successful'],
  ['旧 head 的验收', (x) => { x.evidence.headSha = base; }, 3, 'evidence_target_mismatch'],
  ['旧 base 的验收', (x) => { x.evidence.baseSha = head; }, 3, 'evidence_target_mismatch'],
  ['作者自报不能充当独立验收', (x) => { x.evidence.verifierId = x.snapshot.authorId; }, 3, 'independent_verifier_required'],
  ['有未结验收发现', (x) => { x.evidence.unresolved = 1; }, 3, 'verification_not_passed'],
  ['验收凭据缺失', (x) => { x.evidence.refs = []; }, 3, 'evidence_missing'],
  ['验收已过期', (x) => { x.evidence.expiresAt = '2000-01-01T00:00:00.000Z'; }, 3, 'evidence_expired'],
];
for (const [name, change] of [
  ['授权契约', (x) => { x.grant.targets[0].acceptance.requirements.pop(); }],
  ['逐项结果', (x) => { x.evidence.acceptance.results.pop(); }],
]) {
  test(`准入:签后篡改${name}不可通过`, () => {
    const input = sample(); change(input);
    assert.equal(invoke(JSON.stringify(input)).value.reason, 'authorization_unavailable');
  });
}
test('准入:不能串借另一目标的验收契约', () => {
  const input = sample();
  input.grant.targets.push({ taskId: 'task-2', pr: 8, acceptance: structuredClone(input.grant.targets[0].acceptance) });
  input.grant.targets[0].acceptance.requirements.push('AC-3');
  assert.equal(invoke(input).value.reason, 'acceptance_incomplete');
});
for (const [name, change, exit, reason] of cases) {
  test(`准入:${name}`, () => {
    const input = sample(); change(input);
    const result = invoke(input);
    assert.equal(result.exit, exit);
    assert.equal(result.value.reason, reason);
    assert.equal(result.value.evaluationOnly, true);
    assert.deepEqual(result.value.performed, []);
    assert.equal(result.stderr, '');
  });
}

test('准入:明确没有必需检查不同于查询未知', () => {
  const input = sample(); input.snapshot.checks = { known: true, required: [], results: [] };
  assert.equal(invoke(input).value.state, 'eligible');
});

test('准入:只有终止谓词时使用明确的运行事实', () => {
  const input = sample(); delete input.grant.expiresAt; input.grant.stopWhen = 'all-targets-finished';
  assert.equal(invoke(input).value.reason, 'grant_unbounded');
});

test('准入:不相关动作的硬门不阻塞本动作', () => {
  const input = sample(); input.grant.holds = ['record'];
  assert.equal(invoke(input).value.state, 'eligible');
});

for (const input of ['', '{"private":"PRIVATE_PAYLOAD_MARKER"', 'null', '[]', ' '.repeat(1024 * 1024 + 1)]) {
  test(`准入:非法输入有界失败且不回显内容(${input.length})`, () => {
    const result = invoke(input);
    assert.equal(result.exit, 2);
    assert.equal(result.value.state, 'invalid');
    assert.equal(JSON.stringify(result).includes('PRIVATE_PAYLOAD_MARKER'), false);
  });
}

test('准入:帮助不读取标准输入,未知参数明确失败', () => {
  const help = spawnSync(process.execPath, [entry, '--help'], { encoding: 'utf8', input: '' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /仅评估/);
  const unknown = spawnSync(process.execPath, [entry, '--allow-anything'], { encoding: 'utf8', input: '' });
  assert.equal(unknown.status, 2);
  assert.equal(JSON.parse(unknown.stdout).reason, 'unexpected_arguments');
});

test('准入:写错的硬门名称必须拒绝,不能被静默忽略', () => {
  const input = sample(); input.grant.holds = ['merg'];
  const result = invoke(input);
  assert.equal(result.exit, 2);
  assert.equal(result.value.reason, 'grant_shape');
});

test('准入:已配置的终止条件不能类型错误后被忽略', () => {
  const input = sample(); input.grant.stopWhen = 42;
  assert.equal(invoke(input).exit, 2);
});

test('准入:禁写文件与禁派子进程的实际权限环境仍能完成评估', () => {
  const result = spawnSync(process.execPath, ['--permission', `--allow-fs-read=${entry}`, entry], {
    input: JSON.stringify(sample()), encoding: 'utf8', timeout: 5_000,
    env: { ...process.env, AGENT_SCAFFOLD_AUTH_PUBLIC_KEY: AUTH_PUBLIC_KEY },
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).state, 'eligible');
});
