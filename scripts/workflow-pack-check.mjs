// 本仓自加:离线只读核验执行包,不安装或执行包内代码。
import { lstatSync, readFileSync, readdirSync, realpathSync, readlinkSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';

const codes = { ready: 0, 'not-installed': 1, missing: 1, conflict: 1, error: 2 };
// stamp_provenance: 印章只判形状、不证内容(语义见 templates/agents/SLOTS.md 印章槽),故不属本件可判定面。
const manual = ['ignore_rules', 'host_discovery', 'dependencies', 'typecheck', 'upstream_selftests', 'runtime_control', 'persistent_operation', 'stamp_provenance'];
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fail = (status, code, target) => { throw Object.assign(new Error(code), { status, detail: { code, path: target } }); };
const inside = (root, target) => { const rel = path.relative(root, target); return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`)); };
function relative(value, status = 'conflict') {
  if (typeof value !== 'string' || !value || /[\\:\x00-\x1f]/.test(value) || path.posix.isAbsolute(value) || value.split('/').some((s) => !s || s === '.' || s === '..' || /[. ]$/.test(s))) fail(status, 'unsafe_path', value);
  return value;
}
function stat(file) {
  try { return lstatSync(file); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}
function bounded(root, rel) {
  relative(rel);
  let file = root;
  const parts = rel.split('/');
  for (const [index, part] of parts.entries()) {
    file = path.join(file, part);
    const info = stat(file);
    if (!info) continue;
    let real;
    try { real = realpathSync(file); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ELOOP') fail('conflict', 'broken_link', rel); throw e; }
    if (!inside(root, real)) fail('conflict', 'path_escape', rel);
    if (index < parts.length - 1 && !lstatSync(real).isDirectory()) fail('conflict', 'parent_not_directory', rel);
  }
  return path.join(root, rel);
}
function json(text, target) {
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); } catch { fail('conflict', 'invalid_json', target); }
}
function metadata() {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const sources = [...readme.matchAll(/^\[workflow-source\]:\s*(\S+)\s*$/gim)];
  const markers = [...readme.matchAll(/<!--\s*workflow-package\s*-->/g)];
  const blocks = [...readme.matchAll(/<!--\s*workflow-package\s*-->\s*```json\s*\r?\n([\s\S]*?)\r?\n```/g)];
  if ([...readme.matchAll(/^\[workflow-source\]:/gim)].length !== 1 || sources.length !== 1 || markers.length !== 1 || blocks.length !== 1) fail('conflict', 'source_not_unique', 'README.md');
  const source = json(blocks[0][1], 'README.md');
  if (!object(source) || typeof source.ref !== 'string' || !/^[a-f0-9]{40}$/.test(source.ref)) fail('conflict', 'source_not_pinned', 'README.md');
  for (const key of ['package', 'entryName']) {
    relative(source[key]);
    if (source[key].includes('/')) fail('conflict', 'unsafe_name', key);
  }
  for (const key of ['subdir', 'router']) relative(source[key]);
  const url = sources[0][1];
  if (!/^https:\/\/[^\s]+$/.test(url)) fail('conflict', 'invalid_source_url', 'README.md');
  return { ...source, url };
}
function check(root, local, source) {
  const packageDir = `${local}/${source.package}`;
  const receiptPath = `${local}/${source.package}-installation.json`;
  const entryPath = `.agents/skills/${source.entryName}/SKILL.md`;
  const discoveryPath = `.agents/skills/${source.package}`;
  const details = [];
  let checkedFiles = 0;
  const add = (status, code, target) => details.push({ status, code, path: target });
  const result = (status) => ({ status: status ?? (details.some((d) => d.status === 'conflict') ? 'conflict' : details.length ? 'missing' : 'ready'), details, checkedFiles, manual });
  for (const rel of [packageDir, receiptPath, entryPath, discoveryPath]) bounded(root, rel);
  const receiptFile = bounded(root, receiptPath);
  if (!stat(receiptFile)) {
    const remnants = [packageDir, `.agents/skills/${source.entryName}`, discoveryPath].filter((rel) => stat(bounded(root, rel)));
    const skillsDir = bounded(root, '.agents/skills');
    if (stat(skillsDir)) for (const name of readdirSync(skillsDir)) {
      const file = path.join(skillsDir, name);
      if (stat(file)?.isSymbolicLink()) {
        const dest = path.resolve(skillsDir, readlinkSync(file));
        if (inside(path.join(root, packageDir), dest) || dest.split(path.sep).join('/').includes(`/${source.package}/skills`)) {
          bounded(root, `.agents/skills/${name}`);
          remnants.push(`.agents/skills/${name}`);
        }
      }
    }
    if (!remnants.length) return result('not-installed');
    add('missing', 'receipt_missing', receiptPath);
    for (const rel of new Set(remnants)) add('missing', 'installation_remnant', rel);
    return result();
  }
  if (!stat(receiptFile).isFile()) fail('conflict', 'receipt_not_file', receiptPath);
  const receipt = json(readFileSync(receiptFile, 'utf8'), receiptPath);
  if (!object(receipt)) fail('conflict', 'receipt_shape', receiptPath);
  if (receipt.schemaVersion !== 1) {
    add('missing', 'receipt_schema_missing', receiptPath);
    add('missing', 'entry_hash_missing', entryPath);
    const entry = stat(bounded(root, entryPath));
    if (!entry) add('missing', 'entry_missing', entryPath);
    else if (entry.isFile() && !readFileSync(bounded(root, entryPath), 'utf8').includes('<!-- scaffold-stamp:')) add('missing', 'entry_stamp_missing', entryPath);
    return result();
  }
  if (receipt.status !== 'complete') add(receipt.status === 'installing' ? 'missing' : 'conflict', 'installation_incomplete', receiptPath);
  if (!object(receipt.source) || Object.entries(source).some(([k, v]) => receipt.source[k] !== v)) add('conflict', 'source_mismatch', receiptPath);
  const exactPath = (actual, expected) => {
    if (actual === undefined) { add('missing', 'path_missing', expected); return; }
    bounded(root, relative(actual));
    if (actual !== expected) fail('conflict', 'path_mismatch', actual);
  };
  exactPath(receipt.packageDir, packageDir);
  const packageRoot = bounded(root, packageDir);
  if (!stat(packageRoot)) add('missing', 'package_missing', packageDir);
  else if (!stat(packageRoot).isDirectory() || realpathSync(packageRoot) !== packageRoot) fail('conflict', 'package_not_directory', packageDir);
  const files = receipt.managedFiles;
  if (!object(files) || !Object.keys(files).length) fail('missing', 'manifest_missing', receiptPath);
  const names = Object.keys(files);
  if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) fail('conflict', 'manifest_duplicate_path', receiptPath);
  for (const name of names) {
    relative(name);
    if (name.split('/').some((s) => s === '.git' || s === 'node_modules')) fail('conflict', 'manifest_unmanaged_path', name);
    const rel = `${packageDir}/${name}`;
    const file = bounded(root, rel);
    const info = stat(file);
    if (!object(files[name]) || !/^[a-f0-9]{64}$/.test(files[name].sha256)) { add('conflict', 'invalid_hash', rel); continue; }
    if (!info) { add('missing', 'file_missing', rel); continue; }
    if (!info.isFile() || realpathSync(file) !== file) { add('conflict', 'file_not_regular', rel); continue; }
    checkedFiles++;
    if (hash(readFileSync(file)) !== files[name].sha256) add('conflict', 'hash_mismatch', rel);
  }
  for (const name of [source.router, 'LICENSE']) if (!Object.hasOwn(files, name)) add('missing', 'required_file_unlisted', `${packageDir}/${name}`);
  const walk = (dir, prefix = '') => {
    for (const name of readdirSync(dir)) {
      const rel = `${prefix}${name}`;
      if (name === 'node_modules') continue;
      if (name === '.git') { add('conflict', 'unmanaged_directory', `${packageDir}/${rel}`); continue; }
      const file = bounded(root, `${packageDir}/${rel}`);
      const info = stat(file);
      if (info.isDirectory()) walk(file, `${rel}/`);
      else if (!Object.hasOwn(files, rel)) add('conflict', 'file_unlisted', `${packageDir}/${rel}`);
    }
  };
  if (stat(packageRoot)?.isDirectory()) walk(packageRoot);
  const skills = names.filter((name) => /^skills\/[^/]+\/SKILL\.md$/.test(name)).map((name) => name.split('/')[1]);
  if (!skills.length) add('missing', 'skills_missing', packageDir);
  const entry = receipt.entry;
  if (!object(entry)) add('missing', 'entry_receipt_missing', entryPath);
  else {
    exactPath(entry.path, entryPath);
    const file = bounded(root, entryPath);
    const info = stat(file);
    if (!/^[a-f0-9]{64}$/.test(entry.sha256)) add('missing', 'entry_hash_missing', entryPath);
    if (!info) add('missing', 'entry_missing', entryPath);
    else if (!info.isFile() || realpathSync(file) !== file) add('conflict', 'entry_not_regular', entryPath);
    else {
      const bytes = readFileSync(file);
      const text = bytes.toString('utf8');
      if (entry.sha256 && hash(bytes) !== entry.sha256) add('conflict', 'entry_hash_mismatch', entryPath);
      const stamps = [...text.matchAll(/<!-- scaffold-stamp: (.*?) -->/g)];
      if (!stamps.length) add('missing', 'entry_stamp_missing', entryPath);
      else if (stamps.length !== 1 || !/^agent-scaffold\/templates\/agents\/workflow-entry\.md@[a-f0-9]{7,40}(?:\+dirty)?$/.test(stamps[0][1])) add('conflict', 'entry_stamp_invalid', entryPath);
      if (/\{\{[^}]+\}\}/.test(text) || !text.includes(`\`${packageDir}/${source.router}\``) || !text.split(/\r?\n/).includes(`name: ${source.entryName}`)) add('conflict', 'entry_content_invalid', entryPath);
    }
  }
  const link = (item, expectedPath, expectedTarget) => {
    if (!object(item)) fail('conflict', 'discovery_shape', discoveryPath);
    exactPath(item.path, expectedPath);
    exactPath(item.target, expectedTarget);
    const file = bounded(root, expectedPath);
    const target = bounded(root, expectedTarget);
    const info = stat(file);
    if (!info || !stat(target)) { add('missing', 'discovery_missing', expectedPath); return; }
    if (!info.isSymbolicLink() || !stat(target).isDirectory() || path.resolve(path.dirname(file), readlinkSync(file)) !== target || realpathSync(file) !== realpathSync(target)) add('conflict', 'discovery_wrong_target', expectedPath);
  };
  const discovery = receipt.discovery;
  if (!object(discovery)) add('missing', 'discovery_receipt_missing', discoveryPath);
  else if (discovery.method === 'directory-junction') link(discovery, discoveryPath, `${packageDir}/skills`);
  else if (discovery.method === 'per-skill-links') {
    if (!Array.isArray(discovery.links) || discovery.links.length !== skills.length) fail('conflict', 'discovery_set_mismatch', discoveryPath);
    const paths = discovery.links.map((item) => item?.path);
    if (new Set(paths).size !== paths.length) fail('conflict', 'discovery_duplicate', discoveryPath);
    for (const skill of skills) {
      const expected = `.agents/skills/${skill}`;
      const item = discovery.links.find((item) => item?.path === expected);
      if (!item) add('missing', 'discovery_missing', expected);
      else link(item, expected, `${packageDir}/skills/${skill}`);
    }
  } else add('conflict', 'discovery_method_unknown', discoveryPath);
  const otherLinks = discovery?.method === 'directory-junction'
    ? skills.map((skill) => ({ path: `.agents/skills/${skill}`, target: `${packageDir}/skills/${skill}` }))
    : [{ path: discoveryPath, target: `${packageDir}/skills` }];
  for (const item of otherLinks) {
    if (stat(bounded(root, item.path))) link(item, item.path, item.target);
  }
  return result();
}

let output;
try {
  const { values } = parseArgs({ options: { root: { type: 'string', default: '.' }, 'local-dir': { type: 'string', default: '.agents' }, 'allow-not-installed': { type: 'boolean', default: false } }, strict: true, allowPositionals: false });
  const root = realpathSync(path.resolve(values.root));
  if (!lstatSync(root).isDirectory()) fail('error', 'root_not_directory', values.root);
  const local = relative(values['local-dir'].replace(/\/$/, ''), 'error');
  output = check(root, local, metadata());
  if (output.status === 'not-installed' && values['allow-not-installed']) output = { ...output, allowedNotInstalled: true };
} catch (e) {
  output = { status: e.status ?? 'error', details: [e.detail ?? { code: e.code ?? 'execution_error', message: e.message }], manual };
}
console.log(JSON.stringify(output));
process.exitCode = output.status === 'not-installed' && output.allowedNotInstalled ? 0 : codes[output.status];
