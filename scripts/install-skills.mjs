#!/usr/bin/env node
// 本仓自加:将技能复制到用户选择的目录，不覆盖已有内容。
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SOURCE = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const SOURCE_LINE = /^1\. Read the template source at `[^`\r\n]+`\. If it is missing, stop and tell the user to clone it\. Do not fetch it for the user\.$/gm;
const HELP = [
  '用法: node scripts/install-skills.mjs [--target <技能目录>] [--stages] [--dry-run]',
  '默认复制 setup 到用户 .agents/skills；--stages 同时复制全部阶段技能。',
  '--target 指定技能父目录；--dry-run 只显示计划，不创建目录或文件。',
  '同内容为 same；不同内容或已有技能链接为 conflict，整批停止，不覆盖。',
  '复制结果不会自动跟随源更新；升级有冲突时须先人工检查已有内容。',
  '安装只证明文件就位，需在新宿主会话检查发现，再调用 /setup agents。',
].join('\n');

function stat(path) {
  try { return lstatSync(path); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// 失败回滚只删本次创建的条目;非空目录(含外来文件)保留并上报,交给人工检查。
export function rollback(created) {
  const kept = [];
  for (const path of [...created].reverse()) {
    try {
      if (stat(path)?.isDirectory()) rmdirSync(path);
      else rmSync(path, { force: true });
    } catch {
      kept.push(path);
    }
  }
  return kept;
}

function validPath(value) {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f\x7f`<>]/.test(value)) throw new Error('路径为空或包含控制字符');
  const expanded = value === '~' || value.startsWith('~/') || value.startsWith('~\\')
    ? join(homedir(), value.slice(2))
    : value;
  return resolve(expanded);
}

function options(args) {
  const result = { target: join(homedir(), '.agents', 'skills'), stages: false, dryRun: false };
  const seen = new Set();
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (seen.has(arg)) throw new Error(`参数重复: ${arg}`);
    seen.add(arg);
    if (arg === '--stages') result.stages = true;
    else if (arg === '--dry-run') result.dryRun = true;
    else if (arg === '--target' && args[i + 1] && !args[i + 1].startsWith('--')) result.target = args[++i];
    else throw new Error(`未知或缺值参数: ${arg}\n${HELP}`);
  }
  result.target = validPath(result.target);
  return result;
}

function physicalTarget(path) {
  const suffix = [];
  let parent = path;
  while (!stat(parent)) {
    const next = dirname(parent);
    if (next === parent) throw new Error(`目标路径不存在且无法定位现有父目录: ${parent}`);
    suffix.unshift(basename(parent));
    parent = next;
  }
  const canonical = realpathSync(parent);
  if (!lstatSync(canonical).isDirectory()) throw new Error(`目标父路径不是目录: ${parent}`);
  return join(canonical, ...suffix);
}

function contains(parent, child) {
  const rel = relative(parent, child);
  return !rel || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`));
}

function entries(directory, prefix = '') {
  const state = lstatSync(directory);
  if (!state.isDirectory() || state.isSymbolicLink()) throw new Error(`只接受普通目录: ${directory}`);
  return readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((item) => {
    const path = join(directory, item.name);
    const rel = join(prefix, item.name);
    const info = lstatSync(path);
    if (info.isSymbolicLink()) throw new Error(`目录内存在链接: ${path}`);
    if (info.isDirectory()) return [{ path: rel, directory: true }, ...entries(path, rel)];
    if (!info.isFile()) throw new Error(`目录内存在不支持的文件: ${path}`);
    return [{ path: rel, content: readFileSync(path), mode: info.mode }];
  });
}

function sourceVersion() {
  const git = (...args) => execFileSync('git', ['-C', SOURCE, ...args], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  return `${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain') ? '+dirty' : ''}`;
}

function expectedFiles(name, source, version) {
  const files = entries(source);
  const skill = files.find((item) => item.path === 'SKILL.md');
  if (!skill?.content) throw new Error(`缺少技能入口: ${source}`);
  let text = skill.content.toString('utf8');
  if (name === 'setup') {
    if ([...text.matchAll(SOURCE_LINE)].length !== 1) throw new Error('setup 源路径约定必须恰好出现一次');
    text = text.replace(SOURCE_LINE, () => `1. Read the template source at \`${SOURCE.replaceAll('\\', '/')}\`. If it is missing, stop and tell the user to clone it. Do not fetch it for the user.`);
  } else {
    if (text.split('{{template-commit}}').length !== 2) throw new Error(`阶段技能来源印章必须恰好出现一次: ${name}`);
    text = text.replace('{{template-commit}}', version);
  }
  skill.content = Buffer.from(text);
  return files;
}

function disposition(destination, expected) {
  const state = stat(destination);
  if (!state) return { status: 'new' };
  if (state.isSymbolicLink()) return { status: 'conflict', reason: '已有技能是链接；请只移除链接本身，不要删除其指向的目标' };
  if (!state.isDirectory()) return { status: 'conflict', reason: '已有目标不是普通技能目录' };
  let actual;
  try { actual = entries(destination); }
  catch (error) { return { status: 'conflict', reason: error.message }; }
  const same = actual.length === expected.length && expected.every((item, i) =>
    item.path === actual[i].path && Boolean(item.directory) === Boolean(actual[i].directory)
    && (item.directory || item.content.equals(actual[i].content)));
  return same ? { status: 'same' } : { status: 'conflict', reason: '已有文件集合或内容不同' };
}

function main(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) { console.log(HELP); return 0; }
  const selected = options(args);
  validPath(SOURCE);
  const target = physicalTarget(selected.target);
  if (contains(SOURCE, target) || contains(target, SOURCE)) throw new Error('源与目标目录不能重叠');
  const version = sourceVersion();
  const sources = [{ name: 'setup', source: join(SOURCE, 'skills', 'setup') }];
  if (selected.stages) {
    const stageRoot = join(SOURCE, 'templates', 'stage-skills');
    const names = readdirSync(stageRoot, { withFileTypes: true }).filter((item) =>
      item.isDirectory() && stat(join(stageRoot, item.name, 'SKILL.md'))?.isFile()).map((item) => item.name).sort();
    if (!names.length) throw new Error('没有发现阶段技能');
    for (const name of names) sources.push({ name, source: join(stageRoot, name) });
  }
  const plan = sources.map(({ name, source }) => {
    const destination = join(target, name);
    const files = expectedFiles(name, source, version);
    return { name, destination, files, ...disposition(destination, files) };
  });
  console.log(`源: ${SOURCE} @ ${version}\n目标: ${target}`);
  for (const item of plan) console.log(`${item.status} ${item.destination}${item.reason ? ` (${item.reason})` : ''}`);
  if (plan.some((item) => item.status === 'conflict')) throw new Error('存在冲突，本批未写入任何文件');
  if (selected.dryRun) { console.log('dry-run: 未写入任何文件'); return 0; }
  const created = [];
  try {
    for (const item of plan.filter((entry) => entry.status === 'new')) {
      if (!stat(target)) { mkdirSync(target, { recursive: true }); created.unshift(target); }
      mkdirSync(item.destination);
      created.push(item.destination);
      for (const file of item.files) {
        const destination = join(item.destination, file.path);
        if (file.directory) mkdirSync(destination);
        else writeFileSync(destination, file.content, { flag: 'wx', mode: file.mode });
        created.push(destination);
      }
    }
  } catch (error) {
    const kept = rollback(created);
    const note = kept.length ? `\n以下路径未能安全回滚，请手工检查:\n${kept.join('\n')}` : '';
    throw new Error(`安装中止: ${error.message}\n已回滚 ${created.length - kept.length} 个本次创建的路径${note}`);
  }
  console.log(`安装完成: ${plan.filter((item) => item.status === 'new').length} 项新增，${plan.filter((item) => item.status === 'same').length} 项相同。请在新会话检查技能发现。`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
