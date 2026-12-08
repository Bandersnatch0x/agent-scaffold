// 本仓自加(不在装配模板内):合并执行器的有界不变量验证。
//
// 模型:状态 = 平台读数快照;事件 = 一次 execute 调用;界 = 同一 pin 至多两次调用。
// 实现映射:execute 的生产判定逻辑原样运行,注入面为平台读数(readPlatform)、桩宿主 CLI、
// 授权重验证(readAuthorization)、验签公钥、记录密钥与日志目录;不复制、不改写被验证的判定逻辑。
// 读数集合覆盖 OPEN/异 head/异 base/MERGED/CLOSED/UNKNOWN/
// 保护条件不可知/保护条件不满足/读数失败九类,两两组合穷举。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdtempSync as mkdtempRaw, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuthorization } from '../automation-policy.mjs';
import { execute, executionId } from '../merge-executor.mjs';

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const AUTH_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'pem' });
const RECORD_SECRET = randomBytes(16).toString('hex'); // 测试夹具每轮生成,非生产凭据
const PIN = { repo: 'example/repo', pr: 7, headSha: HEAD, baseSha: BASE };

function authInput(pin) {
  return {
    request: { runId: 'run-1', repo: pin.repo, taskId: 'task-1', action: 'merge', pr: pin.pr, headSha: pin.headSha, baseSha: pin.baseSha, attemptId: 'attempt-1', fence: 1 },
    grant: { runId: 'run-1', repo: pin.repo, taskIds: ['task-1'], actions: ['merge'], targets: [{ taskId: 'task-1', pr: pin.pr, acceptance: { ref: 'spec:13', revision: `sha256:${'c'.repeat(64)}`, requirements: ['AC-1'] } }], holds: [], expiresAt: '2099-01-01T00:00:00.000Z' },
    run: { runId: 'run-1', revoked: false, paused: false, budgetExceeded: false, leaseCurrent: true, leaseExpiresAt: '2099-01-01T00:00:00.000Z', stopReached: false, attemptId: 'attempt-1', fence: 1 },
    snapshot: {
      ...pin, state: 'OPEN', authorId: 'actor:1', checkedAt: new Date().toISOString(),
      isDraft: false, mergeable: 'MERGEABLE', mergeState: 'CLEAN',
      protection: { known: true, satisfied: true, enforcesCurrentBase: true },
      checks: { known: true, required: ['gate'], results: [{ name: 'gate', state: 'SUCCESS', headSha: pin.headSha }] },
      reviews: { known: true, unresolved: 0, decision: 'APPROVED' },
    },
    evidence: { attemptId: 'attempt-1', fence: 1, runId: 'run-1', taskId: 'task-1', repo: pin.repo, pr: pin.pr, headSha: pin.headSha, baseSha: pin.baseSha, verifierId: 'actor:2', verdict: 'pass', unresolved: 0, refs: ['receipt:7'], expiresAt: '2099-01-01T00:00:00.000Z',
    acceptance: { ref: 'spec:13', revision: `sha256:${'c'.repeat(64)}`, results: [{ requirementId: 'AC-1', status: 'passed', refs: ['receipt:7'] }] },
    },
  };
}

const eligibleFor = (pin) => ({
  state: 'eligible', reason: 'preflight_passed', evaluationOnly: true, performed: [],
  pin, next: ['refresh_platform', 'conditional_write'],
  authorization: createAuthorization(authInput(pin), privateKey),
});

const FIXTURES = new Set();
const mkdtempSync = (prefix) => {
  const dir = mkdtempRaw(prefix);
  FIXTURES.add(dir);
  return dir;
};
process.once('exit', () => {
  for (const dir of FIXTURES) rmSync(dir, { recursive: true, force: true });
});

/** 临时工作区:日志目录 + 桩宿主 CLI(把 argv 记到 JSONL,固定退出码)。 */
function workspace() {
  const dir = mkdtempSync(join(tmpdir(), 'merge-invariants-'));
  const logDir = join(dir, 'runs');
  mkdirSync(logDir, { recursive: true });
  const argvFile = join(dir, 'argv.jsonl');
  writeFileSync(argvFile, '');
  const stub = join(dir, 'stub.mjs');
  writeFileSync(stub, [
    `import { appendFileSync } from 'node:fs';`,
    `appendFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)) + '\\n');`,
    `process.exit(0);`,
    '',
  ].join('\n'));
  return { dir, logDir, argvFile, stub };
}

const calls = (argvFile) => readFileSync(argvFile, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
const mergeCalls = (argvFile) => calls(argvFile).filter((args) => args[0] === 'pr' && args[1] === 'merge');

const snap = (over = {}) => ({
  state: 'OPEN', headSha: HEAD, baseSha: BASE,
  protection: { known: true, satisfied: true, enforcesCurrentBase: true }, ...over,
});

/** 顺序读数桩:按次返回给定 snapshot;用尽后重复末项。 */
function reader(...snapshots) {
  let i = 0;
  return () => snapshots[Math.min(i++, snapshots.length - 1)];
}

const opts = (w, eligible, readPlatform) => ({
  logDir: w.logDir,
  cli: w.stub,
  authPublicKey: AUTH_PUBLIC_KEY,
  recordSecret: RECORD_SECRET,
  readAuthorization: () => createAuthorization(authInput(eligible.pin), privateKey),
  readPlatform,
});

const READINGS = [
  ['OPEN 匹配', snap()],
  ['head 变化', snap({ headSha: 'c'.repeat(40) })],
  ['base 变化', snap({ baseSha: 'd'.repeat(40) })],
  ['已合并', snap({ state: 'MERGED' })],
  ['已关闭', snap({ state: 'CLOSED' })],
  ['状态未知', snap({ state: 'UNKNOWN' })],
  ['保护不可知', snap({ protection: { known: false, satisfied: false, enforcesCurrentBase: false } })],
  ['保护不满足', snap({ protection: { known: true, satisfied: false, enforcesCurrentBase: true } })],
  ['读数失败', null],
];

test('不变量一:任意两次读数组合下,同一 pin 至多一次合并动作', () => {
  // 夹具只建一次:81 个组合共用桩 CLI 与 argv 记录文件(每组前清空),各自独立 logDir。
  // 逐组合重建桩会把文件操作放大 81 倍(实测 16s),不变量本身不需要。
  const base = workspace();
  let index = 0;
  let wroteAtLeastOnce = false;
  for (const [nameA, a] of READINGS) {
    for (const [nameB, b] of READINGS) {
      const logDir = join(base.dir, 'runs', String(index++));
      mkdirSync(logDir, { recursive: true });
      writeFileSync(base.argvFile, '');
      const w = { ...base, logDir };
      const eligible = eligibleFor(PIN);
      const o = opts(w, eligible, reader(a, b));
      execute(eligible, o);
      execute(eligible, o);
      // 正向对照:任一次读到 OPEN 匹配就必须恰好写一次;两次都不是则必须零次。
      // 只断言 <=1 会被「所有组合都不写」空转通过。
      const expected = nameA === 'OPEN 匹配' || nameB === 'OPEN 匹配' ? 1 : 0;
      if (expected === 1) wroteAtLeastOnce = true;
      assert.equal(
        mergeCalls(w.argvFile).length,
        expected,
        `读数序列「${nameA} -> ${nameB}」合并动作数`,
      );
    }
  }
  assert.equal(wroteAtLeastOnce, true, '至少一个组合应产生写入,否则 81 组断言空转');
});

test('不变量二:写入并确认合并后,重放不触平台也不产生动作', () => {
  const w = workspace();
  const eligible = eligibleFor(PIN);
  const first = execute(eligible, opts(w, eligible, reader(snap(), snap({ state: 'MERGED' }))));
  assert.equal(first.state, 'merged');
  const second = execute(eligible, opts(w, eligible, () => { throw new Error('终态重放不应再读平台'); }));
  assert.equal(second.replayed, true);
  assert.equal(mergeCalls(w.argvFile).length, 1);
});

test('不变量二之补充:写入前已合并 ⇒ merged_by_other,重放仍不产生合并动作', () => {
  const w = workspace();
  const eligible = eligibleFor(PIN);
  const first = execute(eligible, opts(w, eligible, reader(snap({ state: 'MERGED' }))));
  assert.equal(first.state, 'merged_by_other');
  assert.equal(first.reason, 'already_merged_before_write');
  const second = execute(eligible, opts(w, eligible, reader(snap({ state: 'MERGED' }))));
  assert.equal(second.state, 'merged_by_other');
  assert.equal(mergeCalls(w.argvFile).length, 0, '写入前的 merged_by_other 不产生动作');
});

test('不变量三:新 pin 不复用旧 pin 的终态记录', () => {
  const PIN2 = { ...PIN, pr: 8 };
  const w = workspace();
  const firstEligible = eligibleFor(PIN);
  const secondEligible = eligibleFor(PIN2);
  const first = execute(firstEligible, opts(w, firstEligible, reader(snap(), snap({ state: 'MERGED' }))));
  assert.equal(first.state, 'merged');
  const second = execute(secondEligible, opts(w, secondEligible, reader(snap(), snap({ state: 'MERGED' }))));
  assert.equal(second.state, 'merged');
  assert.equal(second.replayed, undefined, '新 pin 不得被当作旧 pin 的重放');
  assert.equal(mergeCalls(w.argvFile).length, 2, '两个 pin 各允许一次合并动作');
  assert.notEqual(executionId(PIN), executionId(PIN2));
  const records = readdirSync(w.logDir).filter((name) => name.endsWith('.json')).sort();
  assert.equal(records.length, 2, '两个 pin 各自一份终态记录');
});

test('不变量四:写入前的拒绝不落终态,同一 pin 仍可在后续调用中完成一次合并', () => {
  const w = workspace();
  const eligible = eligibleFor(PIN);
  const first = execute(eligible, opts(w, eligible, reader(snap({ headSha: 'c'.repeat(40) }), snap(), snap({ state: 'MERGED' }))));
  assert.equal(first.reason, 'pin_changed');
  assert.equal(first.performed.includes('merge'), false);
  const second = execute(eligible, opts(w, eligible, reader(snap(), snap({ state: 'MERGED' }))));
  assert.equal(second.state, 'merged');
  assert.equal(mergeCalls(w.argvFile).length, 1, '第一次未写,第二次允许写入;写入后即落终态');
});
