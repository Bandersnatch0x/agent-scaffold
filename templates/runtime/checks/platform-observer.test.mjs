// scaffold-stamp: agent-scaffold/templates/runtime/checks/platform-observer.test.mjs@{{template-commit}}
// 本仓自加:平台观察器自测——形状面与失败关闭路径。全部走真实进程/真实评估入口,不依赖网络。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createAuthorization } from '../automation-policy.mjs';
import { buildSnapshot, observe, observerTimeoutMs, runCli } from '../platform-observer.mjs';

const observer = fileURLToPath(new URL('../platform-observer.mjs', import.meta.url));
const policy = fileURLToPath(new URL('../automation-policy.mjs', import.meta.url));
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const AUTH_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'pem' });

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const REQUEST = { repo: 'example/repo', pr: 7 };
const FUTURE = '2099-01-01T00:00:00.000Z';

test('观察器:超时配置接受正整数毫秒且非法值回退默认值', (t) => {
  const previous = process.env.AGENT_SCAFFOLD_OBSERVER_TIMEOUT_MS;
  t.after(() => {
    if (previous === undefined) delete process.env.AGENT_SCAFFOLD_OBSERVER_TIMEOUT_MS;
    else process.env.AGENT_SCAFFOLD_OBSERVER_TIMEOUT_MS = previous;
  });
  process.env.AGENT_SCAFFOLD_OBSERVER_TIMEOUT_MS = '3000';
  assert.equal(observerTimeoutMs(), 3000);
  delete process.env.AGENT_SCAFFOLD_OBSERVER_TIMEOUT_MS;
  assert.equal(observerTimeoutMs(), 10000);
  for (const value of ['', ' ', '0', '-1', '1.5', 'NaN', 'Infinity', '3000ms', '9007199254740992']) {
    process.env.AGENT_SCAFFOLD_OBSERVER_TIMEOUT_MS = value;
    assert.equal(observerTimeoutMs(), 10000, `非法超时:${value}`);
  }
});

const prRead = (over = {}) => ({
  ok: true,
  data: {
    state: 'OPEN', headRefOid: HEAD, baseRefOid: BASE, baseRefName: 'main',
    author: { login: 'actor:1' }, isDraft: false, mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN', reviewDecision: 'APPROVED',
    statusCheckRollup: [{ __typename: 'CheckRun', name: 'gate', status: 'COMPLETED', conclusion: 'SUCCESS' }],
    ...over,
  },
});
const rulesWith = (contexts, strict) => ({
  ok: true,
  data: contexts === null
    ? []
    : [{ type: 'required_status_checks', parameters: { strict_required_status_checks_policy: strict, required_status_checks: contexts.map((context) => ({ context })) } }],
});
const threadsRead = (resolved = []) => {
  const nodes = resolved.map((isResolved) => ({ isResolved }));
  return { ok: true, data: { data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes } } } } } };
};

/** 把 snapshot 喂给真实评估入口,取回状态、理由与退码。 */
function evaluate(snapshot) {
  const input = {
    request: { runId: 'run-1', repo: REQUEST.repo, taskId: 'task-1', action: 'merge', pr: REQUEST.pr },
    grant: { runId: 'run-1', repo: REQUEST.repo, taskIds: ['task-1'], actions: ['merge'], targets: [{ taskId: 'task-1', pr: REQUEST.pr, acceptance: { ref: 'spec:13', revision: `sha256:${'c'.repeat(64)}`, requirements: ['AC-1'] } }], holds: [], expiresAt: FUTURE },
    run: { runId: 'run-1', revoked: false, paused: false, budgetExceeded: false, leaseCurrent: true, stopReached: false },
    snapshot,
    evidence: { runId: 'run-1', taskId: 'task-1', repo: REQUEST.repo, pr: REQUEST.pr, headSha: snapshot.headSha, baseSha: snapshot.baseSha, verifierId: 'actor:2', verdict: 'pass', unresolved: 0, expiresAt: FUTURE, refs: ['receipt:7'],
    acceptance: { ref: 'spec:13', revision: `sha256:${'c'.repeat(64)}`, results: [{ requirementId: 'AC-1', status: 'passed', refs: ['receipt:7'] }] },
    },
  };
  input.authorization = createAuthorization(input, privateKey);
  const r = spawnSync(process.execPath, [policy], {
    input: JSON.stringify(input), encoding: 'utf8', timeout: 5000,
    env: { ...process.env, AGENT_SCAFFOLD_AUTH_PUBLIC_KEY: AUTH_PUBLIC_KEY },
  });
  assert.equal(r.error, undefined);
  return { exit: r.status, value: JSON.parse(r.stdout) };
}

const full = () => buildSnapshot(REQUEST, { pr: prRead(), rules: rulesWith(['gate'], true), threads: threadsRead() });

test('观察器:完整读数产出结构合法且逐字段达标的 snapshot', () => {
  const snap = full();
  assert.equal(snap.repo, REQUEST.repo);
  assert.equal(snap.pr, REQUEST.pr);
  assert.equal(snap.state, 'OPEN');
  assert.match(snap.headSha, /^[a-f0-9]{40}$/);
  assert.match(snap.baseSha, /^[a-f0-9]{40}$/);
  assert.equal(snap.authorId, 'actor:1');
  assert.equal(snap.isDraft, false);
  assert.equal(snap.mergeable, 'MERGEABLE');
  assert.equal(snap.mergeState, 'CLEAN');
  assert.deepEqual(snap.protection, { known: true, satisfied: true, enforcesCurrentBase: true });
  assert.deepEqual(snap.checks, { known: true, required: ['gate'], results: [{ name: 'gate', state: 'SUCCESS', headSha: HEAD }] });
  assert.deepEqual(snap.reviews, { known: true, unresolved: 0, decision: 'APPROVED' });
  // 逐字段通过评估入口:结构合法则不得是 invalid,本例一路到候选通过。
  const result = evaluate(snap);
  assert.equal(result.value.state, 'eligible', JSON.stringify(result.value));
  assert.equal(result.exit, 0);
});

test('观察器:确认没有必需检查不同于查询未知', () => {
  const snap = buildSnapshot(REQUEST, { pr: prRead(), rules: rulesWith(null, false), threads: threadsRead() });
  assert.equal(snap.checks.known, true);
  assert.deepEqual(snap.checks.required, []);
  assert.equal(snap.protection.known, true);
  assert.equal(snap.protection.enforcesCurrentBase, false);
  // 已知无必需检查,但平台不强制基线同步 ⇒ 阻塞在 base gate,而非未知。
  const result = evaluate(snap);
  assert.equal(result.value.state, 'blocked');
  assert.equal(result.value.reason, 'base_gate_missing');
});

test('观察器:未解决评审线程被计入', () => {
  const snap = buildSnapshot(REQUEST, { pr: prRead(), rules: rulesWith(['gate'], true), threads: threadsRead([true, false, false]) });
  assert.deepEqual(snap.reviews, { known: true, unresolved: 2, decision: 'APPROVED' });
  const result = evaluate(snap);
  assert.equal(result.value.state, 'blocked');
  assert.equal(result.value.reason, 'unresolved_threads');
});

test('观察器:评审线程超页时评审面报未知,不按已读计数', () => {
  const paginated = { ok: true, data: { data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: true }, nodes: [] } } } } } };
  const snap = buildSnapshot(REQUEST, { pr: prRead(), rules: rulesWith(['gate'], true), threads: paginated });
  assert.equal(snap.reviews.known, false);
  assert.equal(evaluate(snap).value.state, 'unknown');
});

const dig = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
const unavailable = [
  ['限流:PR 读数被拒', { pr: { ok: false }, rules: { ok: false }, threads: { ok: false } }, 'state', 'UNKNOWN'],
  ['响应超时:PR 读数无响应', { pr: { ok: false }, rules: { ok: false }, threads: { ok: false } }, 'state', 'UNKNOWN'],
  ['权限不足:分支规则被拒', { pr: prRead(), rules: { ok: false }, threads: threadsRead() }, 'protection.known', false],
  ['分支保护不可用:规则端点拒绝', { pr: prRead(), rules: { ok: false }, threads: threadsRead() }, 'protection.known', false],
  ['必需检查集合未知:分支规则被拒', { pr: prRead(), rules: { ok: false }, threads: threadsRead() }, 'checks.known', false],
];
for (const [name, reads, field, expected] of unavailable) {
  test(`观察器:${name} ⇒ 该面报未知且评估不放行`, () => {
    const snap = buildSnapshot(REQUEST, reads);
    assert.equal(dig(snap, field), expected, `${field} 应为 ${expected}`);
    const result = evaluate(snap);
    assert.equal(result.value.state, 'unknown', JSON.stringify(result.value));
    assert.notEqual(result.value.state, 'eligible');
  });
}

test('观察器:结构不可用(缺 sha)整份退化为未知,不产出看似完整的快照', () => {
  const snap = buildSnapshot(REQUEST, { pr: prRead({ headRefOid: null }), rules: rulesWith(['gate'], true), threads: threadsRead() });
  assert.equal(snap.state, 'UNKNOWN');
  assert.equal(snap.headSha, null);
  assert.equal(snap.protection.known, false);
  assert.equal(evaluate(snap).value.state, 'unknown');
});

test('观察器:读数编排按 PR → 基线规则 → 评审线程', () => {
  const calls = [];
  const fakeRun = (args) => {
    calls.push(args);
    if (args[0] === 'pr') return prRead();
    if (args[1] === 'graphql') return threadsRead();
    return rulesWith(['gate'], true);
  };
  const snap = observe(REQUEST, fakeRun);
  assert.deepEqual(calls.map((c) => c[0]), ['pr', 'api', 'api']);
  assert.match(calls[1][1], /^repos\/example\/repo\/rules\/branches\/main$/);
  assert.equal(snap.protection.enforcesCurrentBase, true);
});

test('观察器:宿主 CLI 非零退出(限流/权限)归一为读数失败', () => {
  const r = runCli(['-e', `process.stderr.write('rate limit exceeded');process.exit(1)`], { cli: process.execPath, timeoutMs: 5000 });
  assert.equal(r.ok, false);
});

test('观察器:宿主 CLI 超时归一为读数失败而非挂起', () => {
  const r = runCli(['-e', 'setTimeout(()=>{},5000)'], { cli: process.execPath, timeoutMs: 300 });
  assert.equal(r.ok, false);
});

test('观察器:宿主 CLI 输出非 JSON 归一为读数失败', () => {
  const r = runCli(['-e', `process.stdout.write('not json')`], { cli: process.execPath, timeoutMs: 5000 });
  assert.equal(r.ok, false);
});

test('观察器:真实入口在读数全失败时仍产出单行未知快照且评估不放行', () => {
  const r = spawnSync(process.execPath, [observer, REQUEST.repo, String(REQUEST.pr)], {
    encoding: 'utf8', timeout: 5000, env: { ...process.env, PLATFORM_CLI: 'definitely-no-such-cli-xyz' },
  });
  assert.equal(r.error, undefined);
  assert.equal(r.status, 0);
  const lines = r.stdout.trim().split('\n');
  assert.equal(lines.length, 1);
  const snap = JSON.parse(lines[0]);
  for (const key of ['repo', 'pr', 'checkedAt', 'state', 'headSha', 'baseSha', 'authorId', 'isDraft', 'mergeable', 'mergeState', 'protection', 'checks', 'reviews']) {
    assert.ok(key in snap, `缺字段 ${key}`);
  }
  assert.equal(snap.state, 'UNKNOWN');
  assert.equal(snap.protection.known, false);
  assert.equal(snap.checks.known, false);
  assert.equal(snap.reviews.known, false);
  assert.equal(evaluate(snap).value.state, 'unknown');
});

test('观察器:用法错误明确失败且不产出快照', () => {
  const r = spawnSync(process.execPath, [observer], { encoding: 'utf8', timeout: 5000 });
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
});
