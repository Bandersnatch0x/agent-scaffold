// scaffold-stamp: agent-scaffold/templates/runtime/checks/control-plane.test.mjs@{{template-commit}}
// 运行辅助资产(与装配模板成对):控制面 CLI 的公开进程缝自测。
//
// 只通过真实子进程与标准输入/输出驱动,不导入 control-plane / merge-executor 的内部函数。
// 夹具是系统临时目录里的临时 Git 仓、临时 control-home、临时 Ed25519 密钥与伪平台 CLI;
// 伪平台以 extensionless Node 脚本落到临时目录,由 platform-observer 以 PLATFORM_CLI=node 调用。
// 同账户测试只证明失败关闭与绑定逻辑,不证明跨账户隔离;权限与 ACL 不在本测试范围。
// open('wx') 在这里是创建时排他,不是 OS 强租约或跨身份安全边界。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync as mkdtempRaw, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync, unlinkSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CONTROL = fileURLToPath(new URL('../control-plane.mjs', import.meta.url));
const EXECUTOR = fileURLToPath(new URL('../merge-executor.mjs', import.meta.url));
const POLICY = fileURLToPath(new URL('../automation-policy.mjs', import.meta.url));
const fullChain = (name, fn) => test(name, { skip: existsSync(EXECUTOR) ? false : 'not-run: 未选择可选合并执行器,仅跳过全链集成' }, fn);
const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const OTHER_HEAD = 'c'.repeat(40);
const RUN = 'run-1';
const TASK = 'task-1';
const PR = 7;
const REVISION = `sha256:${'d'.repeat(64)}`;
const FUTURE = '2099-01-01T00:00:00.000Z';

const FIXTURES = new Set();
const mkdtempSync = (prefix) => {
  const dir = mkdtempRaw(prefix);
  FIXTURES.add(dir);
  return dir;
};
process.once('exit', () => {
  for (const dir of FIXTURES) rmSync(dir, { recursive: true, force: true });
});

const parseJson = (value) => {
  try { return JSON.parse(String(value).trim()); } catch { return null; }
};
const hashOf = (runId) => createHash('sha256').update(runId).digest('hex');

/** 伪平台 CLI。以 extensionless 文件落盘,node 会把它们当 CommonJS 脚本直接运行。 */
const PLATFORM_SCRIPT = [
  "const fs = require('node:fs');",
  "const path = require('node:path');",
  "const cp = require('node:child_process');",
  'const dir = __dirname;',
  'const args = process.argv.slice(2);',
  "const calls = path.join(dir, 'calls.jsonl');",
  "fs.appendFileSync(calls, JSON.stringify({ at: new Date().toISOString(), args }) + '\\n');",
  "const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));",
  "const entries = fs.readFileSync(calls, 'utf8').split('\\n').filter(Boolean).map((line) => JSON.parse(line));",
  "const views = entries.filter((entry) => entry.args[0] === 'view').length;",
  "if (args[0] === 'view') {",
  "  const delay = (cfg.viewDelay ?? {})[String(views)];",
  "  if (delay) cp.spawnSync(process.execPath, ['-e', `setTimeout(() => {}, ${delay})`], { timeout: delay + 5000 });",
  "  if ((cfg.expireLeaseOnView ?? []).includes(views)) {",
  "    const runDir = path.join(process.env.AGENT_SCAFFOLD_CONTROL_HOME, 'runs');",
  "    const state = JSON.parse(fs.readFileSync(path.join(runDir, fs.readdirSync(runDir).find((name) => name.endsWith('.json'))), 'utf8'));",
  "    const delay = Math.max(0, Date.parse(state.lease.expiresAt) - Date.now() + 150);",
  "    cp.spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, ' + delay + ')'], { timeout: delay + 5000 });",
  "  }",
  "  const trigger = (cfg.onView ?? {})[String(views)];",
  "  if (trigger) {",
  "    const r = cp.spawnSync(process.execPath, [cfg.controlPlane, ...trigger], { encoding: 'utf8', timeout: 30000, env: process.env });",
  "    fs.appendFileSync(path.join(dir, 'triggers.log'), JSON.stringify({ views, status: r.status, stdout: r.stdout, stderr: r.stderr }) + '\\n');",
  '  }',
  '  if (cfg.viewExit) process.exit(cfg.viewExit);',
  "  const exitAt = (cfg.viewExitAt ?? {})[String(views)];",
  '  if (exitAt) process.exit(exitAt);',
  "  const merged = fs.existsSync(path.join(dir, 'merged'));",
  "  const state = merged ? 'MERGED' : ((cfg.stateAt ?? {})[String(views)] ?? cfg.pr.state);",
  "  const head = (cfg.headAt ?? {})[String(views)] ?? cfg.pr.headRefOid;",
  "  process.stdout.write(JSON.stringify({ ...cfg.pr, state, headRefOid: head }) + '\\n');",
  '  process.exit(0);',
  '}',
  "if (args[0] === 'merge') {",
  "  if (cfg.mergeExit) process.exit(cfg.mergeExit);",
  "  fs.writeFileSync(path.join(dir, 'merged'), '1');",
  `  process.stdout.write('merged\\n');`,
  '  process.exit(0);',
  '}',
  "if (args[0] === 'graphql') {",
  "  process.stdout.write(JSON.stringify({ data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] } } } } }) + '\\n');",
  '  process.exit(0);',
  '}',
  "if (String(args[0] ?? '').startsWith('repos/')) {",
  "  process.stdout.write(JSON.stringify([{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'gate' }], strict_required_status_checks_policy: true } }]) + '\\n');",
  '  process.exit(0);',
  '}',
  '',
].join('\n');

function writePlatform(dir, config) {
  writeFileSync(join(dir, 'config.json'), `${JSON.stringify({ controlPlane: CONTROL, ...config })}\n`);
  for (const name of ['pr', 'api']) writeFileSync(join(dir, name), PLATFORM_SCRIPT);
}

function prFixture(over = {}) {
  return {
    state: 'OPEN',
    headRefOid: HEAD,
    baseRefOid: BASE,
    baseRefName: 'main',
    author: { login: 'actor:1' },
    isDraft: false,
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN',
    reviewDecision: 'APPROVED',
    statusCheckRollup: [{ __typename: 'CheckRun', name: 'gate', status: 'COMPLETED', conclusion: 'SUCCESS' }],
    ...over,
  };
}

function setup({ grant = {}, evidence = {}, platform = {}, leaseMs = 60_000 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'control-plane-'));
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  const git = spawnSync('git', ['init', '-q'], { cwd: repo, encoding: 'utf8' });
  assert.equal(git.status, 0, git.stderr);
  const home = join(dir, 'control-home');
  mkdirSync(home);
  const keyPath = join(home, 'signing-key.pem');
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  writeFileSync(keyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }));
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
  const platformDir = join(dir, 'platform');
  mkdirSync(platformDir);
  writePlatform(platformDir, { pr: prFixture(), ...platform });
  const env = {
    ...process.env,
    AGENT_SCAFFOLD_OBSERVER_TIMEOUT_MS: '60000',
    AGENT_SCAFFOLD_CHILD_TIMEOUT_MS: '120000',
    AGENT_SCAFFOLD_CONTROL_HOME: home,
    AGENT_SCAFFOLD_CONTROL_SIGNING_KEY: keyPath,
    AGENT_SCAFFOLD_REPO_ROOT: repo,
    AGENT_SCAFFOLD_AUTH_PUBLIC_KEY: publicPem,
    AGENT_SCAFFOLD_RECORD_SECRET: 'test-record-secret-not-production',
    PLATFORM_CLI: process.execPath,
    MERGE_LOG_DIR: join(dir, 'runs'),
  };
  const grantPath = join(dir, 'grant.json');
  const evidencePath = join(dir, 'evidence.json');
  writeFileSync(grantPath, `${JSON.stringify({
    repo: 'example/repo',
    mode: 'merge',
    taskIds: [TASK],
    writePaths: ['scripts/example.mjs'],
    actions: ['merge'],
    targets: [{ taskId: TASK, pr: PR, acceptance: { ref: 'spec:13', revision: REVISION, requirements: ['AC-1'] } }],
    expiresAt: FUTURE,
    limits: { maxAttempts: 3 },
    ...grant,
  })}\n`);
  writeFileSync(evidencePath, `${JSON.stringify({
    taskId: TASK,
    repo: 'example/repo',
    pr: PR,
    headSha: HEAD,
    baseSha: BASE,
    verifierId: 'actor:2',
    verdict: 'pass',
    unresolved: 0,
    refs: ['receipt:7'],
    expiresAt: FUTURE,
    acceptance: {
      ref: 'spec:13',
      revision: REVISION,
      results: [{ requirementId: 'AC-1', status: 'passed', refs: ['receipt:7'] }],
    },
    ...evidence,
  })}\n`);
  return { dir, repo, home, keyPath, publicPem, platformDir, env, grantPath, evidencePath, leaseMs };
}

function runControl(t, args, options = {}) {
  const r = spawnSync(process.execPath, [...(options.preload ? ['--import', pathToFileURL(options.preload).href] : []), CONTROL, ...args], {
    cwd: options.cwd ?? t.platformDir,
    input: options.input,
    encoding: 'utf8',
    timeout: options.timeout ?? 30_000,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...t.env, ...(options.env ?? {}) },
  });
  return { ...r, json: parseJson(r.stdout) };
}

function runExecutor(t, input, options = {}) {
  const r = spawnSync(process.execPath, [EXECUTOR], {
    cwd: t.platformDir,
    input: JSON.stringify(input),
    encoding: 'utf8',
    timeout: options.timeout ?? 30_000,
    maxBuffer: 8 * 1024 * 1024,
    env: {
      ...t.env,
      AGENT_SCAFFOLD_AUTH_REVALIDATOR: options.revalidator ?? CONTROL,
      ...(options.env ?? {}),
    },
  });
  return { ...r, json: parseJson(r.stdout) };
}

const register = (t) => runControl(t, ['register', '--run-id', RUN, '--file', t.grantPath]);
function registerEvidence(t, path = t.evidencePath, extra = []) {
  // 报告者在 begin 返回后制作报告;产品入口不能给旧报告补身份。
  if (path === t.evidencePath && t.attempt) {
    const report = { ...JSON.parse(readFileSync(path, 'utf8')), runId: RUN, attemptId: t.attempt.attemptId, fence: t.attempt.fence };
    writeFileSync(path, JSON.stringify(report));
  }
  return runControl(t, ['register-evidence', '--run-id', RUN, '--task-id', TASK, '--file', path, ...extra]);
}

function begin(t, over = {}) {
  const output = runControl(t, [
    'begin', '--run-id', RUN, '--task-id', TASK, '--pr', String(PR),
    '--head-sha', over.headSha ?? HEAD, '--base-sha', over.baseSha ?? BASE,
    '--owner', over.owner ?? 'owner-1', '--lease-ms', String(over.leaseMs ?? t.leaseMs),
    ...(over.method ? ['--method', over.method] : []),
  ]);
  if (output.status === 0) t.attempt = output.json.attempt;
  return output;
}

const mint = (t) => runControl(t, ['mint', '--run-id', RUN, '--task-id', TASK]);

function strictRevalidate(t, token, over = {}) {
  return runControl(t, [
    'revalidate', '--run-id', RUN, '--task-id', TASK,
    '--attempt-id', over.attemptId, '--fence', String(over.fence), '--expect-json',
  ], {
    input: JSON.stringify({
      token,
      method: over.method,
      pin: over.pin ?? { repo: 'example/repo', pr: PR, headSha: HEAD, baseSha: BASE },
    }),
  });
}

function result(t, attempt, outcome = 'refused', over = {}) {
  return runControl(t, [
    'result', '--run-id', RUN, '--task-id', TASK, '--repo', 'example/repo', '--pr', String(PR),
    '--head-sha', attempt.headSha, '--base-sha', attempt.baseSha,
    '--attempt-id', over.attemptId ?? attempt.attemptId, '--fence', String(over.fence ?? attempt.fence),
    '--owner', over.owner ?? 'owner-1', '--state', outcome,
  ]);
}

const status = (t) => runControl(t, ['status', '--run-id', RUN]);
const sleep = (ms) => spawnSync(process.execPath, ['-e', `setTimeout(() => {}, ${ms})`], { timeout: ms + 5000 });
const callsOf = (t) => (existsSync(join(t.platformDir, 'calls.jsonl'))
  ? readFileSync(join(t.platformDir, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
  : []);
const mergeCalls = (t) => callsOf(t).filter((entry) => entry.args[0] === 'merge');
const statePathOf = (t) => join(t.home, 'runs', `${hashOf(RUN)}.json`);

function executorInput(token) {
  return {
    state: 'eligible',
    reason: 'preflight_passed',
    evaluationOnly: true,
    performed: [],
    pin: { repo: 'example/repo', pr: PR, headSha: HEAD, baseSha: BASE },
    next: ['refresh_platform', 'conditional_write'],
    authorization: token,
  };
}

test('控制面:注册、开始、签发后,真实评估入口给出 eligible', () => {
  const t = setup();
  const r = register(t);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.json.phase, 'active');
  const s = status(t);
  assert.equal(s.status, 0, s.stderr);
  assert.equal(s.json.phase, 'active');
  assert.deepEqual(s.json.targets[0].acceptance.requirements, ['AC-1']);
  assert.equal(s.json.expiresAt, FUTURE);
  assert.equal(s.json.limits.maxAttempts, 3);
  const b = begin(t);
  assert.equal(b.status, 0, b.stderr);
  assert.equal(b.json.attempt.state, 'active');
  assert.equal(b.json.lease.owner, 'owner-1');
  assert.equal(b.json.lease.fence, b.json.attempt.fence);
  assert.equal(registerEvidence(t).status, 0);
  const m = mint(t);
  assert.equal(m.status, 0, m.stderr);
  assert.equal(m.json.version, 2);
  assert.equal(m.json.algorithm, 'ed25519');
  assert.deepEqual(m.json.payload.grant.taskIds, [TASK]);
  assert.deepEqual(m.json.payload.grant.writePaths, ['scripts/example.mjs']);
  assert.deepEqual(m.json.payload.grant.actions, ['merge']);
  assert.equal(m.json.payload.grant.expiresAt, FUTURE);
  assert.equal(m.json.payload.grant.targets[0].pr, PR);
  assert.equal(m.json.payload.run.attemptId, b.json.attempt.attemptId);
  assert.equal(m.json.payload.run.fence, b.json.attempt.fence);
  assert.equal(m.json.payload.run.leaseExpiresAt, b.json.lease.expiresAt);
  assert.equal(m.json.payload.evidence.attemptId, b.json.attempt.attemptId);
  assert.equal(m.json.payload.evidence.fence, b.json.attempt.fence);
  const policy = spawnSync(process.execPath, [POLICY], {
    input: JSON.stringify({ ...m.json.payload, authorization: m.json }),
    encoding: 'utf8', timeout: 10_000, env: t.env,
  });
  assert.equal(policy.status, 0, policy.stderr);
  assert.equal(JSON.parse(policy.stdout).state, 'eligible');
});

test('控制面:重复注册不覆盖;control-home 或密钥落在仓内即拒绝', () => {
  const t = setup();
  assert.equal(register(t).status, 0);
  const again = register(t);
  assert.notEqual(again.status, 0);
  assert.equal(again.json.reason, 'run_exists');
  assert.equal(status(t).json.phase, 'active');

  const innerHome = join(t.repo, '.control');
  mkdirSync(innerHome);
  const insideHome = runControl(t, ['register', '--run-id', 'run-2', '--file', t.grantPath], {
    env: { AGENT_SCAFFOLD_CONTROL_HOME: innerHome },
  });
  assert.notEqual(insideHome.status, 0);
  assert.match(insideHome.json.reason, /inside_repo/);

  const { privateKey } = generateKeyPairSync('ed25519');
  const innerKey = join(t.repo, 'signing-key.pem');
  writeFileSync(innerKey, privateKey.export({ type: 'pkcs8', format: 'pem' }));
  const insideKey = runControl(t, ['register', '--run-id', 'run-2', '--file', t.grantPath], {
    env: { AGENT_SCAFFOLD_CONTROL_SIGNING_KEY: innerKey },
  });
  assert.notEqual(insideKey.status, 0);
  assert.match(insideKey.json.reason, /inside_repo/);
});

test('控制面:没有尝试不签发;证据可后补,缺失时不签发', () => {
  const t = setup();
  assert.equal(register(t).status, 0);
  const early = mint(t);
  assert.notEqual(early.status, 0);
  assert.equal(early.json.reason, 'no_active_attempt');

  const b = begin(t);
  assert.equal(b.status, 0, b.stderr);
  const noEvidence = mint(t);
  assert.notEqual(noEvidence.status, 0);
  assert.equal(noEvidence.json.reason, 'evidence_missing');

  assert.equal(registerEvidence(t).status, 0);
  const late = mint(t);
  assert.equal(late.status, 0, late.stderr);
  assert.equal(late.json.payload.evidence.headSha, HEAD);
});

test('控制面:预算按已持久化尝试消费,重复签发不能绕过', () => {
  const t = setup({ grant: { limits: { maxAttempts: 1 } } });
  assert.equal(register(t).status, 0);
  const b = begin(t);
  assert.equal(b.status, 0, b.stderr);
  assert.equal(registerEvidence(t).status, 0);
  assert.equal(mint(t).status, 0);
  assert.equal(mint(t).status, 0, '同一尝试重复签发不消耗新预算');
  assert.equal(result(t, b.json.attempt, 'refused').status, 0);
  const second = begin(t);
  assert.notEqual(second.status, 0);
  assert.equal(second.json.reason, 'budget_exhausted');
});

test('控制面:单写者租约、未知结果必须显式对账后才可新尝试', () => {
  const t = setup();
  assert.equal(register(t).status, 0);
  const first = begin(t);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(registerEvidence(t).status, 0);
  const competing = begin(t);
  assert.notEqual(competing.status, 0);
  assert.equal(competing.json.reason, 'reconcile_required');

  assert.equal(result(t, first.json.attempt, 'unknown').status, 0);
  const afterUnknown = mint(t);
  assert.notEqual(afterUnknown.status, 0);
  assert.equal(afterUnknown.json.reason, 'attempt_unknown');
  assert.equal(begin(t).json.reason, 'reconcile_required');

  const reconciled = runControl(t, [
    'reconcile', '--run-id', RUN, '--task-id', TASK, '--repo', 'example/repo', '--pr', String(PR),
    '--head-sha', HEAD, '--base-sha', BASE,
    '--attempt-id', first.json.attempt.attemptId, '--fence', String(first.json.attempt.fence),
    '--owner', 'owner-1', '--resolution', 'not-merged',
  ]);
  assert.equal(reconciled.status, 0, reconciled.stderr);
  const second = begin(t);
  assert.equal(second.status, 0, second.stderr);
  assert.ok(second.json.attempt.fence > first.json.attempt.fence);
});

test('控制面:晚到或错配结果不得覆盖当前尝试', () => {
  const t = setup();
  assert.equal(register(t).status, 0);
  const first = begin(t);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(registerEvidence(t).status, 0);
  assert.equal(result(t, first.json.attempt, 'refused').status, 0);
  const second = begin(t);
  assert.equal(second.status, 0, second.stderr);
  const late = result(t, first.json.attempt, 'merged');
  assert.notEqual(late.status, 0);
  assert.equal(late.json.reason, 'stale_result');
  const wrongFence = result(t, second.json.attempt, 'refused', { fence: second.json.attempt.fence + 1 });
  assert.notEqual(wrongFence.status, 0);
  assert.equal(wrongFence.json.reason, 'stale_result');
  const wrongOwner = result(t, second.json.attempt, 'refused', { owner: 'someone-else' });
  assert.notEqual(wrongOwner.status, 0);
  assert.equal(wrongOwner.json.reason, 'stale_result');
  assert.equal(result(t, second.json.attempt, 'refused').status, 0);
  const replay = result(t, second.json.attempt, 'refused');
  assert.equal(replay.status, 0);
  assert.equal(replay.json.replayed, true);
});

test('控制面:暂停、恢复、撤销、停止都阻止新写入且不自动延长授权', () => {
  const t = setup();
  assert.equal(register(t).status, 0);
  const before = status(t).json.expiresAt;
  const b = begin(t);
  assert.equal(b.status, 0, b.stderr);
  assert.equal(registerEvidence(t).status, 0);
  assert.equal(runControl(t, ['pause', '--run-id', RUN]).status, 0);
  const paused = mint(t);
  assert.notEqual(paused.status, 0);
  assert.equal(paused.json.reason, 'phase_paused');
  const resumeBlocked = runControl(t, ['resume', '--run-id', RUN]);
  assert.notEqual(resumeBlocked.status, 0);
  assert.equal(resumeBlocked.json.reason, 'reconcile_required');
  assert.equal(result(t, b.json.attempt, 'refused').status, 0);
  assert.equal(runControl(t, ['resume', '--run-id', RUN]).status, 0);
  assert.equal(status(t).json.expiresAt, before, '恢复不自动延长授权');
  assert.equal(runControl(t, ['revoke', '--run-id', RUN]).status, 0);
  const afterRevoke = begin(t);
  assert.notEqual(afterRevoke.status, 0);
  assert.equal(afterRevoke.json.reason, 'phase_revoked');
  const stopAfterRevoke = runControl(t, ['stop', '--run-id', RUN]);
  assert.notEqual(stopAfterRevoke.status, 0);
  assert.equal(stopAfterRevoke.json.reason, 'phase_terminal');
});

test('控制面:停止态同样拒绝签发', () => {
  const t = setup();
  assert.equal(register(t).status, 0);
  assert.equal(begin(t).status, 0);
  assert.equal(registerEvidence(t).status, 0);
  assert.equal(runControl(t, ['stop', '--run-id', RUN]).status, 0);
  const stopped = mint(t);
  assert.notEqual(stopped.status, 0);
  assert.equal(stopped.json.reason, 'phase_stopped');
});

test('控制面:状态被篡改或截断即失败关闭;残留锁不按时间抢占', () => {
  const t = setup();
  assert.equal(register(t).status, 0);
  const path = statePathOf(t);
  const original = readFileSync(path, 'utf8');
  const tampered = JSON.parse(original);
  tampered.phase = 'revoked';
  writeFileSync(path, JSON.stringify(tampered));
  const corrupt = status(t);
  assert.notEqual(corrupt.status, 0);
  assert.equal(corrupt.json.reason, 'state_corrupt');
  writeFileSync(path, original);
  assert.equal(status(t).status, 0, '恢复原签名状态后可读');

  writeFileSync(path, original.slice(0, -20));
  assert.equal(status(t).json.reason, 'state_corrupt');
  writeFileSync(path, original);

  const lock = join(t.home, 'runs', `${hashOf(RUN)}.lock`);
  writeFileSync(lock, JSON.stringify({ pid: 1, at: '2000-01-01T00:00:00.000Z' }));
  const old = new Date(Date.now() - 86_400_000);
  utimesSync(lock, old, old);
  const locked = begin(t);
  assert.notEqual(locked.status, 0);
  assert.equal(locked.json.reason, 'lock_held');
  unlinkSync(lock);
  assert.equal(begin(t).status, 0, '显式移除残留锁后可继续');
});

test('控制面:两个进程同时 begin,只有一个取得尝试与租约', async () => {
  const t = setup();
  assert.equal(register(t).status, 0);
  const args = [
    'begin', '--run-id', RUN, '--task-id', TASK, '--pr', String(PR),
    '--head-sha', HEAD, '--base-sha', BASE, '--owner', 'owner-1', '--lease-ms', '60000',
  ];
  const runOne = () => new Promise((resolve) => {
    const child = spawn(process.execPath, [CONTROL, ...args], { cwd: t.platformDir, env: t.env });
    let stdout = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.on('close', (status) => resolve({ status, json: parseJson(stdout) }));
  });
  const outcomes = await Promise.all([runOne(), runOne()]);
  assert.equal(outcomes.filter((outcome) => outcome.status === 0).length, 1, JSON.stringify(outcomes));
  const loser = outcomes.find((outcome) => outcome.status !== 0);
  assert.match(loser.json.reason, /^(lock_held|reconcile_required)$/);
  const s = status(t);
  assert.equal(s.json.usage.attempts, 1);
  assert.ok(s.json.attempt);
  t.attempt = s.json.attempt;
  assert.equal(registerEvidence(t).status, 0);
});

test('控制面:严格重验证绑定原 token、attempt、fence、pin 与 method,拒绝替换', () => {
  const t = setup();
  assert.equal(register(t).status, 0);
  const b = begin(t);
  assert.equal(b.status, 0, b.stderr);
  assert.equal(registerEvidence(t).status, 0);
  const token = mint(t).json;
  const fresh = strictRevalidate(t, token, { attemptId: b.json.attempt.attemptId, fence: b.json.attempt.fence, method: 'squash' });
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.equal(fresh.json.payload.run.attemptId, b.json.attempt.attemptId);
  assert.equal(fresh.json.payload.run.fence, b.json.attempt.fence);

  const wrongAttempt = strictRevalidate(t, token, { attemptId: 'other-attempt', fence: b.json.attempt.fence, method: 'squash' });
  assert.notEqual(wrongAttempt.status, 0);
  assert.match(wrongAttempt.json.reason, /attempt_mismatch/);

  const wrongPin = strictRevalidate(t, token, {
    attemptId: b.json.attempt.attemptId, fence: b.json.attempt.fence, method: 'squash',
    pin: { repo: 'example/repo', pr: PR, headSha: OTHER_HEAD, baseSha: BASE },
  });
  assert.notEqual(wrongPin.status, 0);
  assert.equal(wrongPin.json.reason, 'pin_mismatch');

  const wrongMethod = strictRevalidate(t, token, {
    attemptId: b.json.attempt.attemptId, fence: b.json.attempt.fence, method: 'rebase',
  });
  assert.notEqual(wrongMethod.status, 0);
  assert.equal(wrongMethod.json.reason, 'method_mismatch');

  const tampered = JSON.parse(JSON.stringify(token));
  tampered.signature = Buffer.from('not-a-signature').toString('base64');
  const badToken = strictRevalidate(t, tampered, { attemptId: b.json.attempt.attemptId, fence: b.json.attempt.fence, method: 'squash' });
  assert.notEqual(badToken.status, 0);
  assert.equal(badToken.json.reason, 'token_invalid');

  const otherGrant = join(t.dir, 'grant-2.json');
  const otherEvidence = join(t.dir, 'evidence-2.json');
  const grant = JSON.parse(readFileSync(t.grantPath, 'utf8'));
  grant.taskIds = ['task-2'];
  grant.targets = [{ taskId: 'task-2', pr: 8, acceptance: { ref: 'spec:14', revision: REVISION, requirements: ['AC-1'] } }];
  writeFileSync(otherGrant, JSON.stringify(grant));
  const ev = JSON.parse(readFileSync(t.evidencePath, 'utf8'));
  ev.taskId = 'task-2'; ev.pr = 8; ev.acceptance.ref = 'spec:14';
  writeFileSync(otherEvidence, JSON.stringify(ev));
  assert.equal(runControl(t, ['register', '--run-id', 'run-2', '--file', otherGrant]).status, 0);
  const otherBegin = runControl(t, [
    'begin', '--run-id', 'run-2', '--task-id', 'task-2', '--pr', '8',
    '--head-sha', HEAD, '--base-sha', BASE, '--owner', 'owner-2', '--lease-ms', '60000',
  ]);
  assert.equal(otherBegin.status, 0, otherBegin.stderr);
  writeFileSync(otherEvidence, JSON.stringify({ ...ev, runId: 'run-2', attemptId: otherBegin.json.attempt.attemptId, fence: otherBegin.json.attempt.fence }));
  assert.equal(runControl(t, ['register-evidence', '--run-id', 'run-2', '--task-id', 'task-2', '--file', otherEvidence]).status, 0);
  const otherToken = runControl(t, ['mint', '--run-id', 'run-2', '--task-id', 'task-2']).json;
  const swapped = strictRevalidate(t, otherToken, { attemptId: b.json.attempt.attemptId, fence: b.json.attempt.fence, method: 'squash' });
  assert.notEqual(swapped.status, 0);
  assert.match(swapped.json.reason, /token_mismatch|scope_mismatch/);
});

test('控制面:观察失败、pin 变化与授权过期都失败关闭', () => {
  const failed = setup({ platform: { viewExit: 1 } });
  assert.equal(register(failed).status, 0);
  assert.equal(begin(failed).status, 0);
  assert.equal(registerEvidence(failed).status, 0);
  const noObservation = mint(failed);
  assert.notEqual(noObservation.status, 0);
  assert.equal(noObservation.json.state, 'unknown');
  assert.match(noObservation.json.reason, /observation_/);

  const moved = setup({ platform: { pr: prFixture({ headRefOid: OTHER_HEAD }) } });
  assert.equal(register(moved).status, 0);
  assert.equal(begin(moved).status, 0);
  assert.equal(registerEvidence(moved).status, 0);
  const changed = mint(moved);
  assert.notEqual(changed.status, 0);
  assert.equal(changed.json.reason, 'pin_changed');

  const expired = setup({ grant: { expiresAt: '2000-01-01T00:00:00.000Z' } });
  assert.equal(register(expired).status, 0);
  const lateBegin = begin(expired);
  assert.notEqual(lateBegin.status, 0);
  assert.equal(lateBegin.json.reason, 'grant_expired');
});

test('控制面:陈旧证据与作者自验证据不能放行', () => {
  const stale = setup({ evidence: { expiresAt: '2000-01-01T00:00:00.000Z' } });
  assert.equal(register(stale).status, 0);
  assert.equal(begin(stale).status, 0);
  assert.equal(registerEvidence(stale).status, 0);
  const staleMint = mint(stale);
  assert.notEqual(staleMint.status, 0);
  assert.equal(staleMint.json.reason, 'evidence_expired');

  const self = setup({ evidence: { verifierId: 'actor:1' } });
  assert.equal(register(self).status, 0);
  assert.equal(begin(self).status, 0);
  assert.equal(registerEvidence(self).status, 0, '登记只绑定报告者,不证明内容真实');
  const selfMint = mint(self);
  assert.notEqual(selfMint.status, 0);
  assert.equal(selfMint.json.reason, 'independent_verifier_required');

  const wrongPin = setup({ evidence: { headSha: OTHER_HEAD } });
  assert.equal(register(wrongPin).status, 0);
  assert.equal(begin(wrongPin).status, 0);
  const pinReport = registerEvidence(wrongPin);
  assert.equal(pinReport.json.reason, 'evidence_scope_mismatch');
  const pinMint = mint(wrongPin);
  assert.notEqual(pinMint.status, 0);
  assert.equal(pinMint.json.reason, 'evidence_missing');

  const mismatch = setup();
  assert.equal(register(mismatch).status, 0);
  assert.equal(begin(mismatch).status, 0);
  assert.equal(registerEvidence(mismatch).status, 0);
  const wrongRevision = JSON.parse(readFileSync(mismatch.evidencePath, 'utf8'));
  wrongRevision.acceptance.revision = `sha256:${'e'.repeat(64)}`;
  const wrongPath = join(mismatch.dir, 'wrong-evidence.json');
  writeFileSync(wrongPath, JSON.stringify(wrongRevision));
  const rejected = registerEvidence(mismatch, wrongPath);
  assert.notEqual(rejected.status, 0);
  assert.equal(rejected.json.reason, 'acceptance_mismatch');
});

fullChain('全链:真实评估、执行器二次重验证与一次条件写入;同 pin 不重放', () => {
  const t = setup();
  assert.equal(register(t).status, 0);
  const b = begin(t);
  assert.equal(b.status, 0, b.stderr);
  assert.equal(registerEvidence(t).status, 0);
  const token = mint(t).json;
  const input = executorInput(token);
  const first = runExecutor(t, input);
  assert.equal(first.status, 0, `${first.stderr}\n${first.stdout}`);
  assert.equal(first.json.state, 'merged');
  assert.deepEqual(first.json.performed, ['merge']);
  const merges = mergeCalls(t);
  assert.equal(merges.length, 1);
  const argv = merges[0].args;
  assert.equal(argv[argv.indexOf('--match-head-commit') + 1], HEAD);
  assert.ok(argv.includes('--squash'));
  assert.ok(readdirSync(t.env.MERGE_LOG_DIR).some((name) => name.endsWith('.json')));

  const second = runExecutor(t, input);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.json.replayed, true);
  assert.equal(mergeCalls(t).length, 1, '同 pin 第二次不得产生第二次合并');
  assertFinalReleaseFailure();
});

fullChain('全链:平台读取期间撤销,二次重验证拒绝且零意图零写入', () => {
  const t = setup({ platform: { onView: { '3': ['revoke', '--run-id', RUN] } } });
  assert.equal(register(t).status, 0);
  assert.equal(begin(t).status, 0);
  assert.equal(registerEvidence(t).status, 0);
  const token = mint(t).json;
  const run = runExecutor(t, executorInput(token));
  assert.notEqual(run.status, 0);
  assert.equal(run.json.state, 'refused');
  assert.match(run.json.reason, /phase_revoked|authorization_revalidation/);
  assert.equal(mergeCalls(t).length, 0);
  const records = existsSync(t.env.MERGE_LOG_DIR)
    ? readdirSync(t.env.MERGE_LOG_DIR).filter((name) => name.endsWith('.json'))
    : [];
  assert.equal(records.length, 0, '拒绝时不得创建运行意图记录');
});

fullChain('全链:租约过期后控制面与执行器均拒绝,零写入', () => {
  const t = setup({ leaseMs: 8000 });
  assert.equal(register(t).status, 0);
  assert.equal(begin(t).status, 0);
  assert.equal(registerEvidence(t).status, 0);
  const token = mint(t).json;
  sleep(8500);
  const expired = mint(t);
  assert.notEqual(expired.status, 0);
  assert.equal(expired.json.reason, 'lease_expired');
  const run = runExecutor(t, executorInput(token));
  assert.notEqual(run.status, 0);
  assert.match(run.json.state, /unknown|refused/);
  assert.equal(mergeCalls(t).length, 0);
});

fullChain('全链:证据过期后控制面与执行器均拒绝,零写入', () => {
  const t = setup({ leaseMs: 120_000 });
  assert.equal(register(t).status, 0);
  assert.equal(begin(t).status, 0);
  assert.equal(registerEvidence(t).status, 0);
  const minted = mint(t);
  assert.equal(minted.status, 0, minted.stderr);
  assert.equal(minted.json.version, 2);
  assert.equal(minted.json.algorithm, 'ed25519');
  assert.match(minted.json.signature, /^[A-Za-z0-9+/]+=*$/);
  const { payload } = minted.json;
  assert.equal(payload.method, 'squash');
  assert.equal(payload.grant.runId, RUN);
  assert.equal(payload.grant.repo, 'example/repo');
  assert.deepEqual(payload.grant.taskIds, [TASK]);
  assert.deepEqual(payload.grant.writePaths, ['scripts/example.mjs']);
  assert.deepEqual(payload.grant.actions, ['merge']);
  assert.equal(payload.grant.targets[0].taskId, TASK);
  assert.equal(payload.grant.targets[0].pr, PR);
  assert.equal(payload.grant.targets[0].acceptance.ref, 'spec:13');
  assert.equal(payload.grant.targets[0].acceptance.revision, REVISION);
  assert.deepEqual(payload.grant.targets[0].acceptance.requirements, ['AC-1']);
  assert.equal(payload.grant.expiresAt, FUTURE);
  assert.equal(payload.request.runId, RUN);
  assert.equal(payload.request.taskId, TASK);
  assert.equal(payload.request.repo, 'example/repo');
  assert.equal(payload.request.pr, PR);
  assert.equal(payload.request.headSha, HEAD);
  assert.equal(payload.request.baseSha, BASE);
  assert.equal(payload.request.attemptId, t.attempt.attemptId);
  assert.equal(payload.request.fence, t.attempt.fence);
  assert.equal(payload.run.runId, RUN);
  assert.equal(payload.run.attemptId, t.attempt.attemptId);
  assert.equal(payload.run.fence, t.attempt.fence);
  assert.equal(payload.snapshot.repo, 'example/repo');
  assert.equal(payload.snapshot.pr, PR);
  assert.equal(payload.snapshot.headSha, HEAD);
  assert.equal(payload.snapshot.baseSha, BASE);
  assert.equal(payload.evidence.runId, RUN);
  assert.equal(payload.evidence.taskId, TASK);
  assert.equal(payload.evidence.repo, 'example/repo');
  assert.equal(payload.evidence.pr, PR);
  assert.equal(payload.evidence.headSha, HEAD);
  assert.equal(payload.evidence.baseSha, BASE);
  assert.equal(payload.evidence.attemptId, t.attempt.attemptId);
  assert.equal(payload.evidence.fence, t.attempt.fence);

  const replacement = JSON.parse(readFileSync(t.evidencePath, 'utf8'));
  replacement.expiresAt = new Date(Date.now() + 30000).toISOString();
  writeFileSync(t.evidencePath, JSON.stringify(replacement));
  assert.equal(registerEvidence(t, t.evidencePath, ['--replace']).status, 0);
  const replacedEvidence = JSON.parse(readFileSync(t.evidencePath, 'utf8'));
  assert.equal(replacedEvidence.runId, RUN);
  assert.equal(replacedEvidence.taskId, TASK);
  assert.equal(replacedEvidence.attemptId, t.attempt.attemptId);
  assert.equal(replacedEvidence.fence, t.attempt.fence);

  sleep(Math.max(0, Date.parse(replacedEvidence.expiresAt) - Date.now() + 100));
  const expired = mint(t);
  assert.notEqual(expired.status, 0);
  assert.equal(expired.json.reason, 'evidence_expired');
  const run = runExecutor(t, executorInput(minted.json));
  assert.notEqual(run.status, 0);
  assert.equal(run.json.state, 'refused');
  assert.equal(run.json.reason, 'evidence_expired');
  assert.equal(mergeCalls(t).length, 0);
});

fullChain('全链:第二重验证换成另一运行的 token 时,执行器零写入', () => {
  const t = setup();
  assert.equal(register(t).status, 0);
  assert.equal(begin(t).status, 0);
  assert.equal(registerEvidence(t).status, 0);
  const goodToken = mint(t).json;

  const otherGrant = join(t.dir, 'grant-other.json');
  const otherEvidence = join(t.dir, 'evidence-other.json');
  const grant = JSON.parse(readFileSync(t.grantPath, 'utf8'));
  grant.taskIds = ['task-9'];
  grant.targets = [{ taskId: 'task-9', pr: 9, acceptance: { ref: 'spec:19', revision: REVISION, requirements: ['AC-1'] } }];
  writeFileSync(otherGrant, JSON.stringify(grant));
  const ev = JSON.parse(readFileSync(t.evidencePath, 'utf8'));
  ev.taskId = 'task-9'; ev.pr = 9; ev.acceptance.ref = 'spec:19';
  writeFileSync(otherEvidence, JSON.stringify(ev));
  assert.equal(runControl(t, ['register', '--run-id', 'run-9', '--file', otherGrant]).status, 0);
  const otherBegin = runControl(t, [
    'begin', '--run-id', 'run-9', '--task-id', 'task-9', '--pr', '9',
    '--head-sha', HEAD, '--base-sha', BASE, '--owner', 'owner-9', '--lease-ms', '60000',
  ]);
  assert.equal(otherBegin.status, 0, otherBegin.stderr);
  writeFileSync(otherEvidence, JSON.stringify({ ...ev, runId: 'run-9', attemptId: otherBegin.json.attempt.attemptId, fence: otherBegin.json.attempt.fence }));
  assert.equal(runControl(t, ['register-evidence', '--run-id', 'run-9', '--task-id', 'task-9', '--file', otherEvidence]).status, 0);
  const badToken = runControl(t, ['mint', '--run-id', 'run-9', '--task-id', 'task-9']).json;

  const goodPath = join(t.dir, 'good-token.json');
  const badPath = join(t.dir, 'bad-token.json');
  writeFileSync(goodPath, JSON.stringify(goodToken));
  writeFileSync(badPath, JSON.stringify(badToken));
  const wrapper = join(t.dir, 'revalidator.mjs');
  writeFileSync(wrapper, [
    "import { readFileSync } from 'node:fs';",
    "import { existsSync, writeFileSync } from 'node:fs';",
    "const seen = process.env.GOOD_TOKEN + '.seen';",
    "const path = existsSync(seen) ? process.env.BAD_TOKEN : process.env.GOOD_TOKEN;",
    "writeFileSync(seen, '1');",
    "process.stdout.write(readFileSync(path, 'utf8'));",
    '',
  ].join('\n'));
  const run = runExecutor(t, executorInput(goodToken), {
    revalidator: wrapper,
    env: { GOOD_TOKEN: goodPath, BAD_TOKEN: badPath },
  });
  assert.notEqual(run.status, 0);
  assert.equal(run.json.state, 'refused');
  assert.match(run.json.reason, /authorization_(attempt_)?mismatch|authorization_stopped/);
  assert.equal(mergeCalls(t).length, 0);
});

fullChain('全链:执行器重读平台失败时零写入', () => {
  const t = setup({ platform: { viewExitAt: { '3': 1 } } });
  assert.equal(register(t).status, 0);
  assert.equal(begin(t).status, 0);
  assert.equal(registerEvidence(t).status, 0);
  const token = mint(t).json;
  const run = runExecutor(t, executorInput(token));
  assert.notEqual(run.status, 0);
  assert.equal(run.json.state, 'unknown');
  assert.equal(mergeCalls(t).length, 0);
});

for (const insideName of ['..evil', '..evil/nested']) test('修订二:仓内双点前缀路径拒绝 '+insideName, () => {
  const t=setup(); const inside=join(t.repo,insideName); mkdirSync(inside,{recursive:true});
  const home=runControl(t,['register','--run-id',RUN,'--file',t.grantPath],{env:{AGENT_SCAFFOLD_CONTROL_HOME:inside}});
  assert.equal(home.json.reason,'control_home_inside_repo');
  const key=join(inside,'key.pem'); writeFileSync(key,readFileSync(t.keyPath));
  const output=runControl(t,['register','--run-id',RUN,'--file',t.grantPath],{env:{AGENT_SCAFFOLD_CONTROL_SIGNING_KEY:key}});
  assert.equal(output.json.reason,'signing_key_inside_repo'); assert.equal(existsSync(join(inside,'runs')),false);
});
test('修订二:合法签名状态错放runId及旧schema均失败关闭', () => {
  const t=setup(); assert.equal(register(t).status,0);
  writeFileSync(join(t.home,'runs',hashOf('run-other')+'.json'),readFileSync(statePathOf(t)));
  assert.equal(runControl(t,['status','--run-id','run-other']).json.reason,'state_corrupt');
  assert.equal(runControl(t,['begin','--run-id','run-other','--task-id',TASK,'--pr',String(PR),'--head-sha',HEAD,'--base-sha',BASE,'--owner','owner-1']).json.reason,'state_corrupt');
});
for(const grant of [{mode:'watch'},{mode:null},{holds:['merge','merge']},{holds:['shell']},{holds:null},{stopWhen:''},{stopWhen:{command:'run'}},{expiresAt:undefined,stopWhen:'manual stop'}]) test('修订二:授权有限字段拒绝非法登记 '+JSON.stringify(grant),()=>{
 const t=setup({grant});const output=register(t);assert.equal(output.status,2);assert.equal(output.json.reason,'grant_shape');
});
test('修订二:停止描述只登记,期限必需,holds沿用闭集动作阻断',()=>{
 const t=setup({grant:{stopWhen:'never execute this text',holds:['merge']}}); assert.equal(register(t).status,0);
 assert.equal(begin(t).status,0);assert.equal(registerEvidence(t).status,0);
 assert.equal(status(t).json.mode,'merge');assert.deepEqual(status(t).json.holds,['merge']);assert.equal(status(t).json.stopWhen,'never execute this text');
 assert.equal(mint(t).json.reason,'run_stopped');
 const normal=setup({grant:{stopWhen:'literal description, not a predicate'}});assert.equal(register(normal).status,0);assert.equal(begin(normal).status,0);assert.equal(registerEvidence(normal).status,0);assert.equal(mint(normal).status,0);
});
test('修订二:证据只能在begin后由报告者给出八要素,拒绝旧报告自动补齐',()=>{
 const t=setup();assert.equal(register(t).status,0);
 assert.equal(registerEvidence(t).json.reason,'evidence_shape');
 const report=JSON.parse(readFileSync(t.evidencePath));Object.assign(report,{runId:RUN,attemptId:'report-attempt',fence:1});writeFileSync(t.evidencePath,JSON.stringify(report));
 assert.equal(registerEvidence(t).json.reason,'no_active_attempt');
 const b=begin(t);assert.equal(b.status,0);assert.equal(registerEvidence(t).status,0);assert.equal(mint(t).status,0);
 const oldPath=join(t.dir,'old-evidence.json');writeFileSync(oldPath,readFileSync(t.evidencePath));
 assert.equal(result(t,b.json.attempt).status,0);const second=begin(t);assert.equal(second.status,0);
 assert.equal(mint(t).json.reason,'evidence_missing');
 assert.equal(registerEvidence(t,oldPath,['--replace']).json.reason,'evidence_scope_mismatch');
 assert.equal(registerEvidence(t).status,0);const current=mint(t);assert.equal(current.status,0);assert.equal(current.json.payload.evidence.attemptId,second.json.attempt.attemptId);
 assert.equal(status(t).json.evidence.length,2,'旧报告保留供查证,不覆盖或自动迁移');
});
for(const [field,value] of [['runId','run-other'],['taskId','task-other'],['repo','example/other'],['pr',8],['headSha',OTHER_HEAD],['baseSha',OTHER_HEAD],['attemptId','attempt-other'],['fence',99]]) test('修订二:报告八要素任一错配即拒绝 '+field,()=>{
 const t=setup();assert.equal(register(t).status,0);assert.equal(begin(t).status,0);assert.equal(registerEvidence(t).status,0);
 const path=join(t.dir,'mismatch.json');const report=JSON.parse(readFileSync(t.evidencePath));report[field]=value;writeFileSync(path,JSON.stringify(report));
 assert.equal(registerEvidence(t,path,['--replace']).json.reason,'evidence_scope_mismatch');assert.equal(mint(t).status,0,'错配报告不覆盖原有效报告');
});
for(const args of [['--attempt-id','a'],['--fence','1'],['--attempt-id','a','--fence','1'],['--expect-json'],['--expect-json','--attempt-id','a'],['--expect-json','--fence','1']]) test('修订二:严格重验证参数必须成组 '+args.join(' '),()=>{
 const t=setup();assert.equal(register(t).status,0);const output=runControl(t,['revalidate','--run-id',RUN,'--task-id',TASK,...args],{input:'{}'});assert.equal(output.status,2);assert.equal(output.json.reason,'usage');
});
test('修订二:观察期间租约到期不返回token',()=>{
 // 租约缩到 2.5 秒,伪平台的计时等待最多 2.65 秒,给观察器 10 秒超时预留 7.35 秒余量。
 const t=setup({leaseMs:2500,platform:{expireLeaseOnView:[1]}});assert.equal(register(t).status,0);assert.equal(begin(t).status,0);assert.equal(registerEvidence(t).status,0);const before=status(t).json;assert.equal(before.lease.expired,false);
 const output=mint(t);const views=callsOf(t).filter((entry)=>entry.args[0]==='view');assert.equal(views.length,1);assert.ok(Date.parse(views[0].at)<Date.parse(before.lease.expiresAt),'观察开始时租约仍须有效');assert.equal(output.json.reason,'lease_expired');assert.notEqual(output.status,0);assert.equal(output.json.signature,undefined);
});
fullChain('全链:第二轮观察跨租约到期仍然零意图零写入',()=>{
 const t=setup({leaseMs:10000,platform:{expireLeaseOnView:[4]}});assert.equal(register(t).status,0);assert.equal(begin(t).status,0);assert.equal(registerEvidence(t).status,0);const token=mint(t);assert.equal(token.status,0);
 const output=runExecutor(t,executorInput(token.json),{timeout:50000});assert.equal(output.json.state,'refused');assert.equal(output.json.reason,'lease_expired');assert.equal(mergeCalls(t).length,0);
 assert.equal(existsSync(t.env.MERGE_LOG_DIR)?readdirSync(t.env.MERGE_LOG_DIR).filter((name)=>name.endsWith('.json')).length:0,0);
});

// 故障只注入独占夹具内的精确锁路径;同步内建导出后仍通过真实 CLI 进程执行。
function lockFault(t, fault = {}) {
  const preload = join(t.dir, 'lock-fault.mjs');
  const audit = join(t.dir, 'lock-fault.jsonl');
  writeFileSync(preload, [
    "import fs from 'node:fs';",
    "import { syncBuiltinESMExports } from 'node:module';",
    `const lock = ${JSON.stringify(join(t.home, 'runs', `${hashOf(RUN)}.lock`))};`,
    `const state = ${JSON.stringify(statePathOf(t))};`,
    `const audit = ${JSON.stringify(audit)};`,
    `const fault = ${JSON.stringify(fault)};`,
    'const original = { ...fs };',
    'let lockFd;',
    "const note = (event) => original.appendFileSync(audit, JSON.stringify(event) + '\\n');",
    "const failure = (code) => Object.assign(new Error('private failure ' + lock), { code, extra: { path: lock }, path: lock });",
    "fs.openSync = (path, ...args) => { const fd = original.openSync(path, ...args); if (path === lock) lockFd = fd; return fd; };",
    "fs.writeSync = (fd, ...args) => { if (fd === lockFd) { note('write'); if (fault.write) throw failure('EIO'); } return original.writeSync(fd, ...args); };",
    "fs.closeSync = (fd) => { if (fd !== lockFd) return original.closeSync(fd); note('close'); original.closeSync(fd); if (fault.close) throw failure('EIO'); lockFd = undefined; };",
    "fs.unlinkSync = (path) => { if (path !== lock) return original.unlinkSync(path); note('unlink'); if (fault.unlink === 'ENOENT') { original.unlinkSync(path); throw failure('ENOENT'); } if (fault.unlink) throw failure(fault.unlink); return original.unlinkSync(path); };",
    "fs.existsSync = (path) => { if (path === state) { note('business-read'); if (fault.operation) throw failure('EIO'); } return original.existsSync(path); };",
    'syncBuiltinESMExports();',
    '',
  ].join('\n'));
  return { preload, events: () => readFileSync(audit, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) };
}

function assertReleaseFailure(output, operationReason) {
  assert.equal(output.error, undefined, output.error?.message);
  assert.equal(output.signal, null);
  assert.equal(output.stderr, '');
  assert.equal(output.status, 4, output.stdout);
  assert.deepEqual(output.json, {
    ok: false, state: 'unknown', reason: 'lock_release_failed',
    ...(operationReason ? { operationReason } : {}),
  });
}

function assertFinalReleaseFailure() {
  const t = setup();
  assert.equal(register(t).status, 0);
  assert.equal(begin(t).status, 0);
  assert.equal(registerEvidence(t).status, 0);
  const token = mint(t);
  assert.equal(token.status, 0);
  const fault = lockFault(t, { unlink: 'EPERM' });
  const wrapper = join(t.dir, 'second-release-fault.mjs');
  const count = join(t.dir, 'revalidation-count');
  const replies = join(t.dir, 'revalidation-replies.jsonl');
  writeFileSync(wrapper, [
    "import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';",
    "import { spawnSync } from 'node:child_process';",
    `const countFile = ${JSON.stringify(count)};`,
    'const round = existsSync(countFile) ? Number(readFileSync(countFile, "utf8")) + 1 : 1;',
    'writeFileSync(countFile, String(round));',
    `const prefix = round === 2 ? ['--import', ${JSON.stringify(pathToFileURL(fault.preload).href)}] : [];`,
    `const r = spawnSync(process.execPath, [...prefix, ${JSON.stringify(CONTROL)}, ...process.argv.slice(2)], { input: readFileSync(0), encoding: 'utf8', env: process.env, timeout: 30000 });`,
    `appendFileSync(${JSON.stringify(replies)}, JSON.stringify({ round, status: r.status, signal: r.signal, error: r.error?.code ?? null, stdout: r.stdout, stderr: r.stderr }) + '\\n');`,
    "process.stdout.write(r.stdout ?? ''); process.stderr.write(r.stderr ?? ''); process.exitCode = r.status ?? 4;",
    '',
  ].join('\n'));
  const output = runExecutor(t, executorInput(token.json), { revalidator: wrapper, timeout: 50000 });
  assert.equal(output.error, undefined, output.error?.message);
  assert.equal(output.signal, null);
  assert.equal(Number(readFileSync(count, 'utf8')), 2, '必须到达第二轮而不是首次拒绝');
  const observed = readFileSync(replies, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(observed[0].status, 0, JSON.stringify(observed));
  assert.equal(JSON.parse(observed[0].stdout).signature.length > 0, true);
  const intentRecords = existsSync(t.env.MERGE_LOG_DIR)
    ? readdirSync(t.env.MERGE_LOG_DIR).filter((name) => name.endsWith('.json')).length : 0;
  process.stdout.write('lock-release-evidence ' + JSON.stringify({
    case: 'second-revalidate', firstExit: observed[0].status, secondExit: observed[1].status,
    secondReason: parseJson(observed[1].stdout)?.reason ?? null,
    secondHasToken: Boolean(parseJson(observed[1].stdout)?.signature),
    rounds: Number(readFileSync(count, 'utf8')), executorExit: output.status, executorState: output.json.state,
    mergeCalls: mergeCalls(t).length, intentRecords,
  }) + '\n');
  assert.equal(mergeCalls(t).length, 0, '第二轮清理失败不得调用伪平台merge');
  assert.equal(intentRecords, 0, '第二轮清理失败不得创建intent');
  assertReleaseFailure({ ...observed[1], error: observed[1].error ?? undefined, json: parseJson(observed[1].stdout) });
  assert.notEqual(output.status, 0);
  assert.deepEqual(output.json.performed, []);
  assert.equal(status(t).json.lock, true);
  assert.equal(runControl(t, ['stop', '--run-id', RUN]).json.reason, 'lock_held');
  assert.equal(fault.events().filter((event) => event === 'unlink').length, 1);
}

test('修订三:register清理EPERM返回未知,状态可能已提交而残锁不抢占', () => {
  const t = setup();
  const fault = lockFault(t, { unlink: 'EPERM' });
  const output = runControl(t, ['register', '--run-id', RUN, '--file', t.grantPath], fault);
  assertReleaseFailure(output);
  assert.equal(existsSync(statePathOf(t)), true, '不得把失败回执解释为零状态写入或回滚');
  const state = status(t);
  assert.equal(state.status, 0);
  assert.equal(state.json.phase, 'active');
  assert.equal(state.json.lock, true);
  assert.equal(register(t).json.reason, 'lock_held');
  assert.deepEqual(fault.events(), ['write', 'close', 'business-read', 'unlink']);
});

test('修订三:mint清理EPERM不返回成功回执或签名token', () => {
  const t = setup();
  assert.equal(register(t).status, 0);
  assert.equal(begin(t).status, 0);
  assert.equal(registerEvidence(t).status, 0);
  const fault = lockFault(t, { unlink: 'EPERM' });
  const output = runControl(t, ['mint', '--run-id', RUN, '--task-id', TASK], fault);
  assertReleaseFailure(output);
  assert.equal(status(t).json.lock, true);
  assert.equal(mergeCalls(t).length, 0);
});

for (const operation of ['control', 'internal']) {
  test(`修订三:业务错误${operation}叠加清理故障只保留安全operationReason`, () => {
    const t = setup();
    if (operation === 'control') assert.equal(register(t).status, 0);
    const fault = lockFault(t, { unlink: 'EPERM', operation: operation === 'internal' });
    const output = runControl(t, ['register', '--run-id', RUN, '--file', t.grantPath], fault);
    assertReleaseFailure(output, operation === 'control' ? 'run_exists' : 'internal_error');
    assert.equal(output.stdout.includes(t.home), false);
    assert.equal(status(t).json?.lock ?? existsSync(join(t.home, 'runs', `${hashOf(RUN)}.lock`)), true);
  });
  test(`修订三:正常清理不改变原业务错误${operation}`, () => {
    const t = setup();
    if (operation === 'control') assert.equal(register(t).status, 0);
    const fault = lockFault(t, { operation: operation === 'internal' });
    const output = runControl(t, ['register', '--run-id', RUN, '--file', t.grantPath], fault);
    assert.equal(output.error, undefined);
    assert.equal(output.signal, null);
    assert.equal(output.status, operation === 'control' ? 3 : 4);
    assert.deepEqual(output.json, { ok: false, state: operation === 'control' ? 'refused' : 'unknown', reason: operation === 'control' ? 'run_exists' : 'internal_error' });
    assert.equal(existsSync(join(t.home, 'runs', `${hashOf(RUN)}.lock`)), false);
  });
}

test('修订三:unlink ENOENT确实无锁时保留正常成功', () => {
  const t = setup();
  const fault = lockFault(t, { unlink: 'ENOENT' });
  const output = runControl(t, ['register', '--run-id', RUN, '--file', t.grantPath], fault);
  assert.equal(output.error, undefined);
  assert.equal(output.status, 0, output.stdout);
  assert.equal(output.json.ok, true);
  assert.equal(status(t).json.lock, false);
});

for (const faultConfig of [
  { close: true }, { close: true, unlink: 'EPERM' }, { close: true, unlink: 'ENOENT' },
  { write: true }, { write: true, unlink: 'EPERM' }, { write: true, close: true },
  { write: true, close: true, unlink: 'EPERM' },
]) test('修订三:write/close故障只close一次仍unlink且不执行业务 ' + JSON.stringify(faultConfig), () => {
  const t = setup();
  const fault = lockFault(t, faultConfig);
  const output = runControl(t, ['register', '--run-id', RUN, '--file', t.grantPath], fault);
  assert.equal(output.error, undefined);
  assert.equal(output.signal, null);
  assert.deepEqual(fault.events(), ['write', 'close', 'unlink'], '不重复close、不重试unlink、业务函数未运行');
  assert.equal(existsSync(statePathOf(t)), false, '故障时不能执行register的状态写入');
  assert.equal(callsOf(t).length, 0);
  if (faultConfig.close || faultConfig.unlink === 'EPERM') assertReleaseFailure(output, faultConfig.write ? 'internal_error' : undefined);
  else {
    assert.equal(output.status, 4);
    assert.deepEqual(output.json, { ok: false, state: 'unknown', reason: 'internal_error' });
  }
  assert.equal(existsSync(join(t.home, 'runs', `${hashOf(RUN)}.lock`)), faultConfig.unlink === 'EPERM');
});
