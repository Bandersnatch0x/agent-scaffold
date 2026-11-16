// 本仓自加:本地技能安装器的真实 CLI 回归，仅写临时目录。
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rollback } from '../install-skills.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TEMP = realpathSync(tmpdir());
let root;
let source;
let entry;
let commit;

before(() => {
  root = mkdtempSync(join(TEMP, 'skill-installer-'));
  source = join(root, 'template source with spaces');
  mkdirSync(join(source, 'scripts'), { recursive: true });
  cpSync(join(REPO, 'scripts/install-skills.mjs'), join(source, 'scripts/install-skills.mjs'));
  cpSync(join(REPO, 'skills/setup'), join(source, 'skills/setup'), { recursive: true });
  cpSync(join(REPO, 'templates/stage-skills'), join(source, 'templates/stage-skills'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-b', 'main');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'fixture');
  commit = git('rev-parse', '--short', 'HEAD').trim();
  entry = join(source, 'scripts/install-skills.mjs');
});

after(() => {
  if (root) {
    assert.ok(resolve(root).startsWith(resolve(TEMP) + sep));
    rmSync(root, { recursive: true, force: true });
  }
});

function run(args, options = {}) {
  const result = spawnSync(process.execPath, [entry, ...args], {
    cwd: root, encoding: 'utf8', timeout: 15_000, ...options,
  });
  assert.equal(result.error, undefined);
  return result;
}

function snapshot(directory, relative = '') {
  return readdirSync(join(directory, relative), { withFileTypes: true }).flatMap((item) => {
    const path = join(relative, item.name);
    if (item.isDirectory()) return snapshot(directory, path);
    return [{ path, content: readFileSync(join(directory, path), 'utf8'), modified: statSync(join(directory, path)).mtimeMs }];
  });
}

test('installer:默认目录隔离到测试用户，仅安装 setup 并绑定真实源路径', () => {
  const home = join(root, 'isolated-home');
  mkdirSync(home);
  const result = run([], { env: { ...process.env, HOME: home, USERPROFILE: home } });
  assert.equal(result.status, 0, result.stderr);
  const target = join(home, '.agents', 'skills');
  assert.deepEqual(readdirSync(target), ['setup']);
  const installed = readFileSync(join(target, 'setup/SKILL.md'), 'utf8');
  assert.ok(installed.includes(`Read the template source at \`${source.replaceAll('\\', '/')}\``));
  assert.ok(result.stdout.includes(source));
  assert.ok(result.stdout.includes(target));
  assert.equal(readFileSync(join(source, 'skills/setup/SKILL.md'), 'utf8'), readFileSync(join(REPO, 'skills/setup/SKILL.md'), 'utf8'));
});

test('installer:仓库内 setup 正文不绑定本机路径', () => {
  const text = readFileSync(join(REPO, 'skills/setup/SKILL.md'), 'utf8');
  assert.ok(text.includes('{{template-source}}'));
  assert.ok(!/(?:^|[\s`(])[A-Za-z]:[\\/]/m.test(text));
  assert.ok(!/(?:^|[\s`(])\/(?:home|Users|root|tmp)\//m.test(text));
});

test('installer:可选阶段技能动态发现、复制完整目录并填来源印章', () => {
  const target = join(root, 'stages-target');
  const result = run(['--target', target, '--stages']);
  assert.equal(result.status, 0, result.stderr);
  const names = readdirSync(join(source, 'templates/stage-skills'), { withFileTypes: true })
    .filter((item) => item.isDirectory() && existsSync(join(source, 'templates/stage-skills', item.name, 'SKILL.md')))
    .map((item) => item.name);
  assert.deepEqual(readdirSync(target).sort(), ['setup', ...names].sort());
  for (const name of names) {
    const skill = readFileSync(join(target, name, 'SKILL.md'), 'utf8');
    assert.ok(skill.includes(`@${commit} -->`));
    assert.ok(!skill.includes('{{template-commit}}'));
  }
});

test('installer:同版本复跑不修改任何文件', () => {
  const target = join(root, 'repeat-target');
  assert.equal(run(['--target', target, '--stages']).status, 0);
  const before = snapshot(target);
  const result = run(['--target', target, '--stages']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(snapshot(target), before);
  assert.match(result.stdout, /same/);
});

test('installer:dry-run 不创建目标目录', () => {
  const target = join(root, 'preview-target', 'skills');
  const result = run(['--target', target, '--stages', '--dry-run']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(join(root, 'preview-target')), false);
  assert.match(result.stdout, /dry-run/);
});

test('installer:批内任一阶段冲突时 setup 也不写入', () => {
  const target = join(root, 'conflict-target');
  mkdirSync(join(target, 'build'), { recursive: true });
  writeFileSync(join(target, 'build/SKILL.md'), 'user content\n');
  const before = snapshot(target);
  const result = run(['--target', target, '--stages']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /冲突/);
  assert.equal(existsSync(join(target, 'setup')), false);
  assert.deepEqual(snapshot(target), before);
});

test('installer:已有目录多出文件同样按冲突处理', () => {
  const target = join(root, 'extra-target');
  assert.equal(run(['--target', target]).status, 0);
  writeFileSync(join(target, 'setup/custom.md'), 'retain\n');
  const before = snapshot(target);
  const result = run(['--target', target]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /冲突/);
  assert.deepEqual(snapshot(target), before);
});

test('installer:已有技能链接拒绝写入，不修改链接指向', () => {
  const target = join(root, 'link-target');
  const outside = join(root, 'outside-skill');
  mkdirSync(target);
  mkdirSync(outside);
  writeFileSync(join(outside, 'SKILL.md'), 'outside\n');
  symlinkSync(outside, join(target, 'setup'), process.platform === 'win32' ? 'junction' : 'dir');
  const result = run(['--target', target]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /冲突/);
  assert.equal(readFileSync(join(outside, 'SKILL.md'), 'utf8'), 'outside\n');
});

test('installer:源与目标重叠时拒绝，未知参数不写入', () => {
  const sourceSkill = readFileSync(join(source, 'skills/setup/SKILL.md'), 'utf8');
  for (const target of [source, join(source, 'skills')]) {
    const result = run(['--target', target]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /重叠/);
    assert.equal(readFileSync(join(source, 'skills/setup/SKILL.md'), 'utf8'), sourceSkill);
  }
  for (const args of [['--target'], ['--unknown']]) {
    const result = run(args);
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(join(source, 'setup')), false);
  }
});

test('installer:源路径约定缺失时明确失败且不写入', () => {
  const skillPath = join(source, 'skills/setup/SKILL.md');
  const original = readFileSync(skillPath, 'utf8');
  const target = join(root, 'bad-source-target');
  try {
    writeFileSync(skillPath, original.replace('1. Read the template source at ', '1. Source location is '));
    const result = run(['--target', target]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /源路径/);
    assert.equal(existsSync(target), false);
  } finally {
    writeFileSync(skillPath, original);
  }
});

test('installer:源工作区修改时阶段印章如实带 dirty', () => {
  const extra = join(source, 'changed.txt');
  const target = join(root, 'dirty-target');
  writeFileSync(extra, 'changed\n');
  try {
    const result = run(['--target', target, '--stages']);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(readFileSync(join(target, 'build/SKILL.md'), 'utf8').includes(`@${commit}+dirty -->`));
  } finally {
    rmSync(extra);
  }
});

test('installer:源技能使用 CRLF 时仍只替换源路径句', () => {
  const skillPath = join(source, 'skills/setup/SKILL.md');
  const original = readFileSync(skillPath, 'utf8');
  const target = join(root, 'crlf-target');
  try {
    writeFileSync(skillPath, original.replace(/\r?\n/g, '\r\n'));
    const result = run(['--target', target]);
    assert.equal(result.status, 0, result.stderr);
    const installed = readFileSync(join(target, 'setup/SKILL.md'), 'utf8');
    assert.ok(installed.includes(`Read the template source at \`${source.replaceAll('\\', '/')}\``));
    assert.equal(installed.split('\r\n').length, original.split(/\r?\n/).length);
  } finally {
    writeFileSync(skillPath, original);
  }
});

test('installer:重复源路径约定和带控制字符的目标都拒绝', () => {
  const skillPath = join(source, 'skills/setup/SKILL.md');
  const original = readFileSync(skillPath, 'utf8');
  const target = join(root, 'duplicate-source-target');
  try {
    const clause = original.split(/\r?\n/).find((line) => line.startsWith('1. Read the template source at '));
    writeFileSync(skillPath, `${original}\n${clause}\n`);
    const result = run(['--target', target]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /源路径/);
    assert.equal(existsSync(target), false);
  } finally {
    writeFileSync(skillPath, original);
  }
  assert.notEqual(run(['--target', `${target}\nextra`]).status, 0);
});

test('installer:目标父链接回到源目录时拒绝，不改源', () => {
  const link = join(root, 'source-link');
  symlinkSync(source, link, process.platform === 'win32' ? 'junction' : 'dir');
  const result = run(['--target', join(link, 'nested-target')]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /重叠/);
  assert.equal(existsSync(join(source, 'nested-target')), false);
});

test('installer:help 不访问默认用户目录', () => {
  const home = join(root, 'help-home');
  const result = run(['--help'], { env: { ...process.env, HOME: home, USERPROFILE: home } });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--dry-run/);
  assert.equal(existsSync(home), false);
});

test('installer:不存在盘符快速失败，不死循环', { skip: process.platform !== 'win32' ? '仅 Windows 盘符根可复现' : false }, () => {
  const result = run(['--target', 'Z:\\skills', '--dry-run']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /无法定位现有父目录/);
});

test('installer:展开前导 ~ 到隔离用户目录，拒绝占位符', () => {
  const home = join(root, 'tilde-home');
  mkdirSync(home);
  const expanded = run(['--target', '~/skills', '--dry-run'], { env: { ...process.env, HOME: home, USERPROFILE: home } });
  assert.equal(expanded.status, 0, expanded.stderr);
  assert.match(expanded.stdout, new RegExp(join(home, 'skills').replaceAll('\\', '\\\\')));
  const placeholder = run(['--target', '<skills-directory>']);
  assert.notEqual(placeholder.status, 0);
  assert.match(placeholder.stderr, /控制字符|路径为空/);
});

test('installer:失败回滚只移除本次创建的条目', () => {
  const dir = mkdtempSync(join(TEMP, 'rollback-'));
  const file = join(dir, 'a.txt');
  const nested = join(dir, 'nested');
  writeFileSync(file, 'x');
  mkdirSync(nested);
  const foreign = join(dir, 'foreign.txt');
  writeFileSync(foreign, 'keep\n');
  const kept = rollback([dir, file, nested]);
  assert.deepEqual(kept, [dir]);
  assert.equal(existsSync(file), false);
  assert.equal(existsSync(nested), false);
  assert.equal(readFileSync(foreign, 'utf8'), 'keep\n');
  rmSync(dir, { recursive: true, force: true });
});
