// 本仓自加(不在装配模板内):印章面判定。
// 关切独立成件——它判的是「文件是否带与自身路径一致的印章」,与 ownership 的「文件是否归类」是两件事。
// 印章两种形态都受理:md 用 <!-- ... -->,JS 用 // ...。
//
// 印章面分两块:会随装配分发的**模板面**,以及本仓自己的**实例文档面**。
// 实例的印章指向的是**模板路径**,不是实例自己的路径——对应关系取自族表(agents-parity.mjs),
// 本件不再写一份。原先只判模板面,于是 docs/agents/domain.md 印章整行丢失而门禁全绿。

import { FAMILIES } from './agents-parity.mjs';
import { STAMP_LINE, STAMP_VALUE } from './_support.mjs';

const INSTANCE_PAIRS = FAMILIES.find((family) => family.mode === 'sections').pairs;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const config = {
  // 实例面由族表给出:落点路径从表里取,不在本件写死文件名——
  // 写死会多出一份对应关系,而且宿主入口文件名属于环境事实,不该出现在判定逻辑里。
  scope: new RegExp(`^(?:templates/|${INSTANCE_PAIRS.map((pair) => escapeRe(pair.instance)).join('|')}$)`),
  instancePairs: INSTANCE_PAIRS,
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
    'templates/skill/verify/',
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
    'templates/skill/verify/SLOTS.md',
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
    hint: '新模板须先在 stamp.required / stamp.exempt 登记,再补印章行;实例文档的印章指向模板路径,对应关系在 agents-parity 的族表里',
    floor: 2,
    face: ['templates/'],
    discover: (ctx) => ctx.files(ctx.config.scope),
    run(ctx, corpus) {
      const { required, exempt, instancePairs = [] } = ctx.config;
      const templateOf = new Map(instancePairs.map((pair) => [pair.instance, pair.template]));
      const hit = (f, p) => (p.endsWith('/') ? f.startsWith(p) : f === p);
      // 实例件的印章指向模板路径;模板件指向自身。
      const expectedPath = (f) => templateOf.get(f) ?? f;
      const stampOk = (line, f) => {
        const m = STAMP_LINE.exec(line);
        return Boolean(m) && m[1] === expectedPath(f) && STAMP_VALUE.test(m[2]);
      };
      const out = [];
      for (const f of corpus) {
        if (exempt.some((p) => hit(f, p))) continue;
        if (!required.some((p) => hit(f, p)) && !templateOf.has(f)) {
          out.push({
            file: f,
            loc: 1,
            msg: f.startsWith('templates/')
              ? '新模板未归入印章面或豁免面,请先在 scripts/checks/stamp.mjs 的 config 登记'
              : '实例文档未归入 agents-parity 族表的 sections 配对',
          });
          continue;
        }
        const lines = ctx.lines(f).map((l, i) => [l, i + 1]).filter(([l]) => l.includes('scaffold-stamp:'));
        if (lines.length === 0) {
          out.push({ file: f, loc: 1, msg: `缺少印章行 scaffold-stamp: agent-scaffold/${expectedPath(f)}@<印章值>` });
          continue;
        }
        if (lines.some(([l]) => stampOk(l, f))) continue;
        for (const [, ln] of lines) {
          out.push({ file: f, loc: ln, msg: `印章行与自身路径不一致,应为 scaffold-stamp: agent-scaffold/${expectedPath(f)}@<印章值>` });
        }
      }
      return out;
    },
  },
];
