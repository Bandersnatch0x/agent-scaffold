// 本仓自加(不在装配模板内):错题本到期提示。只读,不改台账,不替你升级。
// 用法:node scripts/lessons-status.mjs [台账路径]
// 退码恒为 0:它是提示,不是门禁;把提示做成会挂的检查,人就会习惯性忽略它。
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const DEFAULT = join(process.cwd(), '.agents', 'lessons.md');
const THRESHOLD = 3;

const path = process.argv[2] ?? DEFAULT;
if (!existsSync(path)) {
  console.log(`${path} 不存在。错题本落本地面,换机器或新克隆时本来就没有。`);
  process.exit(0);
}

const text = readFileSync(path, 'utf8');
const lines = text.split(/\r?\n/);

// 条目 = 二级标题「候选」与「已升级」之间,以三级标题切块。
const start = lines.findIndex((l) => /^## 候选\s*$/.test(l));
const end = lines.findIndex((l) => /^## 已升级\s*$/.test(l));
if (start < 0 || end < start) {
  console.log('台账结构不认识:找不到「## 候选」与「## 已升级」两节。');
  process.exit(0);
}

const body = lines.slice(start + 1, end);
const entries = [];
let current = null;
for (const line of body) {
  const head = /^###\s+(.+?)\s*$/.exec(line);
  if (head) {
    current = { title: head[1], block: [] };
    entries.push(current);
    continue;
  }
  if (current) current.block.push(line);
}

// 已升级节的条目数,只数到下一个二级标题为止;否则「复核记录」里的项目会被算进来。
const after = lines.slice(end + 1);
const nextSection = after.findIndex((l) => /^## /.test(l));
const promoted = (nextSection < 0 ? after : after.slice(0, nextSection)).filter((l) => /^-\s+/.test(l)).length;

const overdue = [];
for (const entry of entries) {
  const seen = entry.block.join('\n').match(/^Seen[^\n]*?\(([^)]*)\)/m);
  const dates = seen ? new Set(seen[1].match(/\d{4}-\d{2}-\d{2}/g) ?? []) : new Set();
  const days = dates.size;
  // 已标「已升级」的块不参与;正常状态是搬走了,万一没搬干净也不催。
  if (days >= THRESHOLD && !/已升级/.test(entry.block.join('\n'))) {
    overdue.push({ title: entry.title, days, dates: [...dates].sort() });
  }
}

console.log(`错题本:${entries.length} 条候选,${promoted} 条已升级,门槛 ${THRESHOLD} 个不同日子。`);
if (overdue.length === 0) {
  console.log('无到期未升级项。');
  process.exit(0);
}
console.log(`到期未升级:${overdue.length} 条`);
for (const item of overdue) {
  console.log(`  - ${item.title}`);
  console.log(`    天数 ${item.days}:${item.dates.join('、')}`);
}
console.log('\n升级 = 把规则写进 docs/agents/dev-workflow.md 或根 AGENTS.md,再从台账删正文,只在「已升级」留一行指针。');
