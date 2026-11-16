// 本仓自加(不在装配模板内):工作流卫生判定。
//
// 关切:持续集成的工作流是**会被执行的**治理面,它自己的规矩也必须机械可判,
// 否则「动作钉 SHA / 最小权限 / 不用危险触发器」三条会随着新加工作流悄悄退化。
// 零依赖下的 YAML 有效性只能粗判(顶层键与制表符),精确解析交给流水线里的一次性校验。

export const config = {
  dir: /^\.github\/workflows\/.*\.ya?ml$/,
  dangerousTriggers: ['pull_request_target', 'workflow_run'],
  exemption: '# ci-hygiene: allow dangerous-trigger',
};

const SHA_RE = /^[0-9a-f]{40}$/;
// 要求注释里真像版本号(带点的数字),否则散文也会被当成版本注释:
// 宽到 `# 3 reasons` 这种都会通过,等于这条判定白设。
const VERSION_COMMENT_RE = /#\s*v?\d+(?:\.\d+)+/;

export const checks = [
  {
    id: 'ci-hygiene',
    kind: 'structural',
    hint: '动作钉全 SHA 并尾随版本注释;顶层及逐作业声明 permissions;危险触发器须带豁免注释;作业须有硬超时',
    // 语料面为空即故障:没有工作流时「零违规」是假绿(与判定件契约的语料下限同轴)
    floor: 1,
    face: ['.github/'],
    discover: (ctx) => ctx.files(config.dir),
    run(ctx, corpus) {
      const out = [];
      for (const f of corpus) {
        const lines = ctx.lines(f);

        // 一、动作引用:第三方动作必须钉全 SHA,且尾随版本注释
        lines.forEach((line, i) => {
          // 两种写法都要受理:独立成行(`uses:`)与列表项内联(`- uses:`);真实工作流两种都在用
          const m = line.match(/^\s*(?:-\s*)?uses:\s*(\S+)\s*(#.*)?$/);
          if (!m) return;
          const ref = m[1].replace(/^['"]|['"]$/g, '');
          if (ref.startsWith('./') || ref.startsWith('docker://')) return; // 仓内动作与镜像引用另论
          const at = ref.lastIndexOf('@');
          const name = at < 0 ? ref : ref.slice(0, at);
          const version = at < 0 ? '' : ref.slice(at + 1);
          if (!SHA_RE.test(version)) {
            out.push({ file: f, loc: i + 1, msg: `动作未钉全 SHA:${name}@${version || '(未指定版本)'}` });
          } else if (!VERSION_COMMENT_RE.test(m[2] ?? '')) {
            out.push({ file: f, loc: i + 1, msg: `动作缺版本注释(应写 # vX.Y.Z):${name}` });
          }
        });

        // 二、权限:顶层须显式声明(空集也算声明),便于逐作业最小授权
        if (!lines.some((l) => /^permissions:/.test(l))) {
          out.push({ file: f, loc: 1, msg: '未在顶层声明 permissions(最小权限的前提是先显式声明)' });
        }

        // 三、危险触发器:用了就必须带豁免注释,把「我知道自己在做什么」写下来
        lines.forEach((line, i) => {
          if (line.trim().startsWith('#')) return;
          // 三种写法都要抓:`t:`、`- t`,以及**内联列表** `on: [a, b]`——
          // 只认前两种时,把危险触发器写成内联列表就整类漏过(实测:on: [pull_request_target] 检出为假)。
          const inlineList = /^\s*on:\s*\[(.*)\]\s*$/.exec(line)?.[1];
          const inlineItems = inlineList
            ? inlineList.split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
            : [];
          for (const t of config.dangerousTriggers) {
            const hit =
              new RegExp(`^\\s*${t}:`).test(line) ||
              new RegExp(`^\\s*-\\s*${t}\\b`).test(line) ||
              inlineItems.includes(t);
            if (!hit) continue;
            const near = `${lines[i - 1] ?? ''} ${line}`;
            if (!near.includes(config.exemption)) {
              out.push({ file: f, loc: i + 1, msg: `使用了危险触发器 ${t},未见豁免注释(${config.exemption})` });
            }
          }
        });

        // 四、零依赖下的粗结构:顶层 on / jobs 必须在,缩进不得含制表符
        if (!lines.some((l) => /^on:/.test(l))) out.push({ file: f, loc: 1, msg: '缺顶层 on 触发声明' });
        if (!lines.some((l) => /^jobs:/.test(l))) out.push({ file: f, loc: 1, msg: '缺顶层 jobs 声明' });
        const jobsLine = lines.findIndex((l) => /^jobs:\s*$/.test(l));
        const nextTopLevel = lines.findIndex((line, index) => index > jobsLine && /^[^\s#]/.test(line));
        const jobsEnd = nextTopLevel < 0 ? lines.length : nextTopLevel;
        const jobStarts = jobsLine < 0 ? [] : lines
          .map((line, index) => ({ line, index }))
          .filter(({ line, index }) => index > jobsLine && index < jobsEnd && /^  [A-Za-z0-9_-]+:\s*$/.test(line))
          .map(({ index }) => index);
        for (const [jobIndex, start] of jobStarts.entries()) {
          const end = jobStarts[jobIndex + 1] ?? jobsEnd;
          const block = lines.slice(start, end);
          if (!block.some((line) => /^    permissions:/.test(line))) {
            out.push({ file: f, loc: start + 1, msg: '作业缺少显式 permissions(每个作业都必须声明最小权限)' });
          }
          if (!block.some((line) => /^    timeout-minutes:\s*[1-9]\d*\s*$/.test(line))) {
            out.push({ file: f, loc: start + 1, msg: '作业缺少正数 timeout-minutes(防止门禁永久挂起)' });
          }
        }
        lines.forEach((line, i) => {
          if (/^\s*\t/.test(line)) out.push({ file: f, loc: i + 1, msg: '缩进含制表符(YAML 硬错)' });
        });
      }
      return out;
    },
  },
];
