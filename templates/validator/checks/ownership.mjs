// scaffold-stamp: agent-scaffold/templates/validator/checks/ownership.mjs@{{template-commit}}
// 装配指引(填毕删本段):config.sets 填目标仓的「已归类集合」;不需要本件则整件删除。

/**
 * 归属类:强制归类。每个被跟踪的文本文件必须落在某个已声明集合内。
 * 判据极简「是否属于某集合」,却堵住整类盲区:别的判定只查它认得的面,
 * 新文件不属于任何面时,那些判定集体沉默。
 */
export const config = {
  // {{ownership-sets}}:{'集合名':'路径前缀或精确路径' | ['多个模式']}
  // 以 / 结尾视为前缀,否则视为精确文件;仓根既有文件须逐条列出或归入一个集合。
  sets: {},
};

// 语料面含 html:生成物也是产物,产物必须落在某个已声明集合里
// (实测:一个未跟踪的 .html 落在仓根,先前因为 html 不在语料面而被门禁漏掉)
const TEXT_EXT = /\.(md|mjs|json|yaml|yml|txt|html)$/;
const inSet = (f, pattern) => (pattern.endsWith('/') ? f.startsWith(pattern) : f === pattern);

export const checks = [
  {
    id: 'declared-set',
    kind: 'ownership',
    hint: '归入既有集合,或先在集合声明里加一条(新增集合须先立票裁决)',
    floor: 5,
    discover: (ctx) => ctx.files(TEXT_EXT),
    run(ctx, corpus) {
      const entries = Object.entries(ctx.config.sets ?? {}).map(([name, v]) => [name, Array.isArray(v) ? v : [v]]);
      if (entries.length === 0) throw new Error('归属集合声明为空,归属判定失去意义');
      const out = [];
      for (const f of corpus) {
        if (entries.some(([, patterns]) => patterns.some((p) => inSet(f, p)))) continue;
        out.push({ file: f, loc: 1, msg: `不属于任何已声明集合(${entries.map(([n]) => n).join(' / ')})` });
      }
      return out;
    },
  },
];
