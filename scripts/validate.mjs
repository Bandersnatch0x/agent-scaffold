#!/usr/bin/env node
/**
 * agent-scaffold 模板门禁校验器(票 #15)
 *
 * 用法:node scripts/validate.mjs
 * 退出码:0 = 全绿;1 = 存在失败;2 = 校验器自身故障(模板缺失、词根表损坏等)。
 * 失败输出:每条一行 `<file>:<line或槽名> <判定类> <说明>`,末尾汇总 `N checks, M failures`。
 *
 * 校验面三分(依据两张 SLOTS 表与 plugin README 的自述,勿凭空增删):
 * - 「使用面」= 会被装配/通替消费的模板正文:agents 四装配件 + skill 两变体 +
 *   GRADUATION 手册 + plugin 三份 JSON。两张登记表自身(templates/SLOTS.md、
 *   templates/agents/SLOTS.md)与 templates/plugin/README.md 是说明文档——其中出现的
 *   {{槽位}}、可选段标记、印章行均为语法示例,不算使用,故排除在使用面之外。
 * - 「归属」:templates/agents/** 的槽位对 #9 表(templates/agents/SLOTS.md)核对;
 *   templates/skill/** 与 templates/plugin/** 对 #10 表(templates/SLOTS.md)核对。
 *   GRADUATION.md 虽是操作手册(自述不带印章),但其 {{skill-name}} {{bucket}} 等
 *   通替记号已在 #10 表登记,故仍算槽位使用面。
 * - 「印章面」:#9 表自述"本表为登记表而非装配件,不带印章槽";#10 表自述
 *   "JSON 清单无注释语法……印章不入 JSON";GRADUATION.md 文首自述"不带印章槽";
 *   plugin README 自述"不随装配复制"。故印章必检面 = agents 四件 + skill 两变体,
 *   其余七件豁免。
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SCRIPT_DIR, '..');
const TPL_DIR = join(ROOT, 'templates');

// ---------- 面的登记(新增模板文件时,先在此归类,再改模板) ----------

const REG9 = 'templates/agents/SLOTS.md';   // 票 #9 登记表:agents 资产
const REG10 = 'templates/SLOTS.md';         // 票 #10 登记表:skill / plugin 骨架

// 非使用面:登记表自身 + 使用说明(其中的槽位/标记/印章都是语法示例)
const NON_USAGE = new Set([REG9, REG10, 'templates/plugin/README.md']);

// 印章必检面:四件 agents 装配件 + skill 两变体(印章行路径必须与自身一致)
const STAMP_REQUIRED = new Set([
  'templates/agents/AGENTS.md',
  'templates/agents/CLAUDE.md',
  'templates/agents/dev-workflow.md',
  'templates/agents/issue-tracker.md',
  'templates/skill/SKILL.md',
  'templates/skill/SKILL.command.md',
]);

// 印章豁免面(豁免依据见文首注释;JSON 无注释语法,登记表/手册/README 自述无印章)
const STAMP_EXEMPT = new Set([
  REG9,
  REG10,
  'templates/plugin/README.md',
  'templates/skill/GRADUATION.md',
  'templates/plugin/.claude-plugin/plugin.json',
  'templates/plugin/.claude-plugin/marketplace.json',
  'templates/plugin/.qoder-plugin/plugin.json',
]);

// AGENTS.md 体量预算:Codex 对 AGENTS.md 的全文注入上限为 32KiB(超限截断);
// 模板本体取半额 16KiB,给装配填槽与目标项目后续自增留富余。
const AGENTS_BUDGET_BYTES = 16 * 1024;
const AGENTS_FILE = 'templates/agents/AGENTS.md';

// 外部名允许清单:产品运行必需的环境事实,按钦定形态整段放行(不在词根表打洞)。
// 命中区间若完全落在下列任一模式的匹配区间内,则不算违规。
const ALLOW_RES = [
  /CLAUDE(?:\.local)?\.md/g, // 钦定入口文件名:CLAUDE.md 及其 local 对
  /\.claude-plugin/g,        // 清单目录名(宿主固定读取)
  /\.qoder-plugin/g,         // 清单目录名(镜像宿主固定读取)
  /\.claude[\\/]skills/g,    // 双技能目录路径(~/.claude/skills、$env:USERPROFILE\.claude\skills)
  /descriptionZh/g,          // 镜像清单字段名
];

// 槽位 = 双花括号包 kebab-case;{{槽位}} 这类中文示例记号不匹配,天然免疫
const SLOT_RE = /\{\{([a-z0-9]+(?:-[a-z0-9]+)*)\}\}/g;
// 可选段标记;接受全角/半角冒号
const MARKER_RE = /<!--\s*可选段\s*[::]\s*(\S+)\s*(开|关闭)\s*-->/g;
const STAMP_HEAD_RE = /<!--\s*scaffold-stamp:/;

// ---------- 基础设施 ----------

const failures = [];
let checks = 0;
/** 失败一行:<file>:<line或槽名> <判定类> <说明> */
function fail(file, loc, cat, msg) {
  failures.push(`${file}:${loc} ${cat} ${msg}`);
}

function walk(absDir) {
  const out = [];
  for (const ent of readdirSync(absDir, { withFileTypes: true })) {
    const p = join(absDir, ent.name);
    if (ent.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const fileCache = new Map();
function read(rel) {
  if (!fileCache.has(rel)) {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    fileCache.set(rel, { text, lines: text.split(/\r?\n/) });
  }
  return fileCache.get(rel);
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function main() {
  if (!existsSync(TPL_DIR)) {
    console.error(`validator error: 模板目录不存在:${TPL_DIR}`);
    return 2;
  }
  const templateFiles = walk(TPL_DIR)
    .map((p) => p.slice(ROOT.length + 1).replaceAll('\\', '/'))
    .sort();
  const usageFiles = templateFiles.filter((f) => !NON_USAGE.has(f));

  // ---------- 判定 1:槽名双向一致 ----------
  // 解析登记表:只认「槽位登记」「印章槽」两节内表格体的首列(槽位列)。
  // 其余章节(槽位语法、文件清单)出现的 {{…}} 是语法示例或路径引用,不算登记。
  function parseRegistry(regFile) {
    const slots = new Map(); // 槽名 -> 登记行号
    let inSection = false;
    read(regFile).lines.forEach((line, i) => {
      const h = line.match(/^#{2,}\s*(.+)\s*$/);
      if (h) {
        inSection = /槽位登记|印章槽/.test(h[1]);
        return;
      }
      if (!inSection || !line.trimStart().startsWith('|')) return;
      const firstCell = (line.split('|')[1] ?? '').trim();
      if (/^:?-{3,}:?$/.test(firstCell)) return; // 表格分隔行
      for (const m of firstCell.matchAll(SLOT_RE)) {
        if (!slots.has(m[1])) slots.set(m[1], i + 1);
      }
    });
    return slots;
  }

  const registries = { [REG9]: parseRegistry(REG9), [REG10]: parseRegistry(REG10) };
  for (const [regFile, slots] of Object.entries(registries)) {
    checks++;
    if (slots.size === 0) {
      // 登记表解析为空说明表结构漂移,槽位判定已不可信,按失败报出
      fail(regFile, 1, 'slot-consistency', '登记表未解析出任何槽位(表结构变动?需同步校验器)');
    }
  }

  // 归属:agents/** -> #9,skill/** 与 plugin/** -> #10
  const registryFor = (f) => (f.startsWith('templates/agents/') ? REG9 : REG10);

  const usedPerReg = { [REG9]: new Map(), [REG10]: new Map() }; // 槽名 -> 出现处列表
  for (const f of usageFiles) {
    const bucket = usedPerReg[registryFor(f)];
    read(f).lines.forEach((line, i) => {
      for (const m of line.matchAll(SLOT_RE)) {
        if (!bucket.has(m[1])) bucket.set(m[1], []);
        bucket.get(m[1]).push({ file: f, line: i + 1 });
      }
    });
  }

  for (const [regFile, used] of Object.entries(usedPerReg)) {
    const reg = registries[regFile];
    // 方向一:用了未登记 -> 红(按文件报首次出现行)
    for (const [slot, occurrences] of used) {
      checks++;
      if (reg.has(slot)) continue;
      const firstPerFile = new Map();
      for (const o of occurrences) if (!firstPerFile.has(o.file)) firstPerFile.set(o.file, o.line);
      for (const [file, line] of firstPerFile) {
        fail(file, line, 'slot-consistency', `使用了未在 ${regFile} 登记的槽位 {{${slot}}}`);
      }
    }
    // 方向二:登记了未使用 -> 红(定位用槽名)
    for (const [slot, regLine] of reg) {
      checks++;
      if (!used.has(slot)) {
        fail(regFile, `{{${slot}}}`, 'slot-consistency', `登记于第 ${regLine} 行,但使用面无任何出现`);
      }
    }
  }

  // ---------- 判定 2:可选段配对 ----------
  // 栈匹配:开压栈、关闭须与栈顶同名;同名重复开、关闭无开、交叉、开而未关都红。
  for (const f of usageFiles) {
    checks++;
    const stack = [];
    read(f).lines.forEach((line, i) => {
      for (const m of line.matchAll(MARKER_RE)) {
        const [, name, kind] = m;
        if (kind === '开') {
          const dup = stack.find((s) => s.name === name);
          if (dup) fail(f, i + 1, 'optional-section', `可选段「${name}」重复开启(前次在第 ${dup.line} 行)`);
          stack.push({ name, line: i + 1 });
        } else if (stack.length === 0) {
          fail(f, i + 1, 'optional-section', `可选段「${name}」关闭无对应开启`);
        } else {
          const top = stack[stack.length - 1];
          if (top.name === name) {
            stack.pop();
          } else {
            const idx = stack.findIndex((s) => s.name === name);
            if (idx === -1) {
              fail(f, i + 1, 'optional-section', `可选段「${name}」关闭无对应开启(当前未闭合:「${top.name}」第 ${top.line} 行)`);
            } else {
              fail(f, i + 1, 'optional-section', `可选段「${name}」与「${top.name}」(第 ${top.line} 行)交叉嵌套`);
              stack.splice(idx, 1);
            }
          }
        }
      }
    });
    for (const s of stack) fail(f, s.line, 'optional-section', `可选段「${s.name}」开启后未关闭`);
  }

  // ---------- 判定 3:印章行 ----------
  for (const f of templateFiles) {
    checks++;
    if (STAMP_EXEMPT.has(f)) continue;
    if (!STAMP_REQUIRED.has(f)) {
      // 强制归类:防止新模板悄悄绕过印章判定
      fail(f, 1, 'stamp', '新模板未归入印章面或豁免面,请先在 scripts/validate.mjs 登记');
      continue;
    }
    const expected = `<!-- scaffold-stamp: agent-scaffold/${f}@{{template-commit}} -->`;
    let sawAny = false;
    let sawCorrect = false;
    read(f).lines.forEach((line, i) => {
      if (!STAMP_HEAD_RE.test(line)) return;
      sawAny = true;
      if (line.trim() === expected) sawCorrect = true;
      else fail(f, i + 1, 'stamp', `印章行与自身路径不一致,应为 ${expected}`);
    });
    if (!sawAny) fail(f, 1, 'stamp', `缺少印章行 ${expected}`);
    else if (!sawCorrect) fail(f, 1, 'stamp', '未找到路径正确的印章行');
  }

  // ---------- 判定 4:JSON 可解析 ----------
  for (const f of templateFiles.filter((x) => x.startsWith('templates/plugin/') && x.endsWith('.json'))) {
    checks++;
    try {
      JSON.parse(read(f).text);
    } catch (e) {
      const lm = String(e.message).match(/line (\d+)/); // Node 的解析错误自带行列信息
      fail(f, lm ? Number(lm[1]) : 1, 'json-parse', `JSON 解析失败:${e.message}`);
    }
  }

  // ---------- 判定 5:外部名扫描 ----------
  // 词根表外置于 scripts/external-names.txt 以便维护;大小写不敏感、整词边界匹配
  // (\b 保证 frontmatter 不会误中词根 matt);允许清单按区间包含放行。
  const namesFile = join(SCRIPT_DIR, 'external-names.txt');
  if (!existsSync(namesFile)) {
    console.error(`validator error: 词根表缺失:${namesFile}`);
    return 2;
  }
  const roots = [...new Set(
    readFileSync(namesFile, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.replace(/#.*$/, '').trim().toLowerCase())
      .filter(Boolean),
  )];
  if (roots.length === 0) {
    console.error('validator error: 词根表为空,外部名判定失去意义');
    return 2;
  }
  for (const r of roots) {
    if (!/^[a-z0-9][a-z0-9.-]*[a-z0-9]$|^[a-z0-9]$/.test(r)) {
      // 词根首尾必须是字母数字,否则 \b 边界失效、匹配结果不可信
      console.error(`validator error: 非法词根「${r}」(首尾须为小写字母或数字)`);
      return 2;
    }
  }
  const rootRes = roots.map((root) => ({ root, re: new RegExp(`\\b${escapeRe(root)}\\b`, 'gi') }));

  for (const f of templateFiles) {
    checks++;
    read(f).lines.forEach((line, i) => {
      const allowed = [];
      for (const re of ALLOW_RES) {
        for (const m of line.matchAll(re)) allowed.push([m.index, m.index + m[0].length]);
      }
      for (const { root, re } of rootRes) {
        for (const m of line.matchAll(re)) {
          const s = m.index;
          const e = s + m[0].length;
          if (allowed.some(([a, b]) => s >= a && e <= b)) continue;
          fail(f, i + 1, 'external-name', `命中外部名词根「${root}」(原文「${m[0]}」);运行必需的环境事实请在允许清单登记`);
        }
      }
    });
  }

  // ---------- 判定 6:AGENTS.md 体量预算 ----------
  checks++;
  const agentsSize = statSync(join(ROOT, AGENTS_FILE)).size;
  if (agentsSize > AGENTS_BUDGET_BYTES) {
    fail(AGENTS_FILE, 1, 'size-budget', `${agentsSize} 字节超出预算 ${AGENTS_BUDGET_BYTES}(Codex 注入上限 32KiB 的半额富余值)`);
  }

  // ---------- 汇总 ----------
  for (const line of failures) console.log(line);
  console.log(`${checks} checks, ${failures.length} failures`);
  return failures.length ? 1 : 0;
}

try {
  process.exit(main());
} catch (e) {
  console.error(`validator error: ${e?.stack ?? e}`);
  process.exit(2);
}
