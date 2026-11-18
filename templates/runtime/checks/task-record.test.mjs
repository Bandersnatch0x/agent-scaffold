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
