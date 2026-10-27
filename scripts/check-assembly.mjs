// 本仓自加(不在装配模板内):装配件回检入口。只读,不改目标项目,不自动升级。
// 用法:node scripts/check-assembly.mjs <目标项目路径>
// 退码:0 无漂移 / 1 有漂移 / 2 工具自身故障。
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemblyDrift, parseStamp } from './checks/assembly-drift.mjs';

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

const target = process.argv[2];
if (!target || !existsSync(target)) {
  console.error('用法:node scripts/check-assembly.mjs <目标项目路径>');
  process.exit(2);
}

let drifted = 0;
let stamped = 0;
const lines = [];

for (const file of mdFiles(target)) {
  const text = readFileSync(file, 'utf8');
  const stamp = parseStamp(text);
  if (!stamp) continue;
  stamped += 1;
  const shown = relative(target, file).split(sep).join('/');
  const template = templateAt(stamp.commit, stamp.templatePath);
  if (template === null) {
    drifted += 1;
    lines.push(`FAIL ${shown}`);
    lines.push(`  印章指向 ${stamp.templatePath}@${stamp.commit},本仓取不到该提交下的这一件。`);
    continue;
  }
  const result = assemblyDrift(text, template);
  if (result.ok) {
    const note = result.optionalOff.length ? `  (可选段未启用:${result.optionalOff.join('、')})` : '';
    lines.push(`ok   ${shown}  @${stamp.commit}${note}`);
    continue;
  }
  drifted += 1;
  lines.push(`FAIL ${shown}  @${stamp.commit}`);
  lines.push(...result.message.split('\n').map((line) => `  ${line}`));
}

if (stamped === 0) {
  console.log(`${target} 里没有带印章的装配件,无需回检。`);
  process.exit(0);
}
console.log(lines.join('\n'));
console.log(`\n回检 ${stamped} 件,漂移 ${drifted} 件。`);
process.exit(drifted === 0 ? 0 : 1);
