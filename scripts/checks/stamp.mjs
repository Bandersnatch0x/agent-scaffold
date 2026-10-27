// 本仓自加(不在装配模板内):印章面判定。
// 关切独立成件——它判的是「模板是否带与自身路径一致的印章」,与 ownership 的「文件是否归类」是两件事。
// 模板件的印章两种形态都受理:md 用 <!-- ... -->,JS 用 // ...。

export const config = {
  // 印章面只覆盖会随装配分发的模板面;仓根文档与实例脚本不属于「模板」,不入本件
  scope: 'templates/',
  required: [
    'templates/agents/AGENTS.md',
    'templates/agents/CLAUDE.md',
    'templates/agents/dev-workflow.md',
    'templates/agents/issue-tracker.md',
    'templates/agents/domain.md',
    'templates/agents/execution.md',
    'templates/agents/workflow-entry.md',
    'templates/skill/SKILL.md',
    'templates/skill/SKILL.command.md',
    'templates/skill/SKILL.verification.md',
    'templates/skill/SKILL.review.md',
    'templates/validator/',
    'templates/hooks/',
    'templates/stage-skills/',
    'templates/runtime/',
  ],
  exempt: [
    'templates/SLOTS.md',
    'templates/agents/SLOTS.md',
    'templates/plugin/README.md',
    'templates/skill/GRADUATION.md',
    'templates/plugin/.claude-plugin/plugin.json',
    'templates/plugin/.claude-plugin/marketplace.json',
    'templates/plugin/.qoder-plugin/plugin.json',
    'templates/validator/SLOTS.md',
    'templates/validator/FORMAT.md',
    'templates/AGENTS.md',
    'templates/hooks/SLOTS.md',
    'templates/hooks/host/.claude/hooks.fragment.json',
    'templates/stage-skills/SLOTS.md',
    'templates/runtime/SLOTS.md',
  ],
};

/**
 * 一条判定两件事:未归入印章面/豁免面即报;归入者其印章行须与自身路径一致。
 * 印章值只校验**形状**(槽位记号或短 SHA,可带 +dirty),不写死某一个值——
 * 写死会让「模板印章被就地填值」这种合法变化被误报。
 */
export const checks = [
  {
    id: 'stamp',
    kind: 'ownership',
    hint: '新模板须先在 stamp.required / stamp.exempt 登记,再补印章行;写在 .mjs 里的印章用 // 前缀',
    floor: 2,
    face: ['templates/'],
    discover: (ctx) => ctx.files(new RegExp('^' + ctx.config.scope)),
    run(ctx, corpus) {
      const { required, exempt } = ctx.config;
      const hit = (f, p) => (p.endsWith('/') ? f.startsWith(p) : f === p);
      const lineRe = /(?:<!--|\/\/|#)\s*(scaffold-stamp:.*?)\s*(?:-->)?$/;
      const commitRe = /^[0-9a-f]{7,40}(\+dirty)?$/;
      const expected = (f) => `scaffold-stamp: agent-scaffold/${f}@`;
      const stampOk = (value, f) => {
        const head = expected(f);
        if (!value.startsWith(head)) return false;
        const tail = value.slice(head.length);
        return tail === '{{template-commit}}' || commitRe.test(tail);
      };
      const out = [];
      for (const f of corpus) {
        if (exempt.some((p) => hit(f, p))) continue;
        if (!required.some((p) => hit(f, p))) {
          out.push({ file: f, loc: 1, msg: '新模板未归入印章面或豁免面,请先在 scripts/checks/stamp.mjs 的 config 登记' });
          continue;
        }
        const lines = ctx.lines(f).map((l, i) => [l, i + 1]).filter(([l]) => l.includes('scaffold-stamp:'));
        if (lines.length === 0) {
          out.push({ file: f, loc: 1, msg: `缺少印章行 ${expected(f)}<印章值>` });
          continue;
        }
        if (lines.some(([l]) => {
          const m = l.match(lineRe);
          return m && stampOk(m[1], f);
        })) continue;
        for (const [, ln] of lines) {
          out.push({ file: f, loc: ln, msg: `印章行与自身路径不一致,应为 ${expected(f)}<印章值>` });
        }
      }
      return out;
    },
  },
];
