// scaffold-stamp: agent-scaffold/templates/runtime/checks/merge-executor.test.mjs@{{template-commit}}
// 运行辅助资产(与装配模板成对):条件合并执行器自测。
//
// 平台读数按 #45 纪律用**注入桩**模拟(executor 的真实读数走独立进程调观察器,Windows 下无法把
// 脚本当 CLI 直接 spawn,故读数以注入覆盖);写入走**真实 spawn 的桩宿主 CLI**——它记录 argv、
// 模拟退出码,用来断言「条件值等于 pin.headSha」与「第二次不产生第二次合并动作」。
// 真实平台条件合并不在本离线自测范围,此处只验受控桩链机制,不能据此外推平台保护已验。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync as mkdtempRaw, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { authorizationMac, createAuthorization } from '../automation-policy.mjs';
import { execute, executionId, mergeWrite } from '../merge-executor.mjs';

const ENTRY = fileURLToPath(new URL('../merge-executor.mjs', import.meta.url));

// 夹具建在系统 Temp 下,进程退出统一清理——否则每跑一次自测就留一批目录(与调度壳自测同规)。
const FIXTURES = new Set();
const mkdtempSync = (prefix) => {
  const dir = mkdtempRaw(prefix);
  FIXTURES.add(dir);
  return dir;
};
process.once('exit', () => {
  for (const dir of FIXTURES) rmSync(dir, { recursive: true, force: true });
});

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const AUTH_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'pem' });
const RECORD_SECRET = 'record-ysjuib-nzje-cf-oqdbu-97-jwydn';
const ATTEMPT = 'attempt-1';
const FENCE = 1;
const PIN = { repo: 'example/repo', pr: 7, headSha: HEAD, baseSha: BASE };
const IDENTITY = { runId: 'run-1', taskId: 'task-1', ...PIN, attemptId: ATTEMPT, fence: FENCE };
const authInput = () => ({
  request: { runId: 'run-1', repo: PIN.repo, taskId: 'task-1', action: 'merge', pr: PIN.pr, headSha: HEAD, baseSha: BASE, attemptId: ATTEMPT, fence: FENCE },
  grant: { runId: 'run-1', repo: PIN.repo, taskIds: ['task-1'], actions: ['merge'], targets: [{ taskId: 'task-1', pr: PIN.pr, acceptance: { ref: 'spec:13', revision: `sha256:${'c'.repeat(64)}`, requirements: ['AC-1', 'AC-2'] } }], holds: [], expiresAt: '2099-01-01T00:00:00.000Z' },
  run: { runId: 'run-1', revoked: false, paused: false, budgetExceeded: false, leaseCurrent: true, leaseExpiresAt: '2099-01-01T00:00:00.000Z', stopReached: false, attemptId: ATTEMPT, fence: FENCE },
  snapshot: {
    ...PIN, state: 'OPEN', authorId: 'actor:1', checkedAt: new Date().toISOString(),
    isDraft: false, mergeable: 'MERGEABLE', mergeState: 'CLEAN',
    protection: { known: true, satisfied: true, enforcesCurrentBase: true },
    checks: { known: true, required: ['gate'], results: [{ name: 'gate', state: 'SUCCESS', headSha: HEAD }] },
    reviews: { known: true, unresolved: 0, decision: 'APPROVED' },
  },
  evidence: { attemptId: ATTEMPT, fence: FENCE, runId: 'run-1', taskId: 'task-1', repo: PIN.repo, pr: PIN.pr, headSha: HEAD, baseSha: BASE,
    verifierId: 'actor:2', verdict: 'pass', unresolved: 0, refs: ['receipt:7'], expiresAt: '2099-01-01T00:00:00.000Z',
    acceptance: { ref: 'spec:13', revision: `sha256:${'c'.repeat(64)}`, results: [
      { requirementId: 'AC-1', status: 'passed', refs: ['receipt:7'] },
      { requirementId: 'AC-2', status: 'passed', refs: ['receipt:7'] },
    ] },
  },
});
const eligible = () => ({
  state: 'eligible', reason: 'preflight_passed', evaluationOnly: true, performed: [],
  pin: PIN, next: ['refresh_platform', 'conditional_write'],
  authorization: createAuthorization(authInput(), privateKey),
});

/** 临时工作区:日志目录 + 桩宿主 CLI(记录 argv 到 JSONL,按配置返回退出码/输出)。 */
function workspace({ exit = 0, stdout = '' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'merge-executor-'));
  const logDir = join(dir, 'runs');
  mkdirSync(logDir, { recursive: true });
  const argvFile = join(dir, 'argv.jsonl');
  writeFileSync(argvFile, '');
  const stub = join(dir, 'stub.mjs');
  writeFileSync(stub, [
    `import { appendFileSync } from 'node:fs';`,
    `appendFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)) + '\\n');`,
    stdout ? `process.stdout.write(${JSON.stringify(stdout)});` : '',
    `process.exit(${exit});`,
    '',
  ].join('\n'));
  const authRevalidator = join(dir, 'auth-revalidator.mjs');
  writeFileSync(authRevalidator, `process.stdout.write(${JSON.stringify(JSON.stringify(eligible().authorization))});\n`);
  return { dir, logDir, argvFile, stub, authRevalidator };
}

const calls = (argvFile) => readFileSync(argvFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const mergeCalls = (argvFile) => calls(argvFile).filter((a) => a[0] === 'pr' && a[1] === 'merge');
const logOf = (logDir, pin = PIN) => readFileSync(join(logDir, `${executionId(pin)}.log`), 'utf8');

const snap = (over = {}) => ({
  state: 'OPEN', headSha: HEAD, baseSha: BASE,
  protection: { known: true, satisfied: true, enforcesCurrentBase: true }, ...over,
});
/** 顺序读数桩:按次返回给定 snapshot(可为 null 表示读数不可用);用尽后重复末项。 */
function reader(...snapshots) {
  let i = 0;
  return () => snapshots[Math.min(i++, snapshots.length - 1)];
}
const opts = (w, extra = {}) => ({ logDir: w.logDir, cli: w.stub, authPublicKey: AUTH_PUBLIC_KEY, recordSecret: RECORD_SECRET, readAuthorization: () => eligible().authorization, ...extra });

test('执行器:执行标识由 pin 四要素确定且稳定', () => {
  assert.equal(executionId(PIN), executionId({ ...PIN }));
  assert.notEqual(executionId(PIN), executionId({ ...PIN, pr: 8 }));
  assert.match(executionId(PIN), /^[a-f0-9]{16}$/);
});

test('执行器:输入非 eligible 或 pin 不合形即判 invalid,不触平台也不写', () => {
  const w = workspace();
  assert.equal(execute({}, opts(w)).state, 'invalid');
  assert.equal(execute({ state: 'blocked', pin: PIN }, opts(w)).reason, 'not_eligible');
  assert.equal(execute({ state: 'eligible', pin: { ...PIN, headSha: 'short' } }, opts(w)).reason, 'pin_invalid');
  assert.equal(execute({ ...eligible(), method: 'teleport' }, opts(w)).reason, 'method_invalid');
  assert.equal(calls(w.argvFile).length, 0);
});

test('执行器:缺少或篡改授权回执即拒绝,不触平台也不写', () => {
  const w = workspace();
  assert.equal(execute({ ...eligible(), authorization: undefined }, opts(w)).reason, 'authorization_invalid');
  const tampered = { ...eligible(), authorization: { ...eligible().authorization, payload: { ...eligible().authorization.payload, request: { ...eligible().authorization.payload.request, pr: 8 } } } };
  assert.equal(execute(tampered, opts(w)).reason, 'authorization_invalid');
  assert.equal(execute({ ...eligible(), method: 'rebase' }, opts(w)).reason, 'authorization_mismatch');
  assert.equal(calls(w.argvFile).length, 0);
});

test('执行器:控制面无法重新确认授权时不写入', () => {
  const w = workspace();
  const r = execute(eligible(), opts(w, { readAuthorization: () => null }));
  assert.equal(r.reason, 'authorization_revalidation_unavailable');
  assert.equal(mergeCalls(w.argvFile).length, 0);
});

for (const field of ['grant', 'evidence']) {
  for (const [name, value, state, reason] of [
    ['过期', '2000-01-01T00:00:00.000Z', 'refused', 'authorization_expired'],
    ['缺失', undefined, 'invalid', 'authorization_time_invalid'],
    ['空值', null, 'invalid', 'authorization_time_invalid'],
    ['数字', 4070908800000, 'invalid', 'authorization_time_invalid'],
    ['非法文本', 'invalid-date', 'invalid', 'authorization_time_invalid'],
    ['不存在的日历日期', '2099-02-30T00:00:00.000Z', 'invalid', 'authorization_time_invalid'],
    ['缺少毫秒', '2099-01-01T00:00:00Z', 'invalid', 'authorization_time_invalid'],
    ['非 UTC 格式', '2099-01-01T08:00:00.000+08:00', 'invalid', 'authorization_time_invalid'],
  ]) {
    test(`执行器:重验证后的 ${field} 到期时间${name}时不读平台也不写入`, () => {
      const w = workspace();
      const current = authInput();
      if (value === undefined) delete current[field].expiresAt;
      else current[field].expiresAt = value;
      const authorization = createAuthorization(current, privateKey);
      let platformReads = 0;
      const output = execute(eligible(), opts(w, {
        readAuthorization: () => authorization,
        readPlatform: () => { platformReads += 1; return snap(); },
      }));
      assert.deepEqual(output, { state, reason, action: 'merge', performed: [], identity: IDENTITY });
      assert.equal(platformReads, 0);
      assert.equal(mergeCalls(w.argvFile).length, 0);
    });
  }
}

test('执行器:pin 失配(head 或 base 变化)即拒绝,不发起写入', () => {
  const a = workspace();
  const r = execute(eligible(), opts(a, { readPlatform: reader(snap({ headSha: 'c'.repeat(40) })) }));
  assert.equal(r.state, 'refused');
  assert.equal(r.reason, 'pin_changed');
  const b = workspace();
  const r2 = execute(eligible(), opts(b, { readPlatform: reader(snap({ baseSha: 'd'.repeat(40) })) }));
  assert.equal(r2.reason, 'pin_changed');
  assert.equal(mergeCalls(a.argvFile).length + mergeCalls(b.argvFile).length, 0);
});

const rejectedRevalidations = [
  ['缺契约', (x) => { delete x.grant.targets[0].acceptance; }, 'invalid', 'acceptance_shape'],
  ['缺报告', (x) => { delete x.evidence.acceptance; }, 'invalid', 'acceptance_shape'],
  ['漏要求', (x) => { x.evidence.acceptance.results.pop(); }, 'refused', 'acceptance_incomplete'],
  ['未知结果', (x) => { x.evidence.acceptance.results[0].status = 'unknown'; }, 'refused', 'acceptance_not_passed'],
  ['撤动作', (x) => { x.grant.actions = ['watch']; }, 'refused', 'action_not_granted'],
  ['人工硬门', (x) => { x.grant.holds = ['merge']; }, 'refused', 'run_stopped'],
  ['运行状态缺失', (x) => { delete x.run.paused; }, 'unknown', 'run_state_unknown'],
  ['作者自验', (x) => { x.evidence.verifierId = x.snapshot.authorId; }, 'refused', 'independent_verifier_required'],
  ['总体失败', (x) => { x.evidence.verdict = 'fail'; }, 'refused', 'verification_not_passed'],
  ['串借任务', (x) => { x.evidence.taskId = 'task-2'; }, 'refused', 'evidence_target_mismatch'],
  ['陈旧快照', (x) => { x.snapshot.checkedAt = new Date(Date.now() - 61_000).toISOString(); }, 'unknown', 'snapshot_stale'],
  ['未来快照', (x) => { x.snapshot.checkedAt = '2099-01-01T00:00:00.000Z'; }, 'unknown', 'snapshot_stale'],
];
for (const [name, change, state, reason] of rejectedRevalidations) {
  test(`执行器:重验证${name}时零平台读取和写入`, () => {
    const w = workspace();
    const current = authInput(); change(current);
    let reads = 0;
    const output = execute(eligible(), opts(w, {
      readAuthorization: () => createAuthorization(current, privateKey),
      readPlatform: () => { reads += 1; return snap(); },
    }));
    assert.deepEqual(output, { state, reason, action: 'merge', performed: [], identity: IDENTITY });
    assert.equal(reads, 0);
    assert.equal(calls(w.argvFile).length, 0);
  });
  test(`执行器:真实CLI重验证${name}时零平台调用`, () => {
    const w = workspace();
    const current = authInput(); change(current);
    const token = createAuthorization(current, privateKey);
    writeFileSync(w.authRevalidator, `process.stdout.write(${JSON.stringify(JSON.stringify(token))});\n`);
    const run = spawnSync(process.execPath, [ENTRY], {
      input: JSON.stringify(eligible()), encoding: 'utf8', timeout: 10_000,
      env: { ...process.env, AGENT_SCAFFOLD_AUTH_PUBLIC_KEY: AUTH_PUBLIC_KEY,
        AGENT_SCAFFOLD_RECORD_SECRET: RECORD_SECRET, AGENT_SCAFFOLD_AUTH_REVALIDATOR: w.authRevalidator,
        PLATFORM_CLI: w.stub, MERGE_LOG_DIR: w.logDir },
    });
    assert.equal(run.error, undefined);
    assert.equal(run.status, { invalid: 2, refused: 3, unknown: 4 }[state]);
    assert.deepEqual(JSON.parse(run.stdout), { state, reason, action: 'merge', performed: [], identity: IDENTITY });
    assert.equal(calls(w.argvFile).length, 0);
  });
}

test('执行器:保护条件不满足或不可知即拒绝', () => {
  const a = workspace();
  assert.equal(execute(eligible(), opts(a, { readPlatform: reader(snap({ protection: { known: true, satisfied: true, enforcesCurrentBase: false } })) })).reason, 'protection_not_satisfied');
  const b = workspace();
  assert.equal(execute(eligible(), opts(b, { readPlatform: reader(snap({ protection: { known: true, satisfied: false, enforcesCurrentBase: true } })) })).reason, 'protection_not_satisfied');
  const c = workspace();
  assert.equal(execute(eligible(), opts(c, { readPlatform: reader(snap({ protection: { known: false, satisfied: false, enforcesCurrentBase: false } })) })).reason, 'protection_unknown');
  for (const w of [a, b, c]) assert.equal(mergeCalls(w.argvFile).length, 0);
});

test('执行器:平台状态非 OPEN 即拒绝;读数结构未知归 unknown', () => {
  const a = workspace();
  assert.equal(execute(eligible(), opts(a, { readPlatform: reader(snap({ state: 'CLOSED' })) })).reason, 'platform_state_not_open');
  const b = workspace();
  const r = execute(eligible(), opts(b, { readPlatform: reader(snap({ state: 'UNKNOWN' })) }));
  assert.equal(r.state, 'unknown');
  assert.equal(r.reason, 'refresh_failed');
  assert.equal(mergeCalls(a.argvFile).length + mergeCalls(b.argvFile).length, 0);
});

test('执行器:重读平台不可用(读数失败)⇒ unknown,不发起写入', () => {
  const w = workspace();
  const r = execute(eligible(), opts(w, { readPlatform: () => null }));
  assert.equal(r.state, 'unknown');
  assert.equal(r.reason, 'refresh_failed');
  assert.equal(mergeCalls(w.argvFile).length, 0);
});

test('执行器:写入前平台已合并 ⇒ merged_by_other,不发起写入', () => {
  const w = workspace();
  const r = execute(eligible(), opts(w, { readPlatform: reader(snap({ state: 'MERGED' })) }));
  assert.equal(r.state, 'merged_by_other');
  assert.equal(r.reason, 'already_merged_before_write');
  assert.equal(mergeCalls(w.argvFile).length, 0);
});

test('执行器:条件写入以 --match-head-commit 锁 head,回读 MERGED ⇒ merged', () => {
  const w = workspace({ exit: 0 });
  const r = execute(eligible(), opts(w, { readPlatform: reader(snap(), snap({ state: 'MERGED' })) }));
  assert.equal(r.state, 'merged');
  assert.deepEqual(r.performed, ['merge']);
  const merges = mergeCalls(w.argvFile);
  assert.equal(merges.length, 1);
  const argv = merges[0];
  const i = argv.indexOf('--match-head-commit');
  assert.ok(i >= 0, 'argv 必须含 --match-head-commit');
  assert.equal(argv[i + 1], HEAD, '条件值必须等于 pin.headSha');
  assert.ok(argv.includes('--squash'), '默认合并方式为 squash');
  assert.equal(argv[2], '7');
  assert.equal(argv[argv.indexOf('--repo') + 1], 'example/repo');
});

test('执行器:重复调用幂等——第二次不产生第二次合并动作', () => {
  const w = workspace({ exit: 0 });
  const o = opts(w, { readPlatform: reader(snap(), snap({ state: 'MERGED' })) });
  const first = execute(eligible(), o);
  const second = execute(eligible(), o);
  assert.equal(first.state, 'merged');
  assert.equal(second.state, 'merged');
  assert.equal(second.replayed, true);
  assert.equal(mergeCalls(w.argvFile).length, 1, '第二次不得再发起合并动作');
});

for (const prior of ['none', 'intent', 'merged']) {
  test(`执行器:控制面从 OPEN 变为 MERGED 后仍能对账或重放 ${prior}`, () => {
    const w = workspace();
    if (prior !== 'none') {
      const first = execute(eligible(), opts(w, { readPlatform: reader(snap(), snap({ state: 'MERGED' })) }));
      assert.equal(first.state, 'merged');
      if (prior === 'intent') {
        const recordPath = join(w.logDir, `${executionId(PIN)}.json`);
        const { mac: _mac, ...body } = JSON.parse(readFileSync(recordPath, 'utf8'));
        const intent = { ...body, state: 'intent', reason: 'write_started', performed: [] };
        writeFileSync(recordPath, JSON.stringify({ ...intent, mac: authorizationMac(intent, RECORD_SECRET) }) + '\n');
      }
    }
    const current = authInput();
    current.snapshot.state = 'MERGED';
    let reads = 0;
    const output = execute(eligible(), opts(w, {
      readAuthorization: () => createAuthorization(current, privateKey),
      readPlatform: () => { reads += 1; return snap({ state: 'MERGED' }); },
    }));
    assert.equal(output.state, prior === 'merged' ? 'merged' : 'merged_by_other');
    assert.equal(output.reason, prior === 'none' ? 'already_merged_before_write' : prior === 'intent' ? 'recovered_after_intent' : 'merged');
    assert.equal(output.replayed, prior === 'merged' ? true : undefined);
    assert.equal(reads, prior === 'merged' ? 0 : 1);
    assert.equal(mergeCalls(w.argvFile).length, prior === 'none' ? 0 : 1);
    if (prior === 'intent') {
      const recovered = JSON.parse(readFileSync(join(w.logDir, `${executionId(PIN)}.json`), 'utf8'));
      assert.equal(recovered.state, 'merged_by_other');
      assert.equal(recovered.reason, 'recovered_after_intent');
    }
  });
}

test('执行器:控制面已合并但平台仍 OPEN 时保持未知且不得写入', () => {
  const w = workspace();
  const current = authInput();
  current.snapshot.state = 'MERGED';
  const output = execute(eligible(), opts(w, {
    readAuthorization: () => createAuthorization(current, privateKey),
    readPlatform: reader(snap()),
  }));
  assert.deepEqual(output, { state: 'unknown', reason: 'authorization_snapshot_conflict', action: 'merge', performed: [], identity: IDENTITY });
  assert.equal(mergeCalls(w.argvFile).length, 0);
});

test('执行器:写入被拒且回读未合并 ⇒ refused(write_rejected),副作用为空', () => {
  const w = workspace({ exit: 1, stdout: 'merge rejected' });
  const r = execute(eligible(), opts(w, { readPlatform: reader(snap(), snap()) }));
  assert.equal(r.state, 'refused');
  assert.equal(r.reason, 'write_rejected');
  assert.deepEqual(r.performed, []);
  assert.equal(mergeCalls(w.argvFile).length, 1);
});

test('执行器:写入报失败但回读已合并 ⇒ merged_by_other(非失败 ≠ 已合并,反之亦然)', () => {
  const w = workspace({ exit: 1 });
  const r = execute(eligible(), opts(w, { readPlatform: reader(snap(), snap({ state: 'MERGED' })) }));
  assert.equal(r.state, 'merged_by_other');
  assert.equal(r.reason, 'merged_concurrently');
  assert.notEqual(r.state, 'refused');
});

test('执行器:命令成功但回读未合并 ⇒ unknown,绝不当作已合并', () => {
  const w = workspace({ exit: 0 });
  const r = execute(eligible(), opts(w, { readPlatform: reader(snap(), snap()) }));
  assert.equal(r.state, 'unknown');
  assert.equal(r.reason, 'write_success_but_not_merged');
  assert.notEqual(r.state, 'merged', '命令退码 0 不是判定依据');
});

test('执行器:写入后回读不可用 ⇒ unknown,并落终态以免二次动作', () => {
  const w = workspace({ exit: 0 });
  const r = execute(eligible(), opts(w, { readPlatform: reader(snap(), null) }));
  assert.equal(r.state, 'unknown');
  assert.equal(r.reason, 'readback_failed');
  const again = execute(eligible(), opts(w, { readPlatform: reader(snap()) }));
  assert.equal(again.state, 'unknown');
  assert.equal(again.reason, 'recovery_required');
  assert.equal(again.replayed, undefined);
  assert.equal(mergeCalls(w.argvFile).length, 1);
});

test('执行器:叫停文件存在即拒绝,且先于读平台与写入', () => {
  const w = workspace();
  writeFileSync(join(w.logDir, 'STOP'), '');
  let read = false;
  const r = execute(eligible(), opts(w, { readPlatform: () => { read = true; return snap(); } }));
  assert.equal(r.state, 'refused');
  assert.equal(r.reason, 'stopped');
  assert.equal(read, false, '叫停应在读平台之前生效');
  assert.equal(mergeCalls(w.argvFile).length, 0);
});

test('执行器:读平台后出现 STOP 时,写入前再次检查并拒绝', () => {
  const w = workspace({ exit: 0 });
  let reads = 0;
  const r = execute(eligible(), opts(w, {
    readPlatform: () => {
      reads += 1;
      if (reads === 1) writeFileSync(join(w.logDir, 'STOP'), '');
      return snap();
    },
  }));
  assert.equal(r.reason, 'stopped');
  assert.equal(mergeCalls(w.argvFile).length, 0);
});

test('执行器:崩溃后留下 intent 时只恢复远端事实,不重复写入', () => {
  const w = workspace({ exit: 0 });
  const first = execute(eligible(), opts(w, { readPlatform: reader(snap(), null) }));
  assert.equal(first.reason, 'readback_failed');
  const recordPath = join(w.logDir, `${executionId(PIN)}.json`);
  const record = JSON.parse(readFileSync(recordPath, 'utf8'));
  const { mac: _mac, ...body } = record;
  const intent = { ...body, state: 'intent', reason: 'write_started', performed: [] };
  writeFileSync(recordPath, JSON.stringify({ ...intent, mac: authorizationMac(intent, RECORD_SECRET) }) + '\n');
  const recovered = execute(eligible(), opts(w, { readPlatform: reader(snap()) }));
  assert.equal(recovered.reason, 'recovery_required');
  assert.equal(mergeCalls(w.argvFile).length, 1);
});

test('执行器:运行日志人可读懂(目标、pin、重读、写入、回读、结论)', () => {
  const w = workspace({ exit: 0 });
  execute(eligible(), opts(w, { readPlatform: reader(snap(), snap({ state: 'MERGED' })) }));
  const log = logOf(w.logDir);
  assert.match(log, /# 自动合并运行日志/);
  assert.match(log, /目标: example\/repo#7/);
  assert.match(log, new RegExp(`pin\\.headSha: ${HEAD}`));
  assert.match(log, /重读平台: state=OPEN/);
  assert.match(log, /条件写入: .*--match-head-commit/);
  assert.match(log, /回读: state=MERGED/);
  assert.match(log, /结论: merged\(merged\)/);
});

test('执行器:叫停日志记录拒绝原因(人可读懂)', () => {
  const w = workspace();
  writeFileSync(join(w.logDir, 'STOP'), '');
  execute(eligible(), opts(w, { readPlatform: () => snap() }));
  assert.match(logOf(w.logDir), /叫停信号存在\(STOP\):拒绝动作/);
});

test('执行器:mergeWrite 经真实 spawn 发起,argv 条件值等于 pin.headSha', () => {
  const w = workspace({ exit: 0 });
  const r = mergeWrite(PIN, 'merge', w.stub);
  assert.equal(r.ok, true);
  const argv = calls(w.argvFile)[0];
  assert.equal(argv[argv.indexOf('--match-head-commit') + 1], HEAD);
  assert.ok(argv.includes('--merge'));
});

test('执行器:真实入口在读数不可用时产出单行 unknown 且退 4', () => {
  const w = workspace();
  const r = spawnSync(process.execPath, [ENTRY], {
    input: JSON.stringify(eligible()), encoding: 'utf8', timeout: 20000,
    env: { ...process.env, AGENT_SCAFFOLD_AUTH_PUBLIC_KEY: AUTH_PUBLIC_KEY, AGENT_SCAFFOLD_RECORD_SECRET: RECORD_SECRET, AGENT_SCAFFOLD_AUTH_REVALIDATOR: w.authRevalidator, PLATFORM_CLI: 'definitely-no-such-cli-xyz', MERGE_LOG_DIR: w.logDir },
  });
  assert.equal(r.error, undefined);
  assert.equal(r.status, 4);
  const lines = r.stdout.trim().split('\n');
  assert.equal(lines.length, 1);
  const out = JSON.parse(lines[0]);
  assert.equal(out.state, 'unknown');
  assert.equal(out.reason, 'refresh_failed');
});

test('执行器:真实入口对非法输入退 2,不产出合并结果', () => {
  const w = workspace();
  const r = spawnSync(process.execPath, [ENTRY], {
    input: '{"state":"blocked"}', encoding: 'utf8', timeout: 20000,
    env: { ...process.env, AGENT_SCAFFOLD_AUTH_PUBLIC_KEY: AUTH_PUBLIC_KEY, AGENT_SCAFFOLD_RECORD_SECRET: RECORD_SECRET, AGENT_SCAFFOLD_AUTH_REVALIDATOR: w.authRevalidator, MERGE_LOG_DIR: w.logDir },
  });
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout).state, 'invalid');
});

test('执行器:--help 打印用法且退 0', () => {
  const r = spawnSync(process.execPath, [ENTRY, '--help'], { encoding: 'utf8', input: '' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /结果四态/);
  assert.match(r.stdout, /STOP/);
});

test('执行器:平台读取后、写入意图前再次重验证,拒绝时零意图零写入', () => {
  const w = workspace({ exit: 0 });
  const events = [];
  const r = execute(eligible(), opts(w, {
    readPlatform: () => { events.push('platform'); return snap(); },
    reauthorize: (expected) => {
      events.push(['revalidate', expected.attemptId, expected.fence]);
      if (events.length === 1) return { token: eligible().authorization };
      return { state: 'refused', reason: 'phase_paused' };
    },
  }));
  assert.deepEqual(r, { state: 'refused', reason: 'phase_paused', action: 'merge', performed: [], identity: IDENTITY });
  assert.deepEqual(events, [['revalidate', ATTEMPT, FENCE], 'platform', ['revalidate', ATTEMPT, FENCE]], '二次重验证必须发生在平台读取之后');
  assert.equal(mergeCalls(w.argvFile).length, 0);
  assert.equal(existsSync(join(w.logDir, `${executionId(PIN)}.json`)), false, '拒绝时不得创建意图记录');
});

test('执行器:第二重验证返回不同 attempt/fence 或目标即拒绝,零写入', () => {
  const attempt = workspace({ exit: 0 });
  const otherAttempt = authInput();
  otherAttempt.run.attemptId = 'attempt-other';
  const attemptToken = createAuthorization(otherAttempt, privateKey);
  let attemptCalls = 0;
  const attemptRun = execute(eligible(), opts(attempt, {
    readPlatform: reader(snap()),
    reauthorize: () => ({ token: ++attemptCalls === 1 ? eligible().authorization : attemptToken }),
  }));
  assert.equal(attemptRun.state, 'refused');
  assert.equal(attemptRun.reason, 'authorization_attempt_mismatch');
  assert.equal(mergeCalls(attempt.argvFile).length, 0);
  assert.equal(existsSync(join(attempt.logDir, `${executionId(PIN)}.json`)), false);

  const target = workspace({ exit: 0 });
  const otherTarget = authInput();
  otherTarget.grant.targets[0].acceptance.requirements.push('AC-3');
  const targetToken = createAuthorization(otherTarget, privateKey);
  let targetCalls = 0;
  const targetRun = execute(eligible(), opts(target, {
    readPlatform: reader(snap()),
    reauthorize: () => ({ token: ++targetCalls === 1 ? eligible().authorization : targetToken }),
  }));
  assert.equal(targetRun.state, 'refused');
  assert.equal(targetRun.reason, 'authorization_target_mismatch');
  assert.equal(mergeCalls(target.argvFile).length, 0);
  assert.equal(existsSync(join(target.logDir, `${executionId(PIN)}.json`)), false);
});

test('执行器:第二重验证协议以固定 argv 与 stdin 传原 token、attempt、fence 与 pin', () => {
  const w = workspace({ exit: 0 });
  const token = eligible().authorization;
  const tokenFile = join(w.dir, 'token.json');
  const callsFile = join(w.dir, 'revalidator-calls.jsonl');
  writeFileSync(tokenFile, JSON.stringify(token));
  writeFileSync(callsFile, '');
  const stub = join(w.dir, 'revalidator-protocol.mjs');
  writeFileSync(stub, [
    "import { appendFileSync, readFileSync } from 'node:fs';",
    "const want = process.argv.includes('--expect-json');",
    "let stdin = '';",
    'if (want) {',
    '  const chunks = [];',
    '  for await (const chunk of process.stdin) chunks.push(chunk);',
    "  stdin = Buffer.concat(chunks).toString('utf8');",
    '}',
    `appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify({ argv: process.argv.slice(2), stdin }) + '\\n');`,
    `process.stdout.write(readFileSync(${JSON.stringify(tokenFile)}, 'utf8'));`,
    '',
  ].join('\n'));
  const o = opts(w, {
    readAuthorization: undefined,
    authRevalidator: stub,
    readPlatform: reader(snap(), snap({ state: 'MERGED' })),
  });
  const r = execute({ ...eligible(), authorization: token }, o);
  assert.equal(r.state, 'merged', JSON.stringify(r));
  const calls = readFileSync(callsFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(calls.length, 2, '首次预检与写入前重验证各一次');
  assert.ok(calls.every((call) => call.argv.includes('--expect-json')));
  assert.ok(calls.every((call) => JSON.parse(call.stdin).token.signature === token.signature));
  const second = calls[1];
  assert.ok(second.argv.includes('--expect-json'));
  assert.equal(second.argv[second.argv.indexOf('--attempt-id') + 1], ATTEMPT);
  assert.equal(second.argv[second.argv.indexOf('--fence') + 1], String(FENCE));
  const payload = JSON.parse(second.stdin);
  assert.equal(payload.token.signature, token.signature);
  assert.equal(payload.method, 'squash');
  assert.deepEqual(payload.pin, PIN);
});

function authorizationForIdentity(change={}) {
 const input=authInput();const identity={...IDENTITY,...change};
 Object.assign(input.request,identity);Object.assign(input.run,{runId:identity.runId,attemptId:identity.attemptId,fence:identity.fence});Object.assign(input.evidence,identity);
 input.grant.runId=identity.runId;input.grant.repo=identity.repo;input.grant.taskIds=[identity.taskId];input.grant.targets[0].taskId=identity.taskId;
 return createAuthorization(input,privateKey);
}
for(const round of [1,2]) for(const identity of [{runId:'other-run'},{taskId:'other-task'},{attemptId:'other-attempt',fence:2}]) test('修订二:第'+round+'轮不得替换初始身份 '+JSON.stringify(identity),()=>{
 const w=workspace();let count=0;let reads=0;const bad=authorizationForIdentity(identity);const token=eligible().authorization;
 const output=execute({...eligible(),authorization:token},opts(w,{reauthorize:()=>({token:++count===round?bad:token}),readPlatform:()=>{reads++;return snap();}}));
 assert.equal(output.state,'refused');assert.equal(reads,round-1);assert.deepEqual(output.performed,[]);assert.equal(mergeCalls(w.argvFile).length,0);assert.equal(existsSync(join(w.logDir,executionId(PIN)+'.json')),false);
});
for(const state of ['merged','refused','unknown','intent']) for(const identity of [{runId:'other-run'},{taskId:'other-task'},{attemptId:'other-attempt',fence:2}]) test('修订二:同pin跨身份保留屏障不回放 '+state+' '+JSON.stringify(identity),()=>{
 const w=workspace({exit:state==='refused'?1:0});execute(eligible(),opts(w,{readPlatform:reader(snap(),state==='unknown'?null:state==='refused'?snap():snap({state:'MERGED'}))}));
 const path=join(w.logDir,executionId(PIN)+'.json');
 if(state==='intent'){const {mac,...body}=JSON.parse(readFileSync(path));const intent={...body,state:'intent',reason:'write_started',performed:[]};writeFileSync(path,JSON.stringify({...intent,mac:authorizationMac(intent,RECORD_SECRET)})+'\n');}
 const previous=readFileSync(path);const token=authorizationForIdentity(identity);let reads=0;
 const output=execute({...eligible(),authorization:token},opts(w,{readAuthorization:()=>token,readPlatform:()=>{reads++;return snap({state:'MERGED'});}}));
 assert.equal(output.state,'refused');assert.equal(output.reason,'record_identity_mismatch');assert.deepEqual(output.performed,[]);assert.equal(output.replayed,undefined);assert.equal(reads,0);assert.equal(mergeCalls(w.argvFile).length,1);assert.deepEqual(readFileSync(path),previous);
});
test('修订二:有MAC但缺身份的旧记录及未知schema失败关闭',()=>{
 const w=workspace();execute(eligible(),opts(w,{readPlatform:reader(snap(),snap({state:'MERGED'}))}));const path=join(w.logDir,executionId(PIN)+'.json');
 const {mac,...body}=JSON.parse(readFileSync(path));delete body.identity;writeFileSync(path,JSON.stringify({...body,mac:authorizationMac(body,RECORD_SECRET)}));
 const output=execute(eligible(),opts(w,{readPlatform:()=>{throw Error('旧记录不能当作不存在');}}));assert.equal(output.reason,'record_tampered');assert.equal(mergeCalls(w.argvFile).length,1);
});
for(const value of [undefined,null,'not-a-time','2000-01-01T00:00:00.000Z']) test('修订二:签名leaseExpiresAt缺失非法或过期即拒绝 '+value,()=>{
 const w=workspace();const input=authInput();input.run.leaseExpiresAt=value;const token=createAuthorization(input,privateKey);let reads=0;
 const output=execute({...eligible(),authorization:token},opts(w,{readAuthorization:()=>token,readPlatform:()=>{reads++;return snap();}}));assert.equal(output.reason,value==='2000-01-01T00:00:00.000Z'?'authorization_expired':'authorization_time_invalid');assert.equal(reads,0);assert.equal(mergeCalls(w.argvFile).length,0);
});
test('修订二:持久化意图后期限到期仍不得发远端请求,保留带身份拒绝屏障',()=>{
 const w=workspace();const path=join(w.logDir,executionId(PIN)+'.json');const now=Date.now;
 let output;try{Date.now=()=>existsSync(path)?Date.parse('2099-01-01T00:00:00.000Z')+1:now();output=execute(eligible(),opts(w,{readPlatform:reader(snap(),snap({state:'MERGED'}))}));}finally{Date.now=now;}
 assert.equal(output.reason,'authorization_expired');assert.deepEqual(output.performed,[]);assert.equal(mergeCalls(w.argvFile).length,0);const body=JSON.parse(readFileSync(path));assert.deepEqual(body.identity,IDENTITY);assert.equal(body.state,'refused');assert.equal(body.mac,authorizationMac((({mac,...rest})=>rest)(body),RECORD_SECRET));
});

test('修订二:同身份unknown只读对账,确认合并后才归档为可重放终态',()=>{
 const w=workspace();const first=execute(eligible(),opts(w,{readPlatform:reader(snap(),null)}));assert.equal(first.state,'unknown');
 const output=execute(eligible(),opts(w,{readPlatform:reader(snap({state:'MERGED'}))}));assert.equal(output.state,'merged_by_other');assert.equal(output.reason,'recovered_after_unknown');assert.deepEqual(output.performed,[]);assert.deepEqual(output.identity,IDENTITY);
 const again=execute(eligible(),opts(w,{readPlatform:()=>{throw Error('确认后的终态只回放');}}));assert.equal(again.replayed,true);assert.equal(mergeCalls(w.argvFile).length,1);
});
test('修订二:意图落盘后出现STOP保留拒绝屏障且不调用远端',()=>{
 const w=workspace();const path=join(w.logDir,executionId(PIN)+'.json');const now=Date.now;
 let output;try{Date.now=()=>{if(existsSync(path))writeFileSync(join(w.logDir,'STOP'),'');return now();};output=execute(eligible(),opts(w,{readPlatform:reader(snap(),snap({state:'MERGED'}))}));}finally{Date.now=now;}
 assert.equal(output.reason,'stopped');assert.deepEqual(output.performed,[]);assert.equal(mergeCalls(w.argvFile).length,0);assert.equal(JSON.parse(readFileSync(path)).state,'refused');
});
