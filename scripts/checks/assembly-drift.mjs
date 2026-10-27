// 本仓自加(不在装配模板内):装配件与母版在印章提交下的章节差,纯函数,不做 I/O。
const STAMP = /<!--\s*scaffold-stamp:\s*agent-scaffold\/(\S+?)@(\S+?)\s*-->/;

// 只认二级标题。三级标题是节内小节,不构成装配件与母版的对齐单位。
function titles(text) {
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const hit = /^##\s+(.+?)\s*$/.exec(line);
    if (hit) out.push(hit[1]);
  }
  return out;
}

export function parseStamp(text) {
  const hit = STAMP.exec(String(text ?? ''));
  // 未填的槽位是母版自身的形状,不是装配件的印章;用占位符当提交会让比对静默落空。
  if (!hit || hit[2].includes('{{')) return null;
  return { templatePath: hit[1], commit: hit[2] };
}

export function assemblyDrift(assembled, template) {
  const want = titles(template);
  const have = new Set(titles(assembled));
  const missing = want.filter((title) => !have.has(title));
  const present = new Set(want);
  const extra = titles(assembled).filter((title) => !present.has(title));
  const ok = missing.length === 0;
  const lines = [];
  if (ok) {
    lines.push('母版的全部节都在装配件里。');
  } else {
    lines.push(`装配件缺少 ${missing.length} 节。`);
    lines.push(...missing.map((title) => `- 缺:${title}`));
    lines.push('按装配参数补齐这些节,不要手改母版去迁就装配件。若该节确实不适用,在装配件里留标题并写明为何不适用,不要让标题消失。');
  }
  if (extra.length) {
    lines.push('装配件另有母版没有的节,可能是项目自加,不判失败:');
    lines.push(...extra.map((title) => `- 多:${title}`));
  }
  return { ok, missing, extra, message: lines.join('\n') };
}
