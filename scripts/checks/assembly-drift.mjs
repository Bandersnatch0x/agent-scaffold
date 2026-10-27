// 本仓自加(不在装配模板内):装配件与母版在印章提交下的章节差,纯函数,不做 I/O。
const STAMP = /<!--\s*scaffold-stamp:\s*agent-scaffold\/(\S+?)@(\S+?)\s*-->/;

// 可选段标记的语法只有这一处定义;内容级比对也从这里取,免得两份正则各改各的。
export const OPTIONAL_MARKER = {
  open: /^<!--\s*可选段:.+?开\s*-->$/,
  close: /^<!--\s*可选段:.+?关闭\s*-->$/,
};

const OPT_OPEN = OPTIONAL_MARKER.open;
const OPT_CLOSE = OPTIONAL_MARKER.close;
const HEADING = /^##\s+(.+?)\s*$/;

// 只认二级标题。三级标题是节内小节,不构成装配件与母版的对齐单位。
function titles(text) {
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const hit = HEADING.exec(line);
    if (hit) out.push(hit[1]);
  }
  return out;
}

// 可选段内的小节允许整段缺席:装配约定是连同成对标记一起删,留下的反而是缺陷。
function partition(template) {
  const required = [];
  const optional = [];
  let inside = false;
  for (const line of String(template ?? '').split(/\r?\n/)) {
    if (OPT_OPEN.test(line)) {
      inside = true;
      continue;
    }
    if (OPT_CLOSE.test(line)) {
      inside = false;
      continue;
    }
    const hit = HEADING.exec(line);
    if (hit) (inside ? optional : required).push(hit[1]);
  }
  return { required, optional };
}

export function parseStamp(text) {
  const hit = STAMP.exec(String(text ?? ''));
  // 未填的槽位是母版自身的形状,不是装配件的印章;用占位符当提交会让比对静默落空。
  if (!hit || hit[2].includes('{{')) return null;
  // +dirty 是来源标注的修饰,不属于提交名;带着它去取模板永远取不到,会变成假漂移。
  const raw = hit[2];
  const dirty = raw.endsWith('+dirty');
  return { templatePath: hit[1], commit: dirty ? raw.slice(0, -'+dirty'.length) : raw, dirty };
}

export function assemblyDrift(assembled, template) {
  const { required, optional } = partition(template);
  const have = new Set(titles(assembled));
  const missing = required.filter((title) => !have.has(title));
  const optionalOff = optional.filter((title) => !have.has(title));
  const declared = new Set([...required, ...optional]);
  const extra = titles(assembled).filter((title) => !declared.has(title));
  const strayMarkers = String(assembled ?? '')
    .split(/\r?\n/)
    .filter((line) => OPT_OPEN.test(line) || OPT_CLOSE.test(line));
  const ok = missing.length === 0 && strayMarkers.length === 0;

  const lines = [];
  if (missing.length) {
    lines.push(`装配件缺少 ${missing.length} 节必装小节。`);
    lines.push(...missing.map((title) => `- 缺:${title}`));
    lines.push('按装配参数补齐这些节,不要手改母版去迁就装配件。若该节确实不适用,把它改成可选段再关掉,不要让标题凭空消失。');
  }
  if (optionalOff.length) {
    lines.push(`可选段未启用:${optionalOff.join('、')}。这是合法状态,不判失败;启用与否应与装配参数一致。`);
  }
  if (strayMarkers.length) {
    lines.push(`装配件里还留着 ${strayMarkers.length} 条可选段标记,装配时应连同标记一起删净。`);
  }
  if (ok) lines.push('必装小节都在。');
  if (extra.length) {
    lines.push('装配件另有母版没有的节,可能是项目自加,不判失败:');
    lines.push(...extra.map((title) => `- 多:${title}`));
  }
  return { ok, missing, optionalOff, extra, strayMarkers, message: lines.join('\n') };
}
