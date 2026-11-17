// 本仓自加(不在装配模板内):装配器——把「模板 → 装配件」的规则收成一处。
//
// 之前这套规则有两个实现:dogfood.mjs 的 assemble() 与 /setup 技能的散文步骤;
// 槽位真源也随之分裂成 templates/agents/SLOTS.md 的声明与夹具的硬编码映射,
// 两边已经走散(声明里有 {{regen-commands}},夹具里没有,只能靠删行绕过)。
//
// 本件只做纯文本变换:进模板文本与值,出装配件文本。写盘、干净树检查、不覆盖
// 归调用方——那是 I/O 策略,不是装配规则。
//
// 规则次序是有意的:删可选段 → 剔装配指引 → 删整条规则 → 填槽 → 归一文件尾。
// 「删整条规则」必须早于「填槽」:待删的那一行里可能含槽位(如 {{regen-commands}}),
// 先填就会因缺值抛错。

// 槽位语法与 registry.mjs 的 SLOT_RE 同形;两处各自定义是因为 registry 判的是
// 「登记表 ↔ 使用面」,本件填的是「模板文本 ↔ 值」,输入不同。真要走散,registry
// 的「使用了未登记」会先报出来。
const SLOT_RE = /\{\{([a-z0-9]+(?:-[a-z0-9]+)*)\}\}/g;

// 三种装配指引形态,各自对应本仓模板里实际存在的唯一写法:
//   Markdown  <!-- 装配指引:… -->  可跨行,到 --> 为止
//   JS        // 装配指引…          单行
//   shell     # 装配指引…           连续 # 行,到首个非 # 行为止
// ponytail: 只认这三种。新增语言形态时在此加一条,别在调用方各写各的。
const GUIDE_HTML = /^\s*<!--\s*装配指引/;
const GUIDE_JS = /^\s*\/\/\s*装配指引/;
const GUIDE_SHELL = /^\s*#\s*装配指引/;
const GUIDE_LEFT = /<!--\s*装配指引|^\s*\/\/\s*装配指引|^\s*#\s*装配指引/m;
const SECTION_LEFT = /<!--\s*可选段/;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const sectionMarker = (name, kind) =>
  new RegExp(`<!--\\s*可选段\\s*[:：]\\s*${escapeRe(name)}\\s*${kind}\\s*-->[ \\t]*\\n?`, 'g');

const isOn = (state) => state === true || state === 'on' || state === '开';

/**
 * 按名取舍可选段:关 = 连标记整段删;开 = 只删标记、留段内内容。
 * 未在 sections 里登记的名字保持原样,由末尾的残留断言兜底。
 */
function applySections(text, sections) {
  let out = text;
  for (const [name, state] of Object.entries(sections)) {
    if (isOn(state)) {
      out = out.replace(sectionMarker(name, '开'), '').replace(sectionMarker(name, '关闭'), '');
      continue;
    }
    // ponytail: 整段正则删除,不处理可选段相互嵌套;真出现嵌套时
    // structural 的可选段配对判定会先报「交叉嵌套」。
    const block = new RegExp(
      `<!--\\s*可选段\\s*[:：]\\s*${escapeRe(name)}\\s*开\\s*-->[\\s\\S]*?<!--\\s*可选段\\s*[:：]\\s*${escapeRe(name)}\\s*关闭\\s*-->[ \\t]*\\n?`,
      'g',
    );
    out = out.replace(block, '');
  }
  return out;
}

function stripGuides(text) {
  const out = [];
  let inHtml = false;
  let inShell = false;
  for (const line of text.split('\n')) {
    if (inHtml) {
      if (line.includes('-->')) inHtml = false;
      continue;
    }
    if (inShell) {
      if (/^\s*#/.test(line)) continue;
      inShell = false;
    }
    if (GUIDE_HTML.test(line)) {
      if (!line.includes('-->')) inHtml = true;
      continue;
    }
    if (GUIDE_SHELL.test(line)) {
      inShell = true;
      continue;
    }
    if (GUIDE_JS.test(line)) continue;
    out.push(line);
  }
  return out.join('\n');
}

const dropRuleLines = (text, needles) =>
  needles.length ? text.split('\n').filter((line) => !needles.some((n) => line.includes(n))).join('\n') : text;

/**
 * 填槽。模板里出现而值里没有的槽位**抛错**而不是原样保留——
 * 静默保留会产出带 {{…}} 的半成品,静默删行会让声明与夹具悄悄走散。
 */
function fillSlots(text, slots) {
  const lookup = new Map();
  for (const [key, value] of Object.entries(slots)) lookup.set(key.replace(/^\{\{|\}\}$/g, ''), value);
  return text.replace(SLOT_RE, (token, name) => {
    if (!lookup.has(name)) throw new Error(`装配失败:模板含槽位 ${token},但槽位值里没有「${name}」`);
    return lookup.get(name);
  });
}

/**
 * 装配一份模板文本。
 * @param {string} templateText 模板原文
 * @param {{slots?: Record<string,string>, optionalSections?: Record<string,boolean|string>, dropRules?: string[]}} options
 * @returns {string} 装配件文本(恰好一个尾换行)
 */
export function assemble(templateText, { slots = {}, optionalSections = {}, dropRules = [] } = {}) {
  let out = applySections(templateText, optionalSections);
  out = stripGuides(out);
  out = dropRuleLines(out, dropRules);
  out = fillSlots(out, slots);
  const ending = out.endsWith('\r\n') ? '\r\n' : '\n';
  out = `${out.replace(/(?:\r?\n)+$/, '')}${ending}`;
  // 三条后置断言:装配件里不该再出现槽位、可选段标记、装配指引。
  // 槽位那条由 fillSlots 保证;后两条只有「标记没配上对」或「名字没登记」才会触发。
  if (SECTION_LEFT.test(out)) throw new Error('装配失败:残留可选段标记(段名未在 optionalSections 中登记?)');
  if (GUIDE_LEFT.test(out)) throw new Error('装配失败:残留装配指引注释');
  return out;
}
