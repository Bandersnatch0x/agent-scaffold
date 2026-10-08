// 本仓自加(不在装配模板内):事件声明判定，离线门禁只调度同名自测。
export function issuePreflight(body, candidates) {
  const declarations = body.split(/\r?\n/).filter((line) => line.startsWith('既有票核对:'));
  const ok = declarations.some((line) => /#[1-9]\d*\b|无覆盖/.test(line.slice('既有票核对:'.length)));
  const verdict = ok
    ? '既有票核对声明合规。'
    : `${declarations.length ? '声明行缺少有效结论。' : '缺少既有票核对: 声明行。'}请在正文补齐一行，例如「既有票核对: 已比对 #34，与本票范围不同」或「既有票核对: 无覆盖」。`;
  const unique = [...new Map(candidates.map((issue) => [issue.url, issue])).values()];
  unique.sort((a, b) => a.number - b.number || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
  const list = unique.map((issue) => `- [#${issue.number}](${issue.url})`).join('\n') || '无。';
  return {
    ok,
    message: `${verdict}\n\n候选票（同父兄弟票与当前全部 open 票，排除本票）\n${list}\n\n本机制强制声明并留下可审计记录，不能保证票据没有重叠，也不能核实声明是否属实。`,
  };
}
