// 本仓自加：普通任务记录的真实命令行回归。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const cli = fileURLToPath(new URL('../task-record.mjs', import.meta.url));
const step = (id = 'inspect', extra = {}) => ({ id, role: 'worker', kind: 'investigate', dependsOn: [], inputs: ['source.txt'], outputs: [], writePaths: [], requirements: [{ id: 'works', description: '检查实际结果' }], ...extra });
const command = (code, timeoutMs = 5000) => ({ argv: [process.execPath, '-e', code], timeoutMs, env: {} });

function fixture(t, steps = [step('inspect', { command: command('console.log("checked")') })]) {
  const root = mkdtempSync(join(tmpdir(), 'task-record-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.scratch'));
  writeFileSync(join(root, '.gitignore'), '.scratch/\n');
  writeFileSync(join(root, 'source.txt'), 'original');
  for (const args of [['init', '-q'], ['add', '.']]) {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 10000 });
    assert.equal(result.status, 0, result.stderr);
  }
  const manifest = { version: 1, id: 'example', goal: '核实任务结果', sourceRef: 'local:ticket', mode: 'explore', steps };
  const put = (name, value) => { const path = join(root, name); mkdirSync(resolve(path, '..'), { recursive: true }); writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value)); return path; };
  const call = (name, args = [], expected = 0, env = process.env) => {
    const result = spawnSync(process.execPath, [cli, name, '--root', root, '--task', '.scratch/task', ...args], { encoding: 'utf8', timeout: 15000, env });
    assert.equal(result.status, expected, `${name}: ${result.stdout}\n${result.stderr}`);
    return JSON.parse(result.stdout);
  };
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
  const invalid = [m => { m.steps = []; }, m => { m.steps[0].inputs = ['../escape']; }, m => { m.steps[0].outputs = ['.scratch/task/fake']; }, m => { m.steps[0].outputs = ['*.txt']; }, m => { m.steps[0].dependsOn = ['inspect']; }, m => { m.steps[0].requirements = []; }];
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
  const add = spawnSync('git', ['add', '-f', '.scratch/task/leaked.txt'], { cwd: tracked.root, encoding: 'utf8', timeout: 10000 });
  assert.equal(add.status, 0, add.stderr);
  tracked.call('start', ['--step', 'inspect'], 2);
  assert.equal(tracked.call('status').done, false);
});

test('task-record: 中文和空格任务目录可完成真实运行', { timeout: 60000 }, (t) => {
  const f = fixture(t);
  f.put('.gitignore', '.scratch/\n记录 空格/\n');
  const input = f.put('.scratch/input.json', f.manifest);
  for (const [name, args] of [['init', ['--from', input]], ['run', ['--step', 'inspect']], ['status', []]]) {
    const result = spawnSync(process.execPath, [cli, name, '--root', f.root, '--task', '记录 空格', ...args], { encoding: 'utf8', timeout: 15000 });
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
