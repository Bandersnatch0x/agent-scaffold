// 本仓自加(不在装配模板内):装配件回检入口。只读,不改目标项目,不自动升级。
// 用法:node scripts/check-assembly.mjs <目标项目路径> [--content]
// 默认只比章节(--content 加上后逐行比内容,槽位按通配)。
// 退码:0 无漂移 / 1 有漂移 / 2 工具自身故障。
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemblyDrift, parseStamp } from './checks/assembly-drift.mjs';
import { contentDrift } from './checks/assembly-content.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['node_modules', '.git', '.scratch', '.agents', 'dist', 'build']);

function mdFiles(root, out = [], depth = 0) {
  if (depth > 3) return out;
  for (const name of readdirSync(root)) {
    if (SKIP.has(name)) continue;
    const abs = join(root, name);
    const st = statSync(abs, { withFileTypes: true });
    if (st.isDirectory()) mdFiles(abs, out, depth + 1);
    else if (name.endsWith('.md')) out.push(abs);
  }
  return out;
}

function templateAt(commit, templatePath) {
  try {
    return execFileSync('git', ['-C', repoRoot, 'show', `${commit}:${templatePath}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

const withContent = process.argv.includes('--content');
const target = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
if (!target || !existsSync(target)) {
  console.error('用法:node scripts/check-assembly.mjs <目标项目路径> [--content]');
  process.exit(2);
}

let drifted = 0;
let stamped = 0;
let faults = 0;
const lines = [];

for (const file of mdFiles(target)) {
  const text = readFileSync(file, 'utf8');
  const stamp = parseStamp(text);
  if (!stamp) continue;
  stamped += 1;
  const shown = relative(target, file).split(sep).join('/');
  const tag = stamp.dirty ? `${stamp.commit}+dirty` : stamp.commit;
  const template = templateAt(stamp.commit, stamp.templatePath);
  if (template === null) {
    // 取不到模板是本工具自己的问题,不是被检对象的漂移;按故障退 2,免得把工具故障说成违规。
    faults += 1;
    lines.push(`FAULT ${shown}`);
    lines.push(`  印章指向 ${stamp.templatePath}@${tag},本仓取不到该提交下的这一件。`);
    continue;
  }
  const result = assemblyDrift(text, template);
  if (result.ok) {
    const note = result.optionalOff.length ? `  (可选段未启用:${result.optionalOff.join('、')})` : '';
    if (!withContent) {
      lines.push(`ok   ${shown}  @${tag}${note}`);
      continue;
    }
    const content = contentDrift(text, template);
    if (content.ok) {
      lines.push(`ok   ${shown}  @${tag}${note}  ${content.message}`);
      continue;
    }
    drifted += 1;
    lines.push(`FAIL ${shown}  @${tag}  (内容)`);
    lines.push(`  ${content.message}`);
    for (const m of content.mismatches.slice(0, 10)) {
      const label = m.kind === 'missing' ? '缺' : m.kind === 'extra' ? '多' : '改';
      lines.push(`  行 ${m.line} ${label}${m.count > 1 ? ` ${m.count} 行` : ''}`);
      lines.push(`    母版: ${m.want}`);
      lines.push(`    装配: ${m.got}`);
    }
    if (content.mismatches.length > 10) lines.push(`  …另有 ${content.mismatches.length - 10} 处未展开`);
    continue;
  }
  drifted += 1;
  lines.push(`FAIL ${shown}  @${tag}`);
  lines.push(...result.message.split('\n').map((line) => `  ${line}`));
}

if (stamped === 0) {
  console.log(`${target} 里没有带印章的装配件,无需回检。`);
  process.exit(0);
}
console.log(lines.join('\n'));
console.log(`\n回检 ${stamped} 件,漂移 ${drifted} 件,故障 ${faults} 件${withContent ? '(章节 + 内容)' : '(仅章节;加 --content 比内容)'}。`);
// 三态:有故障优先报 2,工具自己的问题不能被读成被检对象的问题。
process.exit(faults > 0 ? 2 : drifted === 0 ? 0 : 1);
