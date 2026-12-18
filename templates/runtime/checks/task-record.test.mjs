// scaffold-stamp: agent-scaffold/templates/runtime/checks/task-record.test.mjs@041f11c+dirty
// 本仓自加：普通任务记录的真实命令行回归。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const cli = fileURLToPath(new URL('../task-record.mjs', import.meta.url));
const step = (id = 'inspect', extra = {}) => ({ id, role: 'worker', kind: 'investigate', dependsOn: [], inputs: ['source.txt'], outputs: [], writePaths: [], requirements: [{ id: 'works', description: '检查实际结果' }], ...extra });
const command = (code, timeoutMs = 5000) => ({ argv: [process.execPath, '-e', code], timeoutMs, env: {} });
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;

function invoke(root, name, args, expected = 0, env = process.env) {
  const result = spawnSync(process.execPath, [cli, name, '--root', root, ...args], { encoding: 'utf8', timeout: 45000, env });
  assert.equal(result.status, expected, `${name}: ${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout);
}

function fixture(t, steps = [step('inspect', { command: command('console.log("checked")') })]) {
  const root = mkdtempSync(join(tmpdir(), 'task-record-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.scratch'));
  writeFileSync(join(root, '.gitignore'), '.scratch/\n');
  writeFileSync(join(root, 'source.txt'), 'original');
  for (const args of [['init', '-q'], ['add', '.']]) {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 45000 });
    assert.equal(result.status, 0, result.stderr);
  }
  const manifest = { version: 1, id: 'example', goal: '核实任务结果', sourceRef: 'local:ticket', mode: 'explore', steps };
  const put = (name, value) => { const path = join(root, name); mkdirSync(resolve(path, '..'), { recursive: true }); writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value)); return path; };
  const call = (name, args = [], expected = 0, env = process.env) => invoke(root, name, ['--task', '.scratch/task', ...args], expected, env);
  const init = () => call('init', ['--from', put('.scratch/manifest-input.json', manifest)]);
  return { root, manifest, put, call, init };
}

for (const outcome of ['passed', 'failed']) {
  test(`task-record: finish 标准输出仅含标识与结果，完整记录保留 ${outcome}`, { timeout: 60000 }, (t) => {
    const f = fixture(t, [step()]); f.init();
    const started = f.call('start', ['--step', 'inspect']);
    f.put('.scratch/evidence.txt', 'actual evidence');
    const report = { outcome, checks: [{ id: 'works', status: outcome, evidence: ['.scratch/evidence.txt'] }] };
    const output = f.call('finish', ['--attempt', started.attemptId, '--from', f.put('.scratch/result.json', report)], outcome === 'passed' ? 0 : 1);
    const saved = JSON.parse(readFileSync(join(f.root, '.scratch/task/attempts', started.attemptId, 'finished.json'), 'utf8'));
    assert.deepEqual(saved.after.files.find(file => file.path === 'source.txt'), { path: 'source.txt', bytes: 8, digest: createHash('sha256').update('original').digest('hex') });
    assert.equal(saved.after.digest, createHash('sha256').update(JSON.stringify(canonical(saved.after.files))).digest('hex'));
    assert.deepEqual(saved.outputs, []);
    assert.equal(saved.evidence[0].path, '.scratch/evidence.txt');
    assert.deepEqual(saved.report, report);
    assert.ok(saved.finishedAt);
    assert.deepEqual(Object.keys(output).sort(), ['attemptId', 'outcome']);
    assert.deepEqual(output, { attemptId: started.attemptId, outcome });
  });
}

test('task-record: abandon 标准输出仅含标识与结果，完整记录保留', { timeout: 60000 }, (t) => {
  const f = fixture(t, [step()]); f.init();
  const started = f.call('start', ['--step', 'inspect']);
  const output = f.call('abandon', ['--attempt', started.attemptId, '--reason', '确认无外部执行']);
  const saved = JSON.parse(readFileSync(join(f.root, '.scratch/task/attempts', started.attemptId, 'finished.json'), 'utf8'));
  assert.deepEqual(saved.after.files.find(file => file.path === 'source.txt'), { path: 'source.txt', bytes: 8, digest: createHash('sha256').update('original').digest('hex') });
  assert.equal(saved.after.digest, createHash('sha256').update(JSON.stringify(canonical(saved.after.files))).digest('hex'));
  assert.deepEqual(saved.outputs, []);
  assert.deepEqual(saved.evidence, []);
  assert.equal(saved.reason, '确认无外部执行');
  assert.ok(saved.finishedAt);
  assert.deepEqual(Object.keys(output).sort(), ['attemptId', 'outcome']);
  assert.deepEqual(output, { attemptId: started.attemptId, outcome: 'abandoned' });
});

test('task-record: 单步运行保留真实日志，内容与环境变化使结果失效', { timeout: 60000 }, (t) => {
  const f = fixture(t); f.init();
  const run = f.call('run', ['--step', 'inspect']);
  assert.equal(run.outcome, 'passed');
  assert.equal(readFileSync(join(f.root, '.scratch/task/attempts', run.attemptId, 'stdout.log'), 'utf8'), 'checked\n');
  assert.equal(f.call('status').done, true);
  const log = join(f.root, '.scratch/task/attempts', run.attemptId, 'stdout.log');
  writeFileSync(log, 'tampered');
  assert.equal(f.call('status').done, false);
  writeFileSync(log, 'checked\n');
  assert.equal(f.call('status', [], 0, { ...process.env, TASK_RECORD_CHANGED: 'yes' }).done, false);
  f.put('untracked.txt', 'new');
  assert.equal(f.call('status').steps[0].status, 'stale');
  unlinkSync(join(f.root, 'untracked.txt'));
  unlinkSync(join(f.root, '.scratch/task/attempts', run.attemptId, 'execution.json'));
  assert.equal(f.call('status').done, false);
});

test('task-record: 两个实现步骤的前后像连续，最终验收可以完成', { timeout: 60000 }, (t) => {
  const f = fixture(t, [
    step('one', { kind: 'implement', writePaths: ['a.txt'], command: command('require("node:fs").writeFileSync("a.txt", "a")') }),
    step('two', { kind: 'implement', dependsOn: ['one'], writePaths: ['b.txt'], command: command('require("node:fs").writeFileSync("b.txt", "b")') }),
    step('check', { kind: 'verify', dependsOn: ['two'], inputs: ['a.txt', 'b.txt'], command: command('const fs=require("node:fs"); if(fs.readFileSync("a.txt","utf8")+fs.readFileSync("b.txt","utf8")!=="ab") process.exit(1)') }),
  ]); f.init();
  f.call('run', ['--step', 'two'], 2);
  for (const id of ['one', 'two', 'check']) f.call('run', ['--step', id]);
  assert.equal(f.call('status').done, true);
  f.call('run', ['--step', 'one']);
  assert.equal(f.call('status').done, false);
});

test('task-record: 导入证据、最小输入包和宿主回执绑定', { timeout: 60000 }, (t) => {
  const f = fixture(t, [step('inspect', { outputs: ['.scratch/report.txt'] })]); f.init();
  const started = f.call('start', ['--step', 'inspect']);
  assert.equal(started.packet.manifest, undefined);
  assert.equal(started.packet.steps, undefined);
  f.call('start', ['--step', 'inspect'], 2);
  const raw = f.put('.scratch/host.json', { instance: 'real-reference' });
  const receipt = { host: 'local-host', instanceId: 'instance-1', attemptId: started.attemptId, packetDigest: started.packet.packetDigest, receiptPath: '.scratch/host.json' };
  const received = f.call('receipt', ['--attempt', started.attemptId, '--from', f.put('.scratch/receipt-input.json', receipt)]);
  assert.equal(received.trust, 'local-reference');
  assert.equal(readFileSync(raw, 'utf8'), '{"instance":"real-reference"}');
  f.put('.scratch/report.txt', 'actual evidence');
  const report = { outcome: 'passed', checks: [{ id: 'works', status: 'passed', evidence: ['.scratch/report.txt'] }] };
  f.call('finish', ['--attempt', started.attemptId, '--from', f.put('.scratch/result.json', report)]);
  assert.equal(f.call('status').steps[0].source, 'imported');
  assert.equal(f.call('status').done, true);
  const receiptFile = join(f.root, '.scratch/task/attempts', started.attemptId, 'receipt.json');
  const receiptContent = readFileSync(receiptFile);
  unlinkSync(receiptFile);
  assert.equal(f.call('status').done, false);
  writeFileSync(receiptFile, receiptContent);
  f.put('.scratch/report.txt', 'changed');
  assert.equal(f.call('status').done, false);
  unlinkSync(join(f.root, '.scratch/report.txt'));
  assert.equal(f.call('status').done, false);
});

test('task-record: relatedRefs、直接依赖证据和最近失败上下文进入输入包摘要', { timeout: 60000 }, (t) => {
  const f = fixture(t, [
    step('one', { outputs: ['.scratch/one.txt'] }),
    step('two', { inputs: [], outputs: ['.scratch/two.txt'], dependsOn: ['one'] }),
  ]);
  f.manifest.relatedRefs = ['ticket:42', 'opaque://design/7'];
  f.init();
  const first = f.call('start', ['--step', 'one']);
  f.put('.scratch/one.txt', 'output');
  f.put('.scratch/evidence-one.txt', 'evidence');
  const passed = f.put('.scratch/result.json', { outcome: 'passed', checks: [{ id: 'works', status: 'passed', evidence: ['.scratch/evidence-one.txt'] }] });
  f.call('finish', ['--attempt', first.attemptId, '--from', passed]);
  const dependent = f.call('start', ['--step', 'two']);
  assert.deepEqual(dependent.packet.relatedRefs, f.manifest.relatedRefs);
  assert.deepEqual(dependent.packet.dependencies, [{
    stepId: 'one', attemptId: first.attemptId,
    outputs: JSON.parse(readFileSync(join(f.root, '.scratch/task/attempts', first.attemptId, 'finished.json'), 'utf8')).outputs,
    evidence: JSON.parse(readFileSync(join(f.root, '.scratch/task/attempts', first.attemptId, 'finished.json'), 'utf8')).evidence,
  }]);
  const { packetDigest, ...body } = dependent.packet;
  assert.equal(packetDigest, createHash('sha256').update(JSON.stringify(canonical(body))).digest('hex'));
  const packetFile = join(f.root, '.scratch/task/attempts', dependent.attemptId, 'packet.json');
  const tampered = JSON.parse(readFileSync(packetFile, 'utf8'));
  tampered.relatedRefs[0] = 'changed';
  writeFileSync(packetFile, JSON.stringify(tampered));
  assert.equal(f.call('status').reconcile, true);
  writeFileSync(packetFile, JSON.stringify(dependent.packet));
  tampered.previousFailure = { attemptId: 'forged', outcome: 'failed', reasons: [] };
  writeFileSync(packetFile, JSON.stringify(tampered));
  assert.equal(f.call('status').reconcile, true);
  writeFileSync(packetFile, JSON.stringify(dependent.packet));
  f.call('abandon', ['--attempt', dependent.attemptId, '--reason', '结束上下文检查']);

  const retry = fixture(t, [step('retry')]); retry.init();
  const failAttempt = retry.call('start', ['--step', 'retry']);
  const failed = retry.put('.scratch/failed.json', { outcome: 'failed', checks: [{ id: 'works', status: 'failed', evidence: [] }] });
  retry.call('finish', ['--attempt', failAttempt.attemptId, '--from', failed], 1);
  const failedContext = retry.call('start', ['--step', 'retry']);
  assert.deepEqual(failedContext.packet.previousFailure, { attemptId: failAttempt.attemptId, outcome: 'failed', reasons: ['检查未全部通过'] });
  const legacy = fixture(t, [step('inspect')]); legacy.init();
  assert.deepEqual(legacy.call('start', ['--step', 'inspect']).packet.relatedRefs, []);
});

test('task-record: 非零、启动错误与超时绝不成功，未知执行须放弃', { timeout: 60000 }, (t) => {
  for (const [cmd, unknown] of [[command('process.exit(7)'), false], [{ argv: ['missing-task-record-executable'], timeoutMs: 1000, env: {} }, false], [command('setInterval(()=>{},100)', 100), true]]) {
    const f = fixture(t, [step('inspect', { command: cmd })]); f.init();
    const run = f.call('run', ['--step', 'inspect'], 1);
    assert.equal(f.call('status').done, false);
    if (unknown) {
      assert.equal(run.outcome, 'unknown');
      f.call('run', ['--step', 'inspect'], 2);
      f.call('abandon', ['--attempt', run.attemptId, '--reason', '已确认执行停止']);
    } else assert.equal(run.outcome, 'failed');
  }
});

test('task-record: 显式忽略输入及清单配置纳入摘要', { timeout: 60000 }, (t) => {
  const f = fixture(t, [step('inspect', { inputs: ['.scratch/secret-input'], command: command('') })]);
  f.put('.scratch/secret-input', 'one'); f.init(); f.call('run', ['--step', 'inspect']);
  f.put('.scratch/secret-input', 'two');
  assert.equal(f.call('status').done, false);
  f.call('run', ['--step', 'inspect']);
  f.manifest.steps[0].command.env = { CONFIG: 'changed' };
  f.put('.scratch/task/manifest.json', f.manifest);
  assert.equal(f.call('status').done, false);
});

test('task-record: 只读步骤改代码失败，最新失败不能退回旧通过', { timeout: 60000 }, (t) => {
  const f = fixture(t, [step('inspect')]); f.init();
  const finish = (attemptId, outcome) => f.call('finish', ['--attempt', attemptId, '--from', f.put('.scratch/result.json', { outcome, checks: [{ id: 'works', status: outcome, evidence: ['.scratch/evidence'] }] })], outcome === 'passed' ? 0 : 1);
  f.put('.scratch/evidence', 'proof');
  finish(f.call('start', ['--step', 'inspect']).attemptId, 'passed');
  finish(f.call('start', ['--step', 'inspect']).attemptId, 'failed');
  assert.equal(f.call('status').steps[0].status, 'failed');
  const next = f.call('start', ['--step', 'inspect']);
  f.put('source.txt', 'forbidden');
  f.call('finish', ['--attempt', next.attemptId, '--from', f.put('.scratch/result.json', { outcome: 'passed', checks: [{ id: 'works', status: 'passed', evidence: ['.scratch/evidence'] }] })], 1);
  assert.equal(f.call('status').done, false);
});

test('task-record: 无效清单、路径越界、回执提升与残留锁显式拒绝', { timeout: 60000 }, (t) => {
  const invalid = [m => { m.steps = []; }, m => { m.steps[0].inputs = ['../escape']; }, m => { m.steps[0].outputs = ['.scratch/task/fake']; }, m => { m.steps[0].outputs = ['*.txt']; }, m => { m.steps[0].dependsOn = ['inspect']; }, m => { m.steps[0].requirements = []; }, m => { m.relatedRefs = []; }, m => { m.relatedRefs = ['same', 'same']; }, m => { m.relatedRefs = ['valid', 3]; }];
  if (process.platform === 'win32') invalid.push(m => { m.steps[0].outputs = ['.scratch/TASK/fake']; });
  for (const change of invalid) {
    const f = fixture(t); change(f.manifest);
    f.call('init', ['--from', f.put('.scratch/input.json', f.manifest)], 2);
  }
  const f = fixture(t, [step()]); f.init();
  const a = f.call('start', ['--step', 'inspect']);
  f.call('receipt', ['--attempt', a.attemptId, '--from', f.put('.scratch/r.json', { host: 'host', instanceId: 'i', attemptId: a.attemptId, packetDigest: 'wrong', receiptPath: 'source.txt', trust: 'authenticated' })], 2);
  f.put('.scratch/task/lock', 'interrupted');
  assert.equal(f.call('status').reconcile, true);
});

test('task-record: 符号链接不能越出仓库', { timeout: 60000 }, (t) => {
  const f = fixture(t);
  const outside = mkdtempSync(join(tmpdir(), 'task-record-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  symlinkSync(outside, join(f.root, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
  f.manifest.steps[0].outputs = ['escape/report'];
  f.call('init', ['--from', f.put('.scratch/input.json', f.manifest)], 2);
});

test('task-record: 外部报告拒绝缺项重复项，旧 packet 和损坏记录不能通过', { timeout: 60000 }, (t) => {
  const f = fixture(t, [step()]); f.init();
  const a = f.call('start', ['--step', 'inspect']);
  f.put('.scratch/evidence', 'proof');
  const check = { id: 'works', status: 'passed', evidence: ['.scratch/evidence'] };
  for (const checks of [[], [check, check], [{ ...check, id: 'unknown' }], [{ ...check, evidence: [] }], [{ ...check, evidence: ['.scratch/missing'] }]]) {
    f.call('finish', ['--attempt', a.attemptId, '--from', f.put('.scratch/result.json', { outcome: 'passed', checks })], 2);
  }
  f.manifest.goal = 'new goal';
  f.put('.scratch/task/manifest.json', f.manifest);
  f.call('finish', ['--attempt', a.attemptId, '--from', f.put('.scratch/result.json', { outcome: 'passed', checks: [check] })], 1);
  assert.equal(f.call('status').done, false);
  f.put(`.scratch/task/attempts/${a.attemptId}/finished.json`, '{broken');
  assert.equal(f.call('status').reconcile, true);
});

test('task-record: 未闭合交接可放弃，迟到结果不覆盖，输入受后续步骤保护', { timeout: 60000 }, (t) => {
  const f = fixture(t, [step('one'), step('two', { kind: 'implement', inputs: [], writePaths: ['source.txt'], dependsOn: ['one'], command: command('require("node:fs").writeFileSync("source.txt","new")') })]);
  f.init();
  const old = f.call('start', ['--step', 'one']);
  assert.equal(f.call('status').next.action, 'reconcile');
  f.call('abandon', ['--attempt', old.attemptId, '--reason', '确认未继续执行']);
  f.put('.scratch/evidence', 'proof');
  const report = f.put('.scratch/result.json', { outcome: 'passed', checks: [{ id: 'works', status: 'passed', evidence: ['.scratch/evidence'] }] });
  f.call('finish', ['--attempt', old.attemptId, '--from', report], 2);
  const current = f.call('start', ['--step', 'one']);
  f.call('finish', ['--attempt', current.attemptId, '--from', report]);
  f.call('run', ['--step', 'two'], 1);
  assert.equal(f.call('status').done, false);
});

test('task-record: 宿主调用标识变化可继续，业务环境变化仍失效', { timeout: 60000 }, (t) => {
  const f = fixture(t, [step()]); f.init();
  const env = { ...process.env, CODEX_TOOL_CALL_ID: 'call-one', TASK_RECORD_BUSINESS: 'original' };
  const a = f.call('start', ['--step', 'inspect'], 0, env);
  f.put('.scratch/evidence', 'proof');
  const report = f.put('.scratch/result.json', { outcome: 'passed', checks: [{ id: 'works', status: 'passed', evidence: ['.scratch/evidence'] }] });
  f.call('finish', ['--attempt', a.attemptId, '--from', report], 0, { ...env, CODEX_TOOL_CALL_ID: 'call-two' });
  assert.equal(f.call('status', [], 0, { ...env, CODEX_TOOL_CALL_ID: 'call-three' }).done, true);
  assert.equal(f.call('status', [], 0, { ...env, TASK_RECORD_BUSINESS: 'changed' }).done, false);
  const started = JSON.parse(readFileSync(join(f.root, '.scratch/task/attempts', a.attemptId, 'started.json'), 'utf8'));
  assert.deepEqual(started.environmentExcludedKeys, ['CODEX_TOOL_CALL_ID']);
});

test('task-record: 整个记录目录须忽略且不得含已跟踪文件', { timeout: 60000 }, (t) => {
  const partial = fixture(t);
  partial.put('.gitignore', '*.json\n');
  partial.call('init', ['--from', partial.put('.scratch/input.json', partial.manifest)], 2);
  const negated = fixture(t);
  negated.put('.gitignore', '.scratch/*\n!.scratch/task/\n.scratch/task/*\n!.scratch/task/attempts/\n.scratch/task/attempts/**/*.json\n');
  negated.call('init', ['--from', negated.put('.scratch/input.json', negated.manifest)], 2);
  const tracked = fixture(t); tracked.init();
  tracked.put('.scratch/task/leaked.txt', 'tracked');
  const add = spawnSync('git', ['add', '-f', '.scratch/task/leaked.txt'], { cwd: tracked.root, encoding: 'utf8', timeout: 45000 });
  assert.equal(add.status, 0, add.stderr);
  tracked.call('start', ['--step', 'inspect'], 2);
  assert.equal(tracked.call('status').done, false);
});

test('task-record: 中文和空格任务目录可完成真实运行', { timeout: 60000 }, (t) => {
  const f = fixture(t);
  f.put('.gitignore', '.scratch/\n记录 空格/\n');
  const input = f.put('.scratch/input.json', f.manifest);
  for (const [name, args] of [['init', ['--from', input]], ['run', ['--step', 'inspect']], ['status', []]]) {
    const result = spawnSync(process.execPath, [cli, name, '--root', f.root, '--task', '记录 空格', ...args], { encoding: 'utf8', timeout: 45000 });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    if (name === 'status') assert.equal(JSON.parse(result.stdout).done, true);
  }
});

test('task-record: 失败步骤改动仓库后必须重建有效前缀', { timeout: 60000 }, (t) => {
  const f = fixture(t, [step('one', { inputs: [], command: command('') }), step('two', { inputs: [], kind: 'implement', dependsOn: ['one'], writePaths: ['source.txt'], command: command('const f=require("node:fs"); if(f.readFileSync("source.txt","utf8")==="original") { f.writeFileSync("source.txt","changed"); process.exit(1); }') })]);
  f.init(); f.call('run', ['--step', 'one']); f.call('run', ['--step', 'two'], 1);
  assert.equal(f.call('status').steps[0].status, 'stale');
  f.call('run', ['--step', 'two'], 2);
  f.call('run', ['--step', 'one']); f.call('run', ['--step', 'two']);
  assert.equal(f.call('status').done, true);
});

test('task-record: list 汇总混合状态，与 status 一致且只读、不递归、按路径排序', { timeout: 60000 }, (t) => {
  const f = fixture(t);
  const parent = '.scratch/任务 空格';
  const call = (task, name, args = []) => invoke(f.root, name, ['--task', `${parent}/${task}`, ...args]);
  const init = (task, steps) => call(task, 'init', ['--from', f.put('.scratch/input.json', { ...f.manifest, steps })]);
  init('Z-done', [step('inspect', { command: command('') })]);
  call('Z-done', 'run', ['--step', 'inspect']);
  init('a-pending', [step('inspect', { command: command('require("node:fs").writeFileSync(".scratch/unexpected-run", "executed")') })]);
  f.put('.scratch/stale-input', 'before');
  init('b-stale', [step('inspect', { inputs: ['.scratch/stale-input'], command: command('') })]);
  call('b-stale', 'run', ['--step', 'inspect']);
  f.put('.scratch/stale-input', 'after');
  init('c-unfinished', [step()]);
  call('c-unfinished', 'start', ['--step', 'inspect']);
  f.put(`${parent}/d-corrupt/manifest.json`, '{broken');
  mkdirSync(join(f.root, parent, 'e-missing', 'nested'), { recursive: true });
  f.put(`${parent}/ordinary-file`, 'ignore');

  const overview = invoke(f.root, 'list', ['--tasks', parent]);
  assert.deepEqual(overview.tasks.map(item => item.task), ['Z-done', 'a-pending', 'b-stale', 'c-unfinished', 'd-corrupt', 'e-missing'].map(name => `${parent}/${name}`));
  for (const { task, ...status } of overview.tasks) assert.deepEqual(status, invoke(f.root, 'status', ['--task', task]));
  assert.deepEqual(overview.tasks.map(item => [item.done, item.reconcile, item.steps[0]?.status, item.next.action]), [
    [true, false, 'passed', 'done'], [false, false, 'pending', 'run'], [false, false, 'stale', 'run'],
    [false, true, 'unfinished', 'reconcile'], [false, true, undefined, 'reconcile'], [false, true, undefined, 'reconcile'],
  ]);
  assert.equal(existsSync(join(f.root, '.scratch/unexpected-run')), false);
  assert.deepEqual(Object.keys(overview), ['tasks']);
});

test('task-record: list 空目录成功，父目录的缺失、文件、非法路径、忽略及跟踪错误退出2', { timeout: 60000 }, (t) => {
  const f = fixture(t);
  mkdirSync(join(f.root, '.scratch/empty'));
  assert.deepEqual(invoke(f.root, 'list', ['--tasks', '.scratch/empty']), { tasks: [] });
  f.put('.scratch/file', 'ordinary');
  mkdirSync(join(f.root, 'visible'));
  f.put('.scratch/tracked/leak', 'tracked');
  const add = spawnSync('git', ['-C', f.root, 'add', '-f', '.scratch/tracked/leak'], { encoding: 'utf8', timeout: 45000 });
  assert.equal(add.status, 0, add.stderr);
  for (const parent of ['.scratch/missing', '.scratch/file', '../escape', resolve(f.root, '.scratch/empty'), '.scratch/./empty', '.scratch\\empty', '.git', 'visible', '.scratch/tracked']) {
    assert.equal(typeof invoke(f.root, 'list', ['--tasks', parent], 2).error, 'string', parent);
  }
  for (const args of [[], ['--task', '.scratch/empty'], ['--tasks', '.scratch/empty', '--task', '.scratch/task']]) invoke(f.root, 'list', args, 2);
  invoke(f.root, 'status', ['--task', '../escape'], 2);
});

test('task-record: list 拒绝链接父目录及祖先，子链接逐项对账且保留合法兄弟', { timeout: 60000 }, (t) => {
  const f = fixture(t);
  f.init();
  const outside = mkdtempSync(join(tmpdir(), 'task-overview-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  symlinkSync(outside, join(f.root, '.scratch/outside-link'), linkType);
  symlinkSync(join(f.root, '.scratch/task'), join(f.root, '.scratch/inside-link'), linkType);
  const overview = invoke(f.root, 'list', ['--tasks', '.scratch']);
  assert.deepEqual(overview.tasks.map(item => item.task), ['.scratch/inside-link', '.scratch/outside-link', '.scratch/task']);
  for (const item of overview.tasks.slice(0, 2)) {
    assert.equal(item.reconcile, true);
    assert.deepEqual(item.steps, []);
    assert.equal(item.next.action, 'reconcile');
    assert.match(item.next.reason, /符号链接/);
  }
  assert.deepEqual(overview.tasks[2], { task: '.scratch/task', ...f.call('status') });
  for (const parent of ['.scratch/outside-link', '.scratch/inside-link', '.scratch/inside-link/child']) invoke(f.root, 'list', ['--tasks', parent], 2);
  invoke(f.root, 'status', ['--task', '.scratch/inside-link'], 2);
});

test('task-record: inspect 只筛异常，保留完整状态且不写入或执行', { timeout: 60000 }, (t) => {
  const f = fixture(t);
  const parent = '.scratch/任务 空格';
  const call = (task, name, args = [], expected = 0) => invoke(f.root, name, ['--task', `${parent}/${task}`, ...args], expected);
  const init = (task, steps) => call(task, 'init', ['--from', f.put('.scratch/input.json', { ...f.manifest, steps })]);
  init('Z-done', [step('inspect', { command: command('') })]);
  call('Z-done', 'run', ['--step', 'inspect']);
  init('a-pending', [step('inspect', { command: command('require("node:fs").writeFileSync(".scratch/unexpected-run", "executed")') })]);
  f.put('.scratch/stale-input', 'before');
  init('b-stale', [step('inspect', { inputs: ['.scratch/stale-input'], command: command('') })]);
  call('b-stale', 'run', ['--step', 'inspect']);
  f.put('.scratch/stale-input', 'after');
  init('c-unfinished', [step()]);
  call('c-unfinished', 'start', ['--step', 'inspect']);
  init('d-failed', [step('inspect', { command: command('process.exit(7)') })]);
  call('d-failed', 'run', ['--step', 'inspect'], 1);
  call('d-failed', 'run', ['--step', 'inspect'], 1);
  init('e-abandoned', [step()]);
  const abandoned = call('e-abandoned', 'start', ['--step', 'inspect']);
  call('e-abandoned', 'abandon', ['--attempt', abandoned.attemptId, '--reason', '已确认执行停止']);
  init('f-lock', [step()]);
  f.put(`${parent}/f-lock/lock`, 'interrupted');
  f.put(`${parent}/g-corrupt/manifest.json`, '{broken');
  mkdirSync(join(f.root, parent, 'h-missing', 'nested'), { recursive: true });
  init('i-broken-attempt', [step()]);
  const broken = call('i-broken-attempt', 'start', ['--step', 'inspect']);
  f.put(`${parent}/i-broken-attempt/attempts/${broken.attemptId}/packet.json`, '{broken');
  init('j-failed-after-pass', [
    step('one', { inputs: [], outputs: ['.scratch/one.txt'], command: command('require("node:fs").writeFileSync(".scratch/one.txt", "ok")') }),
    step('two', { inputs: [], kind: 'implement', dependsOn: ['one'], outputs: ['.scratch/two.txt'], writePaths: ['.scratch/two.txt'], command: command('process.exit(7)') }),
  ]);
  call('j-failed-after-pass', 'run', ['--step', 'one']);
  call('j-failed-after-pass', 'run', ['--step', 'two'], 1);
  f.put(`${parent}/ordinary-file`, 'ignore');
  const snapshot = (directory = f.root) => readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.name !== '.git').sort((a, b) => a.name.localeCompare(b.name))
    .map(entry => [entry.name, entry.isDirectory() ? snapshot(join(directory, entry.name)) : readFileSync(join(directory, entry.name)).toString('base64')]);
  const before = snapshot();
  const overview = invoke(f.root, 'list', ['--tasks', parent]);
  assert.deepEqual(overview.tasks.map(item => [item.task.slice(parent.length + 1), item.done, item.reconcile, item.steps[0]?.status]), [
    ['Z-done', true, false, 'passed'], ['a-pending', false, false, 'pending'], ['b-stale', false, false, 'stale'],
    ['c-unfinished', false, true, 'unfinished'], ['d-failed', false, false, 'failed'], ['e-abandoned', false, false, 'abandoned'],
    ['f-lock', false, true, 'pending'], ['g-corrupt', false, true, undefined], ['h-missing', false, true, undefined], ['i-broken-attempt', false, true, undefined],
    ['j-failed-after-pass', false, false, 'passed'],
  ]);
  const inspected = invoke(f.root, 'inspect', ['--tasks', parent]);
  const names = ['b-stale', 'c-unfinished', 'd-failed', 'f-lock', 'g-corrupt', 'h-missing', 'i-broken-attempt', 'j-failed-after-pass'].map(name => `${parent}/${name}`);
  assert.deepEqual(Object.keys(inspected), ['tasks']);
  assert.deepEqual(inspected.tasks.map(item => item.task), names);
  for (const [index, item] of inspected.tasks.entries()) {
    const { diagnostics, ...status } = item;
    assert.deepEqual(status, overview.tasks.find(task => task.task === names[index]));
    assert.ok(diagnostics === null || typeof diagnostics === 'object');
    const { task, ...reported } = status;
    assert.deepEqual(reported, invoke(f.root, 'status', ['--task', task]));
  }
  assert.equal(inspected.tasks[0].diagnostics.lastValidEvidence.validNow, false);
  assert.ok(inspected.tasks[0].diagnostics.lastValidEvidence.evidence.length > 0);
  assert.equal(inspected.tasks[1].diagnostics.unfinishedAttempts.length, 1);
  assert.equal(inspected.tasks[1].diagnostics.lastValidEvidence, null);
  assert.equal(inspected.tasks[4].diagnostics, null);
  assert.equal(inspected.tasks[5].diagnostics, null);
  assert.equal(inspected.tasks[6].diagnostics, null);
  assert.equal(inspected.tasks[2].diagnostics.failures.count, 2);
  assert.deepEqual(inspected.tasks[2].diagnostics.failures.repeatedReasons.map(item => [item.reason, item.count]), [['检查未全部通过', 2]]);
  assert.equal(inspected.tasks[7].diagnostics.lastValidEvidence.stepId, 'one');
  assert.equal(inspected.tasks[7].diagnostics.lastValidEvidence.validNow, true);
  assert.equal(inspected.tasks[7].diagnostics.failures.count, 1);
  assert.ok(inspected.tasks[0].steps[0].reasons.length > 0);
  assert.deepEqual(inspected.tasks[3].next, { action: 'reconcile', reason: '存在记录锁' });
  assert.deepEqual(snapshot(), before);
  assert.equal(existsSync(join(f.root, '.scratch/unexpected-run')), false);
  const failedAttempt = inspected.tasks[2].diagnostics.failures.latest.attemptId;
  const failedPath = join(f.root, parent, 'd-failed', 'attempts', failedAttempt, 'finished.json');
  writeFileSync(failedPath, JSON.stringify({ ...JSON.parse(readFileSync(failedPath, 'utf8')), reasons: 'broken' }));
  const passedAttempt = inspected.tasks[7].diagnostics.lastValidEvidence.attemptId;
  const startedPath = join(f.root, parent, 'j-failed-after-pass', 'attempts', passedAttempt, 'started.json');
  writeFileSync(startedPath, JSON.stringify({ ...JSON.parse(readFileSync(startedPath, 'utf8')), source: 'self-reported' }));
  const corruptBefore = snapshot();
  const corruptInspect = invoke(f.root, 'inspect', ['--tasks', parent]).tasks;
  const corruptReasons = corruptInspect.find(task => task.task === `${parent}/d-failed`);
  const corruptStarted = corruptInspect.find(task => task.task === `${parent}/j-failed-after-pass`);
  assert.equal(corruptReasons.reconcile, true);
  assert.equal(corruptReasons.diagnostics, null);
  assert.match(corruptReasons.next.reason, /完成记录损坏/);
  assert.equal(corruptStarted.reconcile, true);
  assert.equal(corruptStarted.diagnostics, null);
  assert.match(corruptStarted.next.reason, /started 记录损坏/);
  assert.deepEqual(snapshot(), corruptBefore);
});

test('task-record: inspect 无异常返回空，父目录及参数错误退出2', { timeout: 60000 }, (t) => {
  const f = fixture(t);
  assert.deepEqual(invoke(f.root, 'inspect', ['--tasks', '.scratch']), { tasks: [] });
  f.init();
  assert.deepEqual(invoke(f.root, 'inspect', ['--tasks', '.scratch']), { tasks: [] });
  f.call('run', ['--step', 'inspect']);
  assert.deepEqual(invoke(f.root, 'inspect', ['--tasks', '.scratch']), { tasks: [] });
  f.put('.scratch/file', 'ordinary');
  mkdirSync(join(f.root, 'visible'));
  f.put('.scratch/tracked/leak', 'tracked');
  const add = spawnSync('git', ['-C', f.root, 'add', '-f', '.scratch/tracked/leak'], { encoding: 'utf8', timeout: 45000 });
  assert.equal(add.status, 0, add.stderr);
  for (const parent of ['.scratch/missing', '.scratch/file', '../escape', resolve(f.root, '.scratch/task'), '.scratch/./task', '.scratch\\task', '.git', 'visible', '.scratch/tracked']) {
    assert.equal(typeof invoke(f.root, 'inspect', ['--tasks', parent], 2).error, 'string', parent);
  }
  for (const args of [[], ['--task', '.scratch/task'], ['--tasks'], ['--tasks', '.scratch', '--task', '.scratch/task'], ['--tasks', '.scratch', '--tasks', '.scratch'], ['--tasks', '.scratch', '--unknown', 'value'], ['--tasks', '.scratch', '--root', f.root]]) {
    assert.equal(typeof invoke(f.root, 'inspect', args, 2).error, 'string');
  }
  invoke(join(f.root, '.scratch'), 'inspect', ['--tasks', 'empty'], 2);
});

test('task-record: inspect 拒绝链接父目录和祖先，子链接只对账不读目标', { timeout: 60000 }, (t) => {
  const f = fixture(t);
  f.init();
  const outside = mkdtempSync(join(tmpdir(), 'task-inspect-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(join(outside, 'manifest.json'), 'outside sentinel');
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  symlinkSync(outside, join(f.root, '.scratch/outside-link'), linkType);
  symlinkSync(join(f.root, '.scratch/task'), join(f.root, '.scratch/inside-link'), linkType);
  const inspected = invoke(f.root, 'inspect', ['--tasks', '.scratch']);
  assert.deepEqual(inspected.tasks.map(item => item.task), ['.scratch/inside-link', '.scratch/outside-link']);
  const overview = invoke(f.root, 'list', ['--tasks', '.scratch']);
  for (const [index, item] of inspected.tasks.entries()) {
    const { diagnostics, ...status } = item;
    assert.equal(diagnostics, null);
    assert.deepEqual(status, overview.tasks[index]);
    assert.equal(item.reconcile, true);
    assert.deepEqual(item.steps, []);
    assert.equal(item.next.action, 'reconcile');
    assert.match(item.next.reason, /符号链接/);
  }
  assert.equal(readFileSync(join(outside, 'manifest.json'), 'utf8'), 'outside sentinel');
  assert.deepEqual(readdirSync(outside), ['manifest.json']);
  for (const parent of ['.scratch/outside-link', '.scratch/inside-link', '.scratch/inside-link/child']) invoke(f.root, 'inspect', ['--tasks', parent], 2);
});

const sha256 = value => createHash('sha256').update(value).digest('hex');
const capabilityRecipe = `const fs = require('node:fs');
const crypto = require('node:crypto');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const control = JSON.parse(fs.readFileSync('.scratch/control.json', 'utf8'));
if (control.mode === 'missing') process.exit(0);
const host = {id: 'node', version: process.version};
const target = {id: 'source.txt', revision: 'sha256:' + hash(fs.readFileSync('source.txt'))};
const facts = {host, target};
fs.writeFileSync('.scratch/evidence.txt', JSON.stringify(facts) + '\\n');
let checks = [
 {id:'host-version', status: host.version === ${JSON.stringify(process.version)} ? control.states[0] : 'failed', evidence:['.scratch/evidence.txt']},
 {id:'target-content', status: target.revision === 'sha256:' + hash('original') ? control.states[1] : 'failed', evidence:['.scratch/evidence.txt']}
];
if (control.mode === 'incomplete') checks.pop();
if (control.mode === 'duplicate') checks[1] = checks[0];
if (control.mode === 'missing-evidence') checks[0].evidence = ['.scratch/absent.txt'];
const observation = {version:1, attemptId:process.env.TASK_RECORD_ATTEMPT_ID, capabilityId:'content-check', host, target, checks};
if (control.mode === 'old-attempt') observation.attemptId = 'old';
if (control.mode === 'wrong-host') observation.host = {...host, version:'wrong'};
fs.writeFileSync('.scratch/observation.json', JSON.stringify(observation));
console.log('observed ' + observation.attemptId);
console.error('checks ' + checks.map(c => c.status).join(','));
process.exit(control.exitCode || 0);
`;
function capabilityFixture(t, imported = false) {
  const binding = { id: 'content-check', host: { id: 'node', version: process.version }, target: { id: 'source.txt', revision: `sha256:${sha256('original')}` }, recipe: '.scratch/recipe.cjs', observation: '.scratch/observation.json' };
  const s = step('inspect', {
    inputs: ['source.txt', '.scratch/recipe.cjs', '.scratch/control.json'],
    outputs: ['.scratch/evidence.txt', '.scratch/observation.json'],
    requirements: [{ id: 'host-version', description: '实际运行时版本匹配' }, { id: 'target-content', description: '目标实际内容匹配' }],
    capability: binding,
    ...(imported ? {} : { command: { argv: [process.execPath, '.scratch/recipe.cjs'], timeoutMs: 5000, env: {} } }),
  });
  const f = fixture(t, [s]);
  f.put('.scratch/recipe.cjs', capabilityRecipe);
  f.put('.scratch/control.json', { states: ['passed', 'passed'], mode: 'normal' });
  const expected = () => {
    const files = ['.gitignore', 'source.txt', ...f.manifest.steps.flatMap(item => [...item.inputs, ...item.outputs])].filter((p, i, a) => a.indexOf(p) === i).sort().map(p => {
      const full = join(f.root, p);
      if (!existsSync(full)) return { path: p, missing: true };
      const bytes = readFileSync(full);
      return { path: p, bytes: bytes.length, digest: sha256(bytes) };
    });
    return { version: 1, capabilityId: 'content-check', sourceRef: 'local:ticket', sourceDigest: sha256(JSON.stringify(canonical(files))), host: { id: 'node', version: process.version }, target: { id: 'source.txt', revision: `sha256:${sha256('original')}` }, recipeDigest: sha256(readFileSync(join(f.root, '.scratch/recipe.cjs'))) };
  };
  const query = (request = expected(), env = process.env, code = 0) => f.call('capability', ['--step', 'inspect', '--from', f.put('.scratch/expected.json', request)], code, env);
  return { ...f, expected, query };
}

test('capability-evidence: controlled recipe passes only its independent requested scope', (t) => {
  const f = capabilityFixture(t); f.init();
  const pending = f.query();
  assert.equal(pending.runtime, 'not-run');
  for (const key of ['attemptId', 'source', 'createdAt', 'finishedAt', 'sourceDigest', 'recipeDigest']) assert.equal(pending[key], null, key);
  const run = f.call('run', ['--step', 'inspect']);
  assert.equal(run.outcome, 'passed');
  assert.equal(f.call('status').done, true);
  const expected = f.expected();
  const q = f.query(expected);
  assert.equal(q.runtime, 'passed');
  assert.equal(q.attemptId, run.attemptId);
  assert.equal(q.source, 'command');
  assert.equal(q.sourceRef, expected.sourceRef);
  assert.equal(q.sourceDigest, expected.sourceDigest);
  assert.equal(q.recipeDigest, expected.recipeDigest);
  assert.deepEqual(q.binding, f.manifest.steps[0].capability);
  assert.ok(q.createdAt && q.finishedAt);
  assert.deepEqual(q.reasons, []);
  for (const name of ['stdout.log', 'stderr.log', 'execution.json', '.scratch/observation.json', '.scratch/evidence.txt']) assert.ok(q.evidence.some(file => file.path.endsWith(name) && /^[0-9a-f]{64}$/.test(file.digest)), name);
  const obs = JSON.parse(readFileSync(join(f.root, '.scratch/observation.json'), 'utf8'));
  assert.equal(obs.attemptId, run.attemptId);
  assert.deepEqual(obs.host, expected.host);
  assert.deepEqual(obs.target, expected.target);
  assert.deepEqual(obs.checks.map(c => c.id), ['host-version', 'target-content']);
  assert.match(readFileSync(join(f.root, '.scratch/evidence.txt'), 'utf8'), new RegExp(process.version.replaceAll('.', '\\.')));
  for (const change of [e => { e.capabilityId = 'other'; }, e => { e.sourceRef = 'other'; }, e => { e.sourceDigest = '0'.repeat(64); }, e => { e.host.id = 'other'; }, e => { e.host.version = 'other'; }, e => { e.target.id = 'other'; }, e => { e.target.revision = 'other'; }, e => { e.recipeDigest = '0'.repeat(64); }]) {
    const request = structuredClone(expected); change(request);
    assert.equal(f.query(request).runtime, 'blocked');
  }
  const before = readdirSync(join(f.root, '.scratch/task/attempts'));
  f.call('run', ['--step', 'inspect'], 2);
  assert.deepEqual(readdirSync(join(f.root, '.scratch/task/attempts')), before);
});

test('capability-evidence: every protected byte and environment change invalidates passed', (t) => {
  const f = capabilityFixture(t); f.init(); const run = f.call('run', ['--step', 'inspect']);
  const expected = f.expected();
  for (const file of ['source.txt', '.scratch/recipe.cjs', '.scratch/observation.json', '.scratch/evidence.txt', '.scratch/task/manifest.json', ...['stdout.log', 'stderr.log', 'execution.json'].map(n => `.scratch/task/attempts/${run.attemptId}/${n}`)]) {
    const full = join(f.root, file); const bytes = readFileSync(full);
    writeFileSync(full, file.endsWith('manifest.json') ? JSON.stringify({ ...f.manifest, goal: 'changed' }) : Buffer.concat([bytes, Buffer.from(' changed')]));
    assert.equal(f.query(expected).runtime, 'unknown', file);
    writeFileSync(full, bytes);
    if (!file.endsWith('manifest.json')) { unlinkSync(full); assert.equal(f.query(expected).runtime, 'unknown', `${file} missing`); writeFileSync(full, bytes); }
    assert.equal(f.query(expected).runtime, 'passed', `${file} restored`);
  }
  assert.equal(f.query(expected, { ...process.env, TASK_RECORD_BUSINESS: 'changed' }).runtime, 'unknown');
});

test('capability-evidence: zero exit cannot replace valid current complete observation', (t) => {
  for (const mode of ['missing', 'old-attempt', 'incomplete', 'duplicate', 'missing-evidence', 'wrong-host']) {
    const f = capabilityFixture(t); f.put('.scratch/control.json', { states: ['passed', 'passed'], mode }); f.init();
    const run = f.call('run', ['--step', 'inspect'], 1);
    assert.equal(run.outcome, 'failed', mode);
    assert.equal(f.call('status').done, false, mode);
    assert.equal(f.query().runtime, 'unknown', mode);
  }
});

test('capability-evidence: five states aggregate conservatively and latest nonpassed never falls back', (t) => {
  const f = capabilityFixture(t); f.init();
  const first = f.call('run', ['--step', 'inspect']);
  for (const [states, runtime, exitCode] of [
    [['passed', 'failed'], 'failed', 0], [['unknown', 'blocked'], 'unknown', 0],
    [['blocked', 'not-run'], 'blocked', 0], [['not-run', 'passed'], 'not-run', 0],
    [['failed', 'unknown'], 'failed', 0], [['passed', 'passed'], 'failed', 7],
  ]) {
    unlinkSync(join(f.root, '.scratch/observation.json'));
    f.put('.scratch/control.json', { states, mode: 'normal', exitCode });
    const run = f.call('run', ['--step', 'inspect'], 1);
    assert.equal(run.outcome, 'failed');
    const q = f.query(); assert.equal(q.runtime, runtime, states.join(','));
    assert.equal(q.attemptId, run.attemptId); assert.notEqual(q.attemptId, first.attemptId);
    assert.deepEqual(q.checks.map(c => c.status), states);
  }
  const latest = readdirSync(join(f.root, '.scratch/task/attempts')).at(-1);
  const finished = join(f.root, '.scratch/task/attempts', latest, 'finished.json');
  const bytes = readFileSync(finished); unlinkSync(finished);
  assert.equal(f.query().runtime, 'unknown');
  writeFileSync(finished, bytes);
  f.put(`.scratch/task/attempts/${latest}/stdout.log`, 'changed');
  assert.equal(f.query().runtime, 'unknown');
});

test('capability-evidence: imported local-reference and absent bindings are never promoted', (t) => {
  const f = capabilityFixture(t, true); f.init();
  const a = f.call('start', ['--step', 'inspect']);
  f.call('receipt', ['--attempt', a.attemptId, '--from', f.put('.scratch/receipt.json', { host: 'node', instanceId: 'local', attemptId: a.attemptId, packetDigest: a.packetDigest, receiptPath: 'source.txt' })]);
  f.put('.scratch/evidence.txt', 'external'); f.put('.scratch/observation.json', {});
  f.call('finish', ['--attempt', a.attemptId, '--from', f.put('.scratch/report.json', { outcome: 'passed', checks: f.manifest.steps[0].requirements.map(r => ({ id: r.id, status: 'passed', evidence: ['.scratch/evidence.txt'] })) })]);
  assert.equal(f.call('status').done, true);
  assert.equal(f.query().runtime, 'blocked');
  f.put('.scratch/evidence.txt', 'changed external evidence');
  assert.equal(f.query().runtime, 'unknown');
  const ordinary = fixture(t); ordinary.init(); ordinary.call('run', ['--step', 'inspect']);
  assert.equal(ordinary.call('capability', ['--step', 'inspect', '--from', ordinary.put('.scratch/expected.json', f.expected())]).runtime, 'blocked');
  const abandoned = capabilityFixture(t, true); abandoned.init();
  const started = abandoned.call('start', ['--step', 'inspect']);
  abandoned.call('abandon', ['--attempt', started.attemptId, '--reason', '已停止']);
  assert.equal(abandoned.query().runtime, 'blocked');
});

test('capability-evidence: query is read only, refuses invalid expectations and preserves locks', (t) => {
  const f = capabilityFixture(t); f.init();
  const snapshot = (dir = join(f.root, '.scratch/task')) => readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).map(e => [e.name, e.isDirectory() ? snapshot(join(dir, e.name)) : readFileSync(join(dir, e.name)).toString('base64')]);
  const before = snapshot(); assert.equal(f.query().runtime, 'not-run'); assert.deepEqual(snapshot(), before);
  assert.equal(existsSync(join(f.root, '.scratch/observation.json')), false);
  f.call('capability', ['--step', 'absent', '--from', f.put('.scratch/expected.json', f.expected())], 2);
  f.put('.scratch/task/lock', 'interrupted');
  const locked = snapshot(); assert.equal(f.query().runtime, 'unknown'); assert.deepEqual(snapshot(), locked);
  unlinkSync(join(f.root, '.scratch/task/lock'));
  for (const change of [e => { e.version = 2; }, e => { e.host = {}; }, e => { e.target.extra = true; }, e => { e.recipeDigest = 'BAD'; }, e => { delete e.sourceRef; }, e => { e.extra = 'unknown'; }]) {
    const request = f.expected(); change(request); f.query(request, process.env, 2);
  }
});

test('capability-evidence: optional binding is strict and recipe belongs to readonly inputs', (t) => {
  for (const change of [s => { s.capability.extra = true; }, s => { s.capability.host.extra = true; }, s => { s.capability.target = {}; }, s => { s.kind = 'implement'; }, s => { s.inputs = ['source.txt', '.scratch/control.json']; }, s => { s.outputs = ['.scratch/evidence.txt']; }, s => { s.command.argv = [process.execPath, '-e', '']; }]) {
    const f = capabilityFixture(t); change(f.manifest.steps[0]);
    f.call('init', ['--from', f.put('.scratch/invalid.json', f.manifest)], 2);
  }
});

test('capability-evidence: later source changes invalidate the selected attempt', (t) => {
  const f = capabilityFixture(t);
  f.manifest.steps.push(step('later', { kind: 'implement', dependsOn: ['inspect'], inputs: [], outputs: ['other.txt'], writePaths: ['other.txt'], command: command('require("node:fs").writeFileSync("other.txt", "after")') }));
  f.put('other.txt', 'before'); f.init();
  const run = f.call('run', ['--step', 'inspect']); assert.equal(run.outcome, 'passed');
  const request = f.expected();
  assert.equal(f.query(request).runtime, 'passed');
  const later = f.call('run', ['--step', 'later']); assert.equal(later.outcome, 'passed');
  assert.notEqual(later.after.digest, run.after.digest);
  const status = f.call('status'); assert.equal(status.done, true);
  assert.deepEqual(status.steps.map(item => item.status), ['passed', 'passed']);
  assert.equal(f.query(request).runtime, 'unknown');
});

test('capability-evidence: no-op later step preserves the selected attempt', (t) => {
  const f = capabilityFixture(t);
  f.manifest.steps.push(step('later', { dependsOn: ['inspect'], inputs: ['source.txt'], command: command('console.log("unchanged")') }));
  f.init(); const run = f.call('run', ['--step', 'inspect']); assert.equal(run.outcome, 'passed');
  const request = f.expected();
  assert.equal(f.query(request).runtime, 'passed');
  const later = f.call('run', ['--step', 'later']); assert.equal(later.outcome, 'passed');
  assert.equal(later.after.digest, run.after.digest);
  assert.equal(f.call('status').done, true);
  assert.equal(f.query(request).runtime, 'passed');
});

test('capability-evidence: nonzero execution fails without an observation', (t) => {
  for (const recipe of ['process.exit(7);', "require('node:fs').writeFileSync('.scratch/observation.json', 'invalid'); process.exit(7);"]) {
    const f = capabilityFixture(t); f.put('.scratch/recipe.cjs', recipe); f.init();
    const run = f.call('run', ['--step', 'inspect'], 1);
    assert.equal(run.execution.exitCode, 7); assert.equal(run.execution.signal, null); assert.equal(run.execution.error, null);
    const expected = f.expected(); assert.equal(f.query(expected).runtime, 'failed');
    const wrongScope = structuredClone(expected); wrongScope.sourceRef = 'different-source';
    assert.equal(f.query(wrongScope).runtime, 'blocked');
    if (!recipe.startsWith('process.exit')) {
      const execution = join(f.root, '.scratch/task/attempts', run.attemptId, 'execution.json');
      writeFileSync(execution, 'damaged');
      assert.equal(f.query().runtime, 'unknown');
    }
  }
});

const windowsCancellationObserver = String.raw`import ctypes
from ctypes import wintypes
from datetime import datetime
import json
import os
from pathlib import Path
import subprocess
import sys
import time

c = json.load(sys.stdin)
root, area = Path(c['root']), Path(c['root']) / '.scratch'
outdir = area / 'cancellation-observer'
outdir.mkdir()
k = ctypes.WinDLL('kernel32', use_last_error=True)
for name, args, result in [
    ('OpenProcess', [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD], wintypes.HANDLE),
    ('GetProcessTimes', [wintypes.HANDLE] + [ctypes.POINTER(wintypes.FILETIME)] * 4, wintypes.BOOL),
    ('GetExitCodeProcess', [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)], wintypes.BOOL),
    ('WaitForSingleObject', [wintypes.HANDLE, wintypes.DWORD], wintypes.DWORD),
    ('TerminateProcess', [wintypes.HANDLE, wintypes.UINT], wintypes.BOOL),
    ('CloseHandle', [wintypes.HANDLE], wintypes.BOOL),
]:
    fn = getattr(k, name)
    fn.argtypes, fn.restype = args, result
handles, procs, identities, verified = {}, {}, {}, set()
report = {'mode': c['mode'], 'checks': {}, 'error': None, 'cleanup': {}, 'cleanupActions': []}


def save(name, value):
    with (outdir / name).open('x', encoding='utf-8') as f:
        json.dump(value, f, ensure_ascii=False, indent=2)


def state(role):
    times = [wintypes.FILETIME() for _ in range(4)]
    assert k.GetProcessTimes(handles[role], *[ctypes.byref(x) for x in times])
    code = wintypes.DWORD()
    assert k.GetExitCodeProcess(handles[role], ctypes.byref(code))
    wait = k.WaitForSingleObject(handles[role], 0)
    assert wait in [0, 258]
    numbers = [(x.dwHighDateTime << 32) | x.dwLowDateTime for x in times]
    return {'pid': identities[role]['pid'], 'created100ns': numbers[0], 'exited100ns': numbers[1], 'exitCode': code.value, 'waitResult': wait, 'active': wait == 258}


def spawn(role, argv):
    with (outdir / (role + '.stdout.bin')).open('xb') as out, (outdir / (role + '.stderr.bin')).open('xb') as err:
        proc = subprocess.Popen(argv, cwd=root, stdin=subprocess.DEVNULL, stdout=out, stderr=err)
    procs[role], handles[role] = proc, int(proc._handle)
    identities[role] = {'pid': proc.pid, 'ppid': os.getpid(), 'argv': argv, 'source': 'original-Popen'}
    verified.add(role)
    identities[role]['initial'] = state(role)


def marks(folder):
    p = folder / 'monitor-events.jsonl'
    return [json.loads(line) for line in p.read_bytes().splitlines(keepends=True) if line.endswith(b'\n')] if p.exists() else []


try:
    spawn('sentinel', [c['node'], c['tree'], 'sentinel', c['token'], c['root']])
    spawn('cli', [c['node'], c['cli'], 'run', '--root', c['root'], '--task', '.scratch/task', '--step', 'inspect'])
    roles = ['parent', 'child', 'grandchild', 'sentinel']
    deadline = time.perf_counter() + 25
    while not all((area / (role + '.json')).exists() for role in roles):
        assert state('cli')['active'] and state('sentinel')['active'], '就绪前进程退出'
        assert time.perf_counter() < deadline, '就绪超时，不是有效 RED'
        k.WaitForSingleObject(handles['cli'], 100)
    folders = [p for p in (area / 'task/attempts').iterdir() if p.is_dir()]
    assert len(folders) == 1
    folder = folders[0]
    rows = {role: json.loads((area / (role + '.json')).read_bytes()) for role in roles}
    events = marks(folder)
    mon = next((x for x in events if x['stage'] == 'monitor-ready'), None)
    if mon:
        assert mon['ppid'] == procs['cli'].pid
        identities['monitor'] = {'pid': mon['pid'], 'ppid': mon['ppid'], 'argv': [c['node'], str(folder / 'monitor.cjs'), str(folder / 'cancellation.json'), mon['token']], 'source': 'controlled-monitor-ready'}
    ppids = {'parent': mon['pid'] if mon else procs['cli'].pid, 'child': rows['parent']['pid'], 'grandchild': rows['child']['pid'], 'sentinel': os.getpid()}
    for role, row in rows.items():
        assert row['role'] == role and row['token'] == c['token'] and row['ppid'] == ppids[role]
        assert row['argv'][2:] == [role, c['token'], c['root']]
        assert os.path.normcase(row['argv'][1]) == os.path.normcase(c['tree'])
        if role not in identities:
            identities[role] = {'pid': row['pid'], 'ppid': row['ppid'], 'argv': row['argv'], 'source': 'controlled-tree-ready'}
    for role, identity in identities.items():
        if role not in handles:
            handle = k.OpenProcess(0x100000 | 0x1000 | 1, False, identity['pid'])
            assert handle, ctypes.get_last_error()
            handles[role] = handle
            identity['initial'] = state(role)
    clause = ' OR '.join('ProcessId = ' + str(x['pid']) for x in identities.values())
    if c.get('delayFirstQuery'):
        os.environ['TASK_RECORD_TEST_CIM_DELAY_MARKER'] = str(outdir / 'cim-first-query.marker')
    query_attempts = []
    cim = None
    for attempt in range(1, 3):
        stdout_path = outdir / f'identities.attempt-{attempt}.stdout.bin'
        stderr_path = outdir / f'identities.attempt-{attempt}.stderr.bin'
        try:
            with stdout_path.open('xb') as out, stderr_path.open('xb') as err:
                query = subprocess.run([c['powershell'], '-NoLogo', '-NoProfile', '-NonInteractive', '-File', c['query'], clause], stdin=subprocess.DEVNULL, stdout=out, stderr=err, timeout=25)
        except subprocess.TimeoutExpired as error:
            query_attempts.append({'attempt': attempt, 'timeout': True, 'error': repr(error), 'stdout': str(stdout_path), 'stderr': str(stderr_path)})
            continue
        query_attempts.append({'attempt': attempt, 'timeout': False, 'returncode': query.returncode, 'stdout': str(stdout_path), 'stderr': str(stderr_path)})
        if query.returncode != 0:
            raise RuntimeError(f'PowerShell/CIM 查询第 {attempt} 次退出 {query.returncode}; stderr={stderr_path}')
        cim = json.loads(stdout_path.read_bytes().decode('utf-8-sig'))
        break
    report['queryAttempts'] = query_attempts
    if cim is None:
        raise RuntimeError(f'PowerShell/CIM 查询连续 {len(query_attempts)} 次超时; stdout/stderr 文件见 queryAttempts')
    assert len(cim) == len(identities)
    for role, identity in identities.items():
        actual = next(x for x in cim if x['ProcessId'] == identity['pid'])
        native = state(role)
        assert native['active'] and actual['ParentProcessId'] == identity['ppid']
        assert identity['argv'][1].lower().replace('/', '\\') in actual['CommandLine'].lower().replace('/', '\\')
        assert abs(datetime.fromisoformat(actual['CreationDate']).timestamp() - (native['created100ns'] / 1e7 - 11644473600)) < 0.0001
        identity['cim'] = actual
        verified.add(role)
    save('before.json', {role: state(role) for role in handles})
    if c['mode'] == 'owner-loss':
        assert k.TerminateProcess(handles['cli'], 79)
        assert k.WaitForSingleObject(handles['cli'], 10000) == 0
        save('interrupted-owner.json', state('cli'))
        if mon:
            assert k.WaitForSingleObject(handles['monitor'], 105000) == 0
    else:
        assert k.WaitForSingleObject(handles['cli'], 105000) == 0
    after = {role: state(role) for role in handles}
    save('after.json', after)
    alive = [role for role in ['parent', 'child', 'grandchild'] if after[role]['active']]
    assert not alive, '后代仍活: ' + ','.join(alive)
    assert after['sentinel']['active'], '哨兵被误杀'
    assert all(after[role]['created100ns'] == identities[role]['initial']['created100ns'] for role in after)
    cancellation = json.loads((folder / 'cancellation.json').read_bytes())
    assert cancellation['taskkill']['exitCode'] == 0 and cancellation['taskkill']['error'] is None
    assert cancellation['taskkill']['argv'] == [c['taskkill'], '/PID', str(identities['parent']['pid']), '/T', '/F']
    assert cancellation['reconcile'] and not cancellation['descendantsVerified']
    assert sum(x['stage'] == 'taskkill-before' for x in marks(folder)) == 1
    assert cancellation['ownerLost'] == (c['mode'] == 'owner-loss')
    assert cancellation['timedOut'] == (c['mode'] == 'timeout')
    assert not (folder / 'finished.json').exists()
    if c['mode'] == 'timeout':
        response = json.loads((outdir / 'cli.stdout.bin').read_bytes())
        assert response['outcome'] == 'unknown' and response['reconcile']
    else:
        assert not (folder / 'execution.json').exists()
    report['checks'] = {'threeHeldStopped': True, 'sentinelStillActive': True, 'exactOwnedTarget': True, 'uncertaintyPreserved': True}
except Exception as error:
    report['error'] = repr(error)
finally:
    (area / ('stop-' + c['token'])).write_text('controlled-test-stop', encoding='utf-8')
    if 'cli' in handles and state('cli')['active']:
        k.TerminateProcess(handles['cli'], 80)
        k.WaitForSingleObject(handles['cli'], 10000)
        report['cleanupActions'].append('stop-own-cli')
    for role in ['grandchild', 'child', 'parent', 'sentinel', 'monitor', 'cli']:
        if role not in handles:
            continue
        k.WaitForSingleObject(handles[role], 10000)
        if state(role)['active'] and role in verified:
            k.TerminateProcess(handles[role], 80)
            k.WaitForSingleObject(handles[role], 10000)
            report['cleanupActions'].append('stop-own-' + role)
        report['cleanup'][role] = state(role)
    for proc in procs.values():
        proc.wait(timeout=1)
    save('identities.json', identities)
    save('result.json', report)
    for role, handle in handles.items():
        if role not in procs:
            k.CloseHandle(handle)
    print(json.dumps(report, ensure_ascii=True))
    good = report['error'] is None and not report['cleanupActions'] and all(not row['active'] for row in report['cleanup'].values())
    raise SystemExit(0 if good else 1)
`;
const windowsCancellationTree = String.raw`const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const [role, token, root] = process.argv.slice(2);
if (!['parent', 'child', 'grandchild', 'sentinel'].includes(role) || !/^[a-f0-9]{32}$/.test(token)) process.exit(2);
const area = path.join(root, '.scratch');
const state = { role, token, pid: process.pid, ppid: process.ppid, argv: process.argv, startedAt: new Date().toISOString() };
const emit = event => {
  const row = { ...state, event, recordedAt: new Date().toISOString() };
  fs.appendFileSync(path.join(area, role + '-events.jsonl'), JSON.stringify(row) + '\n');
  fs.writeSync(1, JSON.stringify(row) + '\n');
};
fs.writeFileSync(path.join(area, role + '.json.tmp'), JSON.stringify(state), { flag: 'wx' });
fs.renameSync(path.join(area, role + '.json.tmp'), path.join(area, role + '.json'));
emit('ready');
fs.writeSync(2, JSON.stringify({ role, token, pid: process.pid, event: 'stderr-ready' }) + '\n');
if (role === 'parent' || role === 'child') {
  const next = role === 'parent' ? 'child' : 'grandchild';
  const out = fs.openSync(path.join(root, next + '.stdout.bin'), 'wx');
  const err = fs.openSync(path.join(root, next + '.stderr.bin'), 'wx');
  const child = spawn(process.execPath, [__filename, next, token, root], { detached: true, windowsHide: true, stdio: ['ignore', out, err] });
  child.on('error', error => emit('spawn-error-' + error.code));
  child.unref();
  fs.closeSync(out);
  fs.closeSync(err);
  emit('spawned-' + next + '-' + child.pid);
}
setInterval(() => {
  if (fs.existsSync(path.join(area, 'stop-' + token))) {
    emit('cooperative-stop');
    process.exit(0);
  }
}, 100);
setTimeout(() => { emit('safety-expiry'); process.exit(0); }, 600000);
`;
const windowsCancellationQuery = String.raw`param([string]$Filter)
$ErrorActionPreference = 'Stop'
if ($env:TASK_RECORD_TEST_CIM_DELAY_MARKER -and -not (Test-Path $env:TASK_RECORD_TEST_CIM_DELAY_MARKER)) {
  New-Item -ItemType File -Path $env:TASK_RECORD_TEST_CIM_DELAY_MARKER | Out-Null
  Start-Sleep -Seconds 26
}
$rows = @(Get-CimInstance Win32_Process -Filter $Filter | Select-Object ProcessId, ParentProcessId, @{Name='CreationDate';Expression={$_.CreationDate.ToUniversalTime().ToString('o')}}, CommandLine, ExecutablePath)
ConvertTo-Json -InputObject $rows -Depth 5 -Compress
`;

function windowsCancellationFixture(t, mode, { delayFirstQuery = false } = {}) {
  const f = fixture(t);
  const token = createHash('sha256').update(f.root).digest('hex').slice(0, 32);
  const tree = f.put('.scratch/windows-cancellation-tree.cjs', windowsCancellationTree);
  const query = f.put('.scratch/windows-cancellation-query.ps1', windowsCancellationQuery);
  const cmd = { argv: [process.execPath, tree, 'parent', token, f.root], timeoutMs: mode === 'timeout' ? 60000 : 120000, env: {} };
  const manifest = { ...f.manifest, steps: [step('inspect', { command: cmd })] };
  f.call('init', ['--from', f.put('.scratch/windows-cancellation-input.json', manifest)]);
  const system = join(process.env.SystemRoot ?? 'C:/Windows', 'System32');
  const result = spawnSync('python', ['-I', '-B', '-c', windowsCancellationObserver], {
    cwd: f.root,
    input: JSON.stringify({ mode, root: f.root, node: process.execPath, cli, tree, query, token, delayFirstQuery, powershell: join(system, 'WindowsPowerShell/v1.0/powershell.exe'), taskkill: join(system, 'taskkill.exe') }),
    encoding: 'utf8', timeout: 180000, maxBuffer: 4 * 1024 * 1024,
  });
  assert.equal(result.status, 0, `${mode}: ${result.error?.message ?? ''}\n${result.stdout}\n${result.stderr}`);
  const observed = JSON.parse(result.stdout);
  assert.equal(observed.error, null);
  assert.equal(observed.checks.threeHeldStopped, true);
  assert.equal(observed.checks.sentinelStillActive, true);
  assert.equal(observed.checks.exactOwnedTarget, true);
  assert.equal(observed.checks.uncertaintyPreserved, true);
  assert.deepEqual(observed.cleanupActions, []);
  if (delayFirstQuery) {
    assert.equal(observed.queryAttempts.length, 2);
    assert.equal(observed.queryAttempts[0].timeout, true);
    assert.equal(observed.queryAttempts[1].returncode, 0);
  }
}

test('task-record: Windows 超时取消三代且哨兵存活，未知不闭合', { skip: process.platform !== 'win32', timeout: 240000 }, t => {
  windowsCancellationFixture(t, 'timeout', { delayFirstQuery: true });
});

test('task-record: Windows CLI 中断后独立监护取消三代且不误杀哨兵', { skip: process.platform !== 'win32', timeout: 240000 }, t => {
  windowsCancellationFixture(t, 'owner-loss');
});
