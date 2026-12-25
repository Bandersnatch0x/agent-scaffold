// 本仓自加：当前任务接续入口的真实 CLI 回归。
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, unlinkSync, symlinkSync, renameSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = join(REPO, 'scripts', 'session-continuation.mjs');
const RECORDER = join(REPO, 'scripts', 'task-record.mjs');
const FIXTURES = new Set();
function fixtureDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  FIXTURES.add(dir);
  return dir;
}
const makeRoot = () => {
  const root = fixtureDir('session-continuation-');
  mkdirSync(join(root, '.agents', 'work', 'issues'), { recursive: true });
  mkdirSync(join(root, '.scratch'), { recursive: true });
  writeFileSync(join(root, '.gitignore'), '.agents/\n.scratch/\n');
  writeFileSync(join(root, 'README.md'), 'fixture\n');
  for (const args of [['init', '-q'], ['config', 'user.name', 'test'], ['config', 'user.email', 'test@example.invalid'], ['add', '.'], ['commit', '-qm', 'fixture']]) {
    const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
  writeFileSync(join(root, '.agents', 'work', 'issues', '01-current.md'), '# Current\n\n**Status:** open\n\nsourceRef: local:ticket/current\n');
  writeFileSync(join(root, '.agents', 'work', 'report.md'), 'report\n');
  return root;
};
const cleanup = () => { for (const root of FIXTURES) rmSync(root, { recursive: true, force: true }); FIXTURES.clear(); };
process.once('exit', cleanup);
afterEach(cleanup);

function writeTaskManifest(root, task = '.scratch/tasks/current', { command = true, sourceRef = 'local:ticket/current' } = {}) {
  const manifest = {
    version: 1, id: 'current', goal: 'continue current task', sourceRef, mode: 'explore',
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
function check(root, nodeArgs = []) {
  const result = spawnSync(process.execPath, [...nodeArgs, CLI, 'check', '--root', root], {
    encoding: 'utf8', timeout: 10000, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  });
  assert.ifError(result.error);
  assert.ok(result.stdout, result.stderr);
  return { ...result, json: JSON.parse(result.stdout) };
}

test('接续：仅在显式 taskPath 与票据 sourceRef 一致时给出派生下一步', () => {
  const root = makeRoot(); writeTaskManifest(root); receipt(root);
  const result = check(root);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.json.state, 'passed');
  assert.deepEqual(result.json.next, { action: 'run', stepId: 'inspect' });
});

test('接续：单一残留任务不得替代缺少 taskPath 的票据指针', () => {
  const root = makeRoot(); writeTaskManifest(root);
  receipt(root, { taskPath: null });
  const result = check(root);
  assert.equal(result.status, 1); assert.equal(result.json.state, 'unknown'); assert.match(result.json.reason, /taskPath|任务/);
});

test('接续：A 票指针不能接上 B 的任务', () => {
  const root = makeRoot(); writeTaskManifest(root, '.scratch/tasks/current', { sourceRef: 'local:ticket/B' });
  const ticketB = join(root, '.agents/work/issues/02-B.md');
  writeFileSync(ticketB, '# Current B\n\n**Status:** open\n\nsourceRef: local:ticket/B\n');
  const ticketA = join(root, '.agents/work/issues/01-current.md');
  writeFileSync(ticketA, '# Current A\n\n**Status:** open\n\nsourceRef: local:ticket/A\n');
  receipt(root);
  const checked = check(root);
  assert.equal(checked.status, 1); assert.equal(checked.json.state, 'unknown'); assert.match(checked.json.reason, /sourceRef|票据绑定/);
});

for (const statuses of [
  ['pending'], ['OPEN'], ['garbage'], [''], [], ['closed'], ['done'], ['open '],
  ['open', 'garbage'], ['open', 'open'], ['', 'open'], ['open', ''],
]) {
  test(`接续：票据 Status ${JSON.stringify(statuses)} 不得给出执行建议`, () => {
    const root = makeRoot();
    writeTaskManifest(root, undefined, { command: statuses[0] !== 'garbage' });
    const { ticketPath } = receipt(root);
    const lines = statuses.map(value => `**Status:** ${value}`).join('\n');
    writeFileSync(join(root, ticketPath), `# Current\n\n${lines}\n\nsourceRef: local:ticket/current\n`);
    const checked = check(root);
    assert.equal(checked.status, 1, checked.stdout);
    assert.equal(checked.json.state, 'unknown');
    assert.match(checked.json.reason, /Status|状态|票据已关闭/);
    assert.equal(checked.json.next, undefined);
  });
}

test('接续：关闭票或 done 阶段冲突不能返回 run', () => {
  const root = makeRoot(); writeTaskManifest(root); receipt(root);
  const ticket = join(root, '.agents/work/issues/01-current.md'); writeFileSync(ticket, '# Current\n\n**Status:** 已关闭\n\nsourceRef: local:ticket/current\n');
  let checked = check(root);
  assert.equal(checked.status, 1); assert.equal(checked.json.state, 'unknown'); assert.match(checked.json.reason, /票据已关闭/);
  writeFileSync(ticket, '# Current\n\n**Status:** open\n\nsourceRef: local:ticket/current\n'); receipt(root, { phase: 'done' });
  checked = check(root);
  assert.equal(checked.status, 1); assert.equal(checked.json.state, 'unknown'); assert.match(checked.json.reason, /phase=done/);
});

test('接续：Windows 大小写盘符路径有界拒绝', () => {
  const root = makeRoot(); writeTaskManifest(root); receipt(root, { reportPath: `${root[0].toLowerCase()}:${root.slice(2)}\\agents\\work\\report.md` });
  const result = check(root);
  assert.equal(result.status, 1); assert.equal(result.json.state, 'unknown'); assert.match(result.json.reason, /路径无效/);
});

const SENTINEL = 'sentinel:outside-manifest';
// 只在被测 CLI 进程中观察原始读数和解析输入，不改变返回值，也不依赖 CLI 把内容打印出来。
const observeManifest = ['--import', `data:text/javascript,${encodeURIComponent(`
  import fs from 'node:fs';
  import { syncBuiltinESMExports } from 'node:module';
  const exists = fs.existsSync;
  const read = fs.readFileSync;
  const parse = JSON.parse;
  fs.existsSync = file => {
    if (String(file).endsWith('manifest.json')) process.stderr.write(' manifest-probe');
    return exists(file);
  };
  fs.readFileSync = (...args) => {
    const bytes = read(...args);
    if (String(bytes).includes('${SENTINEL}')) process.stderr.write(' sentinel-read');
    return bytes;
  };
  JSON.parse = (input, ...args) => {
    if (String(input).includes('${SENTINEL}')) process.stderr.write(' sentinel-parse');
    return parse(input, ...args);
  };
  syncBuiltinESMExports();
  process.stderr.write('observer-ready');
`)}`];

test('接续：普通 manifest 的读取和解析均能触发哨兵', () => {
  const root = makeRoot();
  writeTaskManifest(root, undefined, { sourceRef: SENTINEL });
  receipt(root);
  const checked = check(root, observeManifest);
  assert.equal(checked.status, 1);
  assert.equal(checked.json.taskSourceRef, SENTINEL);
  assert.match(checked.stderr, /observer-ready/);
  assert.match(checked.stderr, /sentinel-read sentinel-parse/);
});

for (const [label, relative, type] of [
  ['文件', '.scratch/tasks/current/manifest.json', 'file'],
  ['任务目录', '.scratch/tasks/current', 'junction'],
  ['任务祖先', '.scratch/tasks', 'junction'],
]) {
  test(`接续：manifest ${label}为仓外链接时不读取或解析哨兵`, () => {
    const root = makeRoot();
    writeTaskManifest(root, undefined, { sourceRef: SENTINEL });
    receipt(root);
    const link = join(root, relative);
    const target = join(fixtureDir('session-continuation-manifest-outside-'), basename(link));
    renameSync(link, target);
    symlinkSync(target, link, type);
    const checked = check(root, observeManifest);
    assert.equal(checked.status, 1);
    assert.equal(checked.json.state, 'unknown');
    assert.equal(checked.json.next, undefined);
    assert.match(checked.stderr, /observer-ready/);
    assert.doesNotMatch(checked.stderr, /sentinel-read|sentinel-parse/);
    assert.doesNotMatch(checked.stderr, /manifest-probe/);
    assert.match(checked.json.reason, /符号链接/);
    assert.ok(!checked.stdout.includes(SENTINEL));
  });
}

test('接续：manifest 先校验路径并处理错误，再读取已校验的文件', () => {
  const source = readFileSync(CLI, 'utf8');
  const guard = source.indexOf('const manifestFile = readRegular(root, manifestRelative,');
  const reject = source.indexOf('if (manifestFile.error) return');
  const read = source.indexOf('JSON.parse(fs.readFileSync(manifestFile.absolute,');
  assert.ok(guard >= 0 && guard < reject && reject < read, '缺少读取前的 manifest 路径检查');
});

test('接续：receipt 祖先链接在读取前拒绝', () => {
  const root = makeRoot(); writeTaskManifest(root); receipt(root);
  const outside = fixtureDir('continuation-receipt-outside-');
  writeFileSync(join(outside, 'current.json'), readFileSync(join(root, '.agents/continuation/current.json')));
  const continuation = join(root, '.agents/continuation');
  const moved = join(root, '.agents/continuation-original');
  rmSync(moved, { recursive: true, force: true });
  renameSync(continuation, moved);
  symlinkSync(outside, continuation, 'junction');
  const checked = check(root);
  assert.equal(checked.status, 1); assert.equal(checked.json.state, 'unknown'); assert.match(checked.json.reason, /祖先|符号链接|receipt/);
});

test('接续：status.showUntrackedFiles=no 下未跟踪文件仍被识别为 dirty，且只读不回写 index', () => {
  const root = makeRoot(); writeTaskManifest(root); receipt(root);
  writeFileSync(join(root, 'new-untracked.txt'), 'untracked\n');
  spawnSync('git', ['-C', root, 'config', 'status.showUntrackedFiles', 'no'], { encoding: 'utf8' });
  const index = join(root, '.git/index');
  const before = statSync(index);
  const beforeMtime = before.mtimeMs;
  const beforeBytes = readFileSync(index);
  const run = spawnSync(process.execPath, [CLI, 'check', '--root', root], { encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
  const after = statSync(index);
  assert.equal(run.status, 1); assert.match(run.stdout, /dirty worktree/);
  assert.equal(after.mtimeMs, beforeMtime);
  assert.deepEqual(readFileSync(index), beforeBytes);
  const legacy = spawnSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
  assert.equal(legacy.status, 0, legacy.stderr);
  assert.equal(legacy.stdout, '', 'status.showUntrackedFiles=no hides the new file from default status');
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
