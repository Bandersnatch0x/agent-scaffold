// 本仓自加:真实 CLI 的离线行为与零写入验证。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, symlinkSync, unlinkSync, rmSync, readdirSync, lstatSync, readlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const cli = fileURLToPath(new URL('../workflow-pack-check.mjs', import.meta.url));
const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
const source = { ...JSON.parse(readme.match(/<!-- workflow-package -->\s*```json\s*([\s\S]*?)```/)[1]), url: readme.match(/^\[workflow-source\]:\s*(\S+)/m)[1] };
const hash = (s) => createHash('sha256').update(s).digest('hex');
const write = (file, value) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, value); };
function fixture(t, { local = '.agents', installed = true, perSkill = false } = {}) {
  const base = mkdtempSync(path.join(tmpdir(), 'workflow-pack-check-'));
  t.after(() => {
    assert.equal(path.dirname(base), path.resolve(tmpdir()));
    assert.ok(path.basename(base).startsWith('workflow-pack-check-'));
    rmSync(base, { recursive: true, force: true });
  });
  const root = path.join(base, 'target');
  const origin = path.join(base, 'source');
  mkdirSync(root); mkdirSync(path.join(origin, 'scripts'), { recursive: true });
  copyFileSync(cli, path.join(origin, 'scripts/workflow-pack-check.mjs'));
  write(path.join(origin, 'README.md'), readme);
  const packageDir = `${local}/${source.package}`;
  const entryPath = `.agents/skills/${source.entryName}/SKILL.md`;
  const receiptPath = `${local}/${source.package}-installation.json`;
  const managedFiles = {};
  const files = { LICENSE: 'license\n', [source.router]: '---\nname: router\n---\n', 'docs/guide.md': 'guide\n' };
  const entry = `---\nname: ${source.entryName}\n---\n<!-- scaffold-stamp: agent-scaffold/templates/agents/workflow-entry.md@abcdef1 -->\nRead \`${packageDir}/${source.router}\`.\n`;
  const discovery = perSkill ? { method: 'per-skill-links', links: [{ path: `.agents/skills/${source.router.split('/')[1]}`, target: `${packageDir}/skills/${source.router.split('/')[1]}` }] } : { method: 'directory-junction', path: `.agents/skills/${source.package}`, target: `${packageDir}/skills` };
  const receipt = { schemaVersion: 1, status: 'complete', source, packageDir, managedFiles, entry: { path: entryPath, sha256: hash(entry) }, discovery };
  const save = () => write(path.join(root, receiptPath), JSON.stringify(receipt));
  if (installed) {
    for (const [name, text] of Object.entries(files)) { write(path.join(root, packageDir, name), text); managedFiles[name] = { sha256: hash(text) }; }
    write(path.join(root, entryPath), entry);
    for (const item of perSkill ? discovery.links : [discovery]) symlinkSync(path.join(root, item.target), path.join(root, item.path), 'junction');
    save();
  }
  return { base, root, origin, local, packageDir, entryPath, receiptPath, receipt, save };
}
function invoke(f, args = [], script = path.join(f.origin, 'scripts/workflow-pack-check.mjs')) {
  const p = spawnSync(process.execPath, [script, '--root', f.root, '--local-dir', f.local, ...args], { encoding: 'utf8', timeout: 10000, env: { ...process.env, PATH: '' } });
  assert.equal(p.error, undefined);
  assert.equal(p.stderr, '');
  return { exit: p.status, value: JSON.parse(p.stdout) };
}
function expect(f, status, code, args) {
  const result = invoke(f, args);
  assert.equal(result.value.status, status, JSON.stringify(result));
  assert.equal(result.exit, { ready: 0, 'not-installed': args?.includes('--allow-not-installed') ? 0 : 1, missing: 1, conflict: 1, error: 2 }[status]);
  if (code) assert.ok(result.value.details.some((d) => d.code === code), JSON.stringify(result));
  return result.value;
}
function snapshot(dir) {
  const result = {};
  const visit = (folder) => {
    for (const name of readdirSync(folder)) {
      const file = path.join(folder, name), s = lstatSync(file), key = path.relative(dir, file);
      result[key] = [s.mtimeMs, s.mode, s.isSymbolicLink() ? readlinkSync(file) : s.isFile() ? hash(readFileSync(file)) : 'directory'];
      if (s.isDirectory()) visit(file);
    }
  };
  visit(dir); return result;
}

test('核验:完整目录链接与自定义本地面均就绪,复跑零写入', (t) => {
  const f = fixture(t, { local: 'private/process' });
  write(path.join(f.root, 'README.md'), 'wrong target metadata');
  const before = snapshot(f.root);
  for (let n = 0; n < 2; n++) {
    const value = expect(f, 'ready');
    assert.equal(value.checkedFiles, 3);
    assert.deepEqual(value.details, []);
    assert.ok(value.manual.includes('host_discovery'));
  }
  assert.deepEqual(snapshot(f.root), before);
});
test('核验:逐技能链接核验实际目标', (t) => expect(fixture(t, { perSkill: true }), 'ready'));
test('核验:无回执无相关残留才判未装配', (t) => {
  const f = fixture(t, { installed: false });
  write(path.join(f.root, '.agents/skills/team/SKILL.md'), 'team');
  expect(f, 'not-installed');
});
test('核验:允许未安装时明确选择非阻断状态', (t) => {
  const f = fixture(t, { installed: false });
  const value = expect(f, 'not-installed', undefined, ['--allow-not-installed']);
  assert.equal(value.allowedNotInstalled, true);
});
for (const remnant of ['package', 'entry', 'link', 'per-skill']) test(`核验:缺回执但残留 ${remnant} 不算未装配`, (t) => {
  const f = fixture(t, { installed: false });
  const target = path.join(f.root, f.packageDir, 'skills');
  if (remnant === 'package') mkdirSync(target, { recursive: true });
  if (remnant === 'entry') write(path.join(f.root, f.entryPath), 'entry');
  if (remnant === 'link' || remnant === 'per-skill') {
    mkdirSync(path.join(f.root, '.agents/skills'), { recursive: true });
    symlinkSync(target, path.join(f.root, '.agents/skills', remnant === 'link' ? source.package : 'old-skill'), 'junction');
  }
  const p = invoke(f);
  assert.equal(p.exit, 1);
  assert.ok(['missing', 'conflict'].includes(p.value.status));
});
const cases = [
  ['改动原版字节', (f) => write(path.join(f.root, f.packageDir, 'LICENSE'), 'changed'), 'conflict', 'hash_mismatch'],
  ['删除原版文件', (f) => unlinkSync(path.join(f.root, f.packageDir, 'LICENSE')), 'missing', 'file_missing'],
  ['遗漏清单中的现有文件', (f) => { delete f.receipt.managedFiles['docs/guide.md']; f.save(); }, 'conflict', 'file_unlisted'],
  ['遗漏 router', (f) => { delete f.receipt.managedFiles[source.router]; unlinkSync(path.join(f.root, f.packageDir, source.router)); f.save(); }, 'missing', 'required_file_unlisted'],
  ['缺入口', (f) => unlinkSync(path.join(f.root, f.entryPath)), 'missing', 'entry_missing'],
  ['入口哈希不符', (f) => write(path.join(f.root, f.entryPath), 'tampered'), 'conflict', 'entry_hash_mismatch'],
  ['入口无印章', (f) => { const text = `name: ${source.entryName}\n\`${f.packageDir}/${source.router}\``; write(path.join(f.root, f.entryPath), text); f.receipt.entry.sha256 = hash(text); f.save(); }, 'missing', 'entry_stamp_missing'],
  ['入口错印章', (f) => { const p = path.join(f.root, f.entryPath); const text = readFileSync(p, 'utf8').replace('abcdef1', 'branch'); write(p, text); f.receipt.entry.sha256 = hash(text); f.save(); }, 'conflict', 'entry_stamp_invalid'],
  ['入口指错 router', (f) => { const p = path.join(f.root, f.entryPath); const text = readFileSync(p, 'utf8').replace(f.packageDir, 'elsewhere'); write(p, text); f.receipt.entry.sha256 = hash(text); f.save(); }, 'conflict', 'entry_content_invalid'],
  ['缺入口哈希', (f) => { delete f.receipt.entry.sha256; f.save(); }, 'missing', 'entry_hash_missing'],
  ['来源不同', (f) => { f.receipt.source = { ...source, ref: 'a'.repeat(40) }; f.save(); }, 'conflict', 'source_mismatch'],
  ['未完成回执', (f) => { f.receipt.status = 'installing'; f.save(); }, 'missing', 'installation_incomplete'],
  ['未知回执状态', (f) => { f.receipt.status = 'ready'; f.save(); }, 'conflict', 'installation_incomplete'],
  ['旧回执不隐式升级', (f) => write(path.join(f.root, f.receiptPath), JSON.stringify({ repository: source.url, commit: source.ref, files: [] })), 'missing', 'receipt_schema_missing'],
  ['坏 JSON', (f) => write(path.join(f.root, f.receiptPath), '{bad'), 'conflict', 'invalid_json'],
  ['空清单', (f) => { f.receipt.managedFiles = {}; f.save(); }, 'missing', 'manifest_missing'],
  ['坏哈希', (f) => { f.receipt.managedFiles.LICENSE.sha256 = 'x'; f.save(); }, 'conflict', 'invalid_hash'],
  ['路径大小写重复', (f) => { f.receipt.managedFiles.license = f.receipt.managedFiles.LICENSE; f.save(); }, 'conflict', 'manifest_duplicate_path'],
  ['丢失发现链接', (f) => unlinkSync(path.join(f.root, f.receipt.discovery.path)), 'missing', 'discovery_missing'],
  ['发现指向错误目录', (f) => { const p = path.join(f.root, f.receipt.discovery.path); unlinkSync(p); symlinkSync(path.join(f.root, f.packageDir), p, 'junction'); }, 'conflict', 'discovery_wrong_target'],
  ['发现目录是副本而非链接', (f) => { const p = path.join(f.root, f.receipt.discovery.path); unlinkSync(p); mkdirSync(p); }, 'conflict', 'discovery_wrong_target'],
  ['回执发现目标也不能自选', (f) => { f.receipt.discovery.target = f.packageDir; f.save(); }, 'conflict', 'path_mismatch'],
  ['回执包路径不允许绝对路径', (f) => { f.receipt.packageDir = f.root; f.save(); }, 'conflict', 'unsafe_path'],
  ['回执入口穿越', (f) => { f.receipt.entry.path = '../entry'; f.save(); }, 'conflict', 'unsafe_path'],
  ['清单父目录穿越', (f) => { f.receipt.managedFiles['../secret'] = { sha256: hash('') }; f.save(); }, 'conflict', 'unsafe_path'],
  ['清单 Windows 绝对路径', (f) => { f.receipt.managedFiles['C:/secret'] = { sha256: hash('') }; f.save(); }, 'conflict', 'unsafe_path'],
];
for (const [name, mutate, status, code] of cases) test(`核验:${name}`, (t) => {
  const f = fixture(t); mutate(f); const before = snapshot(f.root); expect(f, status, code); assert.deepEqual(snapshot(f.root), before);
});
for (const value of ['../outside', '/absolute', 'C:/outside', 'C:outside', '\\\\server\\share', 'nested/../escape', 'bad\\path', '.']) test(`核验:拒绝本地面 ${value}`, (t) => {
  const f = fixture(t, { installed: false }); expect(f, 'error', 'unsafe_path', ['--local-dir', value]);
});
test('核验:父目录链接逃逸在未装配时也被拒绝', (t) => {
  const f = fixture(t, { installed: false });
  const outside = path.join(f.base, 'outside'); mkdirSync(outside);
  symlinkSync(outside, path.join(f.root, '.agents'), 'junction');
  expect(f, 'conflict', 'path_escape');
});
test('核验:清单文件的父目录逃逸', (t) => {
  const f = fixture(t);
  const outside = path.join(f.base, 'outside'); mkdirSync(outside); write(path.join(outside, 'secret'), 'secret');
  symlinkSync(outside, path.join(f.root, f.packageDir, 'escape'), 'junction');
  f.receipt.managedFiles['escape/secret'] = { sha256: hash('secret') }; f.save();
  expect(f, 'conflict', 'path_escape');
});
for (const [name, mutate, code] of [
  ['重复来源', (s) => `${s}\n[workflow-source]: ${source.url}\n`, 'source_not_unique'],
  ['重复元数据', (s) => s + s.slice(s.indexOf('<!-- workflow-package -->')), 'source_not_unique'],
  ['非固定提交', (s) => s.replace(source.ref, 'main'), 'source_not_pinned'],
  ['元数据路径穿越', (s) => s.replace(`"subdir": "${source.subdir}"`, '"subdir": "../escape"'), 'unsafe_path'],
]) test(`核验:脚本来源 ${name}`, (t) => {
  const f = fixture(t, { installed: false }); write(path.join(f.origin, 'README.md'), mutate(readme)); expect(f, 'conflict', code);
});
test('核验:未知参数及不存在根目录为自身故障', (t) => {
  const f = fixture(t, { installed: false }); expect(f, 'error', undefined, ['--unknown']); expect(f, 'error', 'ENOENT', ['--root', path.join(f.base, 'absent')]);
});
test('核验:逐技能回执不接受重复或遗漏', (t) => {
  const f = fixture(t, { perSkill: true }); f.receipt.discovery.links = []; f.save(); expect(f, 'conflict', 'discovery_set_mismatch');
});

test('核验:父目录被文件占用为冲突而非执行故障', (t) => {
  const f = fixture(t, { installed: false }); write(path.join(f.root, '.agents'), 'occupied'); expect(f, 'conflict', 'parent_not_directory');
});

test('核验:固定提交必须是字符串,不能靠类型转换通过', (t) => {
  const f = fixture(t, { installed: false });
  write(path.join(f.origin, 'README.md'), readme.replace(`"${source.ref}"`, `["${source.ref}"]`));
  expect(f, 'conflict', 'source_not_pinned');
});
test('核验:来源引用大小写变体也属于重复定义', (t) => {
  const f = fixture(t, { installed: false });
  write(path.join(f.origin, 'README.md'), `${readme}\n[Workflow-Source]: ${source.url}\n`);
  expect(f, 'conflict', 'source_not_unique');
});
for (const perSkill of [true, false]) test(`核验:未被回执选中的同包发现入口也不能错链 ${perSkill}`, (t) => {
  const f = fixture(t, { perSkill });
  const extraPath = perSkill ? `.agents/skills/${source.package}` : `.agents/skills/${source.router.split('/')[1]}`;
  const rogue = path.join(f.root, 'rogue-skills');
  write(path.join(rogue, 'rogue/SKILL.md'), 'rogue');
  symlinkSync(rogue, path.join(f.root, extraPath), 'junction');
  expect(f, 'conflict', 'discovery_wrong_target');
});
test('核验:忽略规则明确列为人工项,不从回执推断', (t) => {
  const value = expect(fixture(t), 'ready');
  assert.ok(value.manual.includes('ignore_rules'));
});
