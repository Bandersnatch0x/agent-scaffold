// 本仓自加：当前任务接续入口的真实 CLI 回归。
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = join(REPO, 'scripts', 'session-continuation.mjs');
const RECORDER = join(REPO, 'scripts', 'task-record.mjs');
const FIXTURES = new Set();
const makeRoot = () => {
  const root = mkdtempSync(join(tmpdir(), 'session-continuation-'));
  FIXTURES.add(root);
  mkdirSync(join(root, '.agents', 'work', 'issues'), { recursive: true });
  mkdirSync(join(root, '.scratch'), { recursive: true });
  writeFileSync(join(root, '.gitignore'), '.agents/\n.scratch/\n');
  writeFileSync(join(root, 'README.md'), 'fixture\n');
  for (const args of [['init', '-q'], ['config', 'user.name', 'test'], ['config', 'user.email', 'test@example.invalid'], ['add', '.'], ['commit', '-qm', 'fixture']]) {
    const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
  writeFileSync(join(root, '.agents', 'work', 'issues', '01-current.md'), '# Current\n\n**Status:** open\n');
  writeFileSync(join(root, '.agents', 'work', 'report.md'), 'report\n');
  return root;
};
const cleanup = () => { for (const root of FIXTURES) rmSync(root, { recursive: true, force: true }); FIXTURES.clear(); };
process.once('exit', cleanup);
beforeEach(cleanup);

function writeTaskManifest(root, task = '.scratch/tasks/current', { command = true } = {}) {
  const manifest = {
    version: 1, id: 'current', goal: 'continue current task', sourceRef: 'local:ticket/current', mode: 'explore',
    steps: [{ id: 'inspect', role: 'worker', kind: 'investigate', dependsOn: [], inputs: ['README.md'], outputs: [], writePaths: [], requirements: [{ id: 'readable', description: 'read the fixture' }],
      ...(command ? { command: { argv: [process.execPath, '-e', 'console.log("ok")'], timeoutMs: 5000, env: {} } } : {}) }],
  };
  const input = join(root, '.scratch', 'manifest.json');
  writeFileSync(input, JSON.stringify(manifest));
  const result = spawnSync(process.execPath, [RECORDER, 'init', '--root', root, '--task', task, '--from', input], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
}
function head(root) { return spawnSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim(); }
function receipt(root, values = {}) {
  const value = { version: 1, taskPath: '.scratch/tasks/current', ticketPath: '.agents/work/issues/01-current.md', reportPath: '.agents/work/report.md', phase: 'implement', owner: 'worker', expectedHead: head(root), ...values };
  mkdirSync(join(root, '.agents', 'continuation'), { recursive: true });
  writeFileSync(join(root, '.agents', 'continuation', 'current.json'), JSON.stringify(value));
  return value;
}
function check(root) {
  const result = spawnSync(process.execPath, [CLI, 'check', '--root', root], { encoding: 'utf8' });
  return { ...result, json: JSON.parse(result.stdout) };
}

test('接续：唯一任务与完整指针给出派生 run 下一步', () => {
  const root = makeRoot(); writeTaskManifest(root); receipt(root);
  const result = check(root);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.json.state, 'passed');
  assert.deepEqual(result.json.next, { action: 'run', stepId: 'inspect' });
});

test('接续：缺失或非法 receipt 明确返回 reconcile', () => {
  const root = makeRoot(); writeTaskManifest(root);
  let result = check(root);
  assert.equal(result.status, 1); assert.equal(result.json.state, 'unknown'); assert.match(result.json.reason, /receipt/);
  receipt(root, { version: 2 });
  result = check(root);
  assert.equal(result.status, 1); assert.equal(result.json.state, 'unknown'); assert.match(result.json.reason, /version|receipt/);
});

test('接续：链接任务、票据或报告缺失不得猜下一步', () => {
  const root = makeRoot(); writeTaskManifest(root); receipt(root); unlinkSync(join(root, '.agents', 'work', 'report.md'));
  const result = check(root);
  assert.equal(result.status, 1); assert.equal(result.json.state, 'unknown'); assert.match(result.json.reason, /report|路径/);
});

test('接续：无 taskPath 且存在多个任务时报告 ambiguous', () => {
  const root = makeRoot(); writeTaskManifest(root, '.scratch/tasks/one'); writeTaskManifest(root, '.scratch/tasks/two');
  receipt(root, { taskPath: null });
  const result = check(root);
  assert.equal(result.status, 1); assert.equal(result.json.state, 'unknown'); assert.match(result.json.reason, /ambiguous|多个/);
});

test('接续：未闭合 attempt 返回 reconcile，不执行命令', () => {
  const root = makeRoot(); writeTaskManifest(root, '.scratch/tasks/current', { command: false }); receipt(root);
  const result = spawnSync(process.execPath, [RECORDER, 'start', '--root', root, '--task', '.scratch/tasks/current', '--step', 'inspect'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const checked = check(root);
  assert.equal(checked.status, 1); assert.equal(checked.json.state, 'unknown'); assert.equal(checked.json.outcome, 'reconcile');
  assert.match(checked.json.reason, /reconcile|未闭合/);
});

test('接续：HEAD 和 dirty worktree 冲突都阻断恢复', () => {
  const root = makeRoot(); writeTaskManifest(root); receipt(root, { expectedHead: 'a'.repeat(40) });
  let result = check(root);
  assert.equal(result.status, 1); assert.match(result.json.reason, /HEAD|head/);
  receipt(root); writeFileSync(join(root, 'README.md'), 'dirty\n');
  result = check(root);
  assert.equal(result.status, 1); assert.match(result.json.reason, /dirty|脏/);
});
