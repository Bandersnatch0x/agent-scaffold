// 本仓自加(不在装配模板内):装配件与母版的内容级比对,纯函数,不做 I/O。
// 章节级只能证明节在不在,证明不了节里的字对不对;这一件补后一半。
// 边界:槽位按通配处理,槽位里填了什么不可核,能核的只是槽位周围的固定文字。
import { OPTIONAL_MARKER } from './assembly-drift.mjs';

const HEADING = /^##\s+(.+?)\s*$/;
// 槽位与「(按后端填)」都是装配期要被替换掉的占位,比对时一律通配。
const PLACEHOLDER = /\{\{[^}]+\}\}|\(按后端填\)/;
const PLACEHOLDER_ALL = /\{\{[^}]+\}\}|\(按后端填\)/g;

const lines = (text) => String(text ?? '').split(/\r?\n/);
const isHeading = (line) => HEADING.test(line);

// 母版被切成两段:连续普通行,与可选段(含它的小节标题)。可选段的取舍由装配件是否含该标题决定。
// 普通行必须连续成块,否则多行装配指引会被逐行切开,续行当正文漏进基线。
function segments(template) {
  const out = [];
  let normal = [];
  let block = null;
  const flush = () => {
    if (normal.length) out.push({ optional: false, lines: normal });
    normal = [];
  };
  for (const line of lines(template)) {
    if (OPTIONAL_MARKER.open.test(line)) {
      flush();
      block = { title: null, lines: [] };
      continue;
    }
    if (OPTIONAL_MARKER.close.test(line)) {
      if (block) out.push({ optional: true, title: block.title, lines: block.lines });
      block = null;
      continue;
    }
    if (block) {
      if (block.title === null && isHeading(line)) block.title = HEADING.exec(line)[1];
      block.lines.push(line);
      continue;
    }
    normal.push(line);
  }
  flush();
  return out;
}

// 装配指引是给装配者的现场说明,装配后应删;带进产物会污染比对基线。
function dropGuide(text) {
  const out = [];
  let inComment = false;
  for (const line of lines(text)) {
    const s = line.trim();
    if (inComment) {
      if (s.includes('-->')) inComment = false;
      continue;
    }
    if (s.startsWith('<!--')) {
      if (!s.includes('-->')) inComment = true;
      continue;
    }
    if (s !== '') out.push(line.trimEnd());
  }
  return out;
}

function slotPattern(line) {
  if (!PLACEHOLDER.test(line)) return null;
  const parts = line.split(PLACEHOLDER_ALL).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${parts.join('.+?')}$`);
}

export function contentDrift(assembled, template) {
  const actual = dropGuide(assembled);
  const actualSet = new Set(actual);
  const baseline = [];
  for (const seg of segments(template)) {
    const segLines = dropGuide(seg.lines.join('\n'));
    if (seg.optional) {
      // 有标题的按标题判;没有标题的可选段(整段就几条要点)只能按要点是否都在来判。
      const enabled = seg.title !== null
        ? actual.some((line) => HEADING.exec(line)?.[1] === seg.title)
        : segLines.every((line) => actualSet.has(line));
      if (!enabled) continue;
    }
    baseline.push(...segLines);
  }
  // 逐位比对在整段错位时会把一次删除报成几十处不一致,定位要人工重对齐。
  // 所以错位时先找重同步点:谁先追上谁,就记成「缺了几行」或「多了几行」。
  const same = (want, got) => {
    const re = slotPattern(want);
    return re ? re.test(got) : want === got;
  };
  const WINDOW = 5;
  const mismatches = [];
  let i = 0;
  let j = 0;
  while (i < baseline.length && j < actual.length) {
    if (same(baseline[i], actual[j])) {
      i += 1;
      j += 1;
      continue;
    }
    let extra = 0;
    for (let k = 1; k <= WINDOW && j + k < actual.length; k += 1) {
      if (same(baseline[i], actual[j + k])) {
        extra = k;
        break;
      }
    }
    let missing = 0;
    for (let m = 1; m <= WINDOW && i + m < baseline.length; m += 1) {
      if (same(baseline[i + m], actual[j])) {
        missing = m;
        break;
      }
    }
    if (extra && (!missing || extra <= missing)) {
      mismatches.push({ kind: 'extra', line: i + 1, want: '(无)', got: actual[j], count: extra });
      j += extra;
      continue;
    }
    if (missing) {
      mismatches.push({ kind: 'missing', line: i + 1, want: baseline[i], got: '(无)', count: missing });
      i += missing;
      continue;
    }
    mismatches.push({ kind: 'changed', line: i + 1, want: baseline[i], got: actual[j], count: 1 });
    i += 1;
    j += 1;
  }
  if (i < baseline.length) {
    mismatches.push({ kind: 'missing', line: i + 1, want: baseline[i], got: '(无)', count: baseline.length - i });
  }
  if (j < actual.length) {
    mismatches.push({ kind: 'extra', line: i + 1, want: '(无)', got: actual[j], count: actual.length - j });
  }
  const ok = mismatches.length === 0;
  const tally = mismatches.reduce((acc, m) => ({ ...acc, [m.kind]: (acc[m.kind] ?? 0) + m.count }), {});
  const detail = [
    tally.missing ? `缺 ${tally.missing} 行` : '',
    tally.extra ? `多 ${tally.extra} 行` : '',
    tally.changed ? `改 ${tally.changed} 行` : '',
  ].filter(Boolean).join(',');
  const head = ok
    ? `内容一致:${baseline.length} 行对 ${actual.length} 行。`
    : `内容不一致:${baseline.length} 行对 ${actual.length} 行,${mismatches.length} 处(${detail})。槽位按通配处理,其余逐字比。`;
  return { ok, lines: baseline.length, mismatches, message: head };
}
