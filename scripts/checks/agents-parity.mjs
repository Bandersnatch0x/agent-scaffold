// 本仓自加(不在装配模板内):agents 族的模板 ↔ 实例防漂移判定。
//
// 为什么单列一件:校验器族早有防漂移判定(它比的是判定件的行为面),而 agents 族是**文档**,
// 比的是节结构。手检抓到过真漂移(实例标题写成全角括号而模板是半角),说明这个洞是热的:
// 模板加了节、实例没跟,门禁对两边都说绿。
//
// 判据三条:
//   1. 模板里**非可选段**内的每个节,实例必须有(可选段内的节按装配参数取舍,缺席合法);
//   2. 实例可以多节——装配会把存量文档吸收进来——但多出来的节必须就近带「本仓吸收进来」自述;
//   3. 对不上就报,不猜谁对谁错。

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { OPTIONAL_ANY } from './_support.mjs';

// 族表:一个资产族的「模板 ↔ 实例 ↔ 比较模式」只在这里声明一次。
// 节比对(本件)、判定件的函数源比对、运行辅助族的逐字节比对,以及印章面判定,
// 全部从这张表取——原先四处各写一份对应关系,加一个资产族要改四遍。
//
// 三种模式各有各的单位,这是刻意的:
//   sections  —— 文档按节比(实例可多节,但须标注吸收来源)
//   functions —— 判定件按行为面比(配置可不同,那正是装配该改的部分)
//   bytes     —— 运行辅助族逐字节比(不带槽位,装配不改内容)
export const FAMILIES = [
  {
    id: 'agents-docs',
    mode: 'sections',
    pairs: [
      { template: 'templates/agents/AGENTS.md', instance: 'AGENTS.md' },
      { template: 'templates/agents/CLAUDE.md', instance: 'CLAUDE.md' },
      { template: 'templates/agents/dev-workflow.md', instance: 'docs/agents/dev-workflow.md' },
      { template: 'templates/agents/issue-tracker.md', instance: 'docs/agents/issue-tracker.md' },
      { template: 'templates/agents/domain.md', instance: 'docs/agents/domain.md' },
      { template: 'templates/agents/execution.md', instance: 'docs/agents/execution.md' },
    ],
  },
  {
    id: 'validator-checks',
    mode: 'functions',
    instanceDir: 'scripts/checks',
    templateDir: 'templates/validator/checks',
    instanceOnlyMarker: '本仓自加',
    // 模板有、本仓刻意不装:显式声明。不写在这里的模板独有件会被当成盲区报出——
    // 原先只遍历实例侧,模板独有的件永远不入检,删坏了也没人知道。
    templateOnly: ['doc-format.mjs'],
  },
  {
    id: 'runtime-helpers',
    mode: 'bytes',
    pairs: [
      { template: 'templates/runtime/automation-policy.mjs', instance: 'scripts/automation-policy.mjs' },
      { template: 'templates/runtime/platform-observer.mjs', instance: 'scripts/platform-observer.mjs' },
      { template: 'templates/runtime/control-plane.mjs', instance: 'scripts/control-plane.mjs' },
      { template: 'templates/runtime/merge-executor.mjs', instance: 'scripts/merge-executor.mjs' },
      { template: 'templates/runtime/task-record.mjs', instance: 'scripts/task-record.mjs' },
      { template: 'templates/runtime/checks/automation-policy.test.mjs', instance: 'scripts/checks/automation-policy.test.mjs' },
      { template: 'templates/runtime/checks/platform-observer.test.mjs', instance: 'scripts/checks/platform-observer.test.mjs' },
      { template: 'templates/runtime/checks/control-plane.test.mjs', instance: 'scripts/checks/control-plane.test.mjs' },
      { template: 'templates/runtime/checks/merge-executor.test.mjs', instance: 'scripts/checks/merge-executor.test.mjs' },
      { template: 'templates/runtime/checks/task-record.test.mjs', instance: 'scripts/checks/task-record.test.mjs' },
    ],
  },
];

export const config = {
  pairs: FAMILIES.find((family) => family.mode === 'sections').pairs,
  absorbedMarker: '本仓吸收进来',
  optionalMarker: OPTIONAL_ANY,
};

const H = /^#{2,3}\s+\S/;
const norm = (line) => line.trim().replace(/\s+/g, ' ');

/** 收集节标题;跳过缩进在可选段标记之间的节。返回 [{title, line}]。 */
function headings(lines) {
  const out = [];
  let inOptional = false;
  lines.forEach((line, i) => {
    if (config.optionalMarker.test(line)) {
      inOptional = !inOptional;
      return;
    }
    if (inOptional) return;
    if (H.test(line)) out.push({ title: norm(line), line: i });
  });
  return out;
}

/** 全部节标题,不跳可选段——用于「模板是否出现过这个节」的判定。 */
function allHeadings(lines) {
  return lines.filter((l) => H.test(l)).map((l) => ({ title: norm(l) }));
}

export const checks = [
  {
    id: 'agents-parity',
    kind: 'structural',
    hint: '模板加了节就同步实例;实例独有的节须就近写「本仓吸收进来」自述;可选段内的节按装配参数取舍',
    floor: 5,
    face: ['templates/agents/'],
    discover: (ctx) =>
      ctx.files(/^templates\/agents\/.*\.md$/).filter((f) => !f.endsWith('/SLOTS.md')),
    run(ctx) {
      const cfg = ctx.config?.pairs ? ctx.config : config;
      const out = [];
      for (const { template, instance } of cfg.pairs) {
        if (!existsSync(join(ctx.root, template))) {
          throw new Error(`模板缺失:${template}(配对数与语料面不一致)`);
        }
        if (!existsSync(join(ctx.root, instance))) {
          out.push({ file: instance, loc: 1, msg: `实例缺失(模板 ${template} 已存在)` });
          continue;
        }
        const required = headings(ctx.lines(template)).map((h) => h.title);
        const instLines = ctx.lines(instance);
        const instHeads = headings(instLines);
        const have = new Set(instHeads.map((h) => h.title));

        for (const title of required) {
          if (!have.has(title)) {
            out.push({ file: instance, loc: 1, msg: `缺模板的非可选节「${title}」(模板:${template})` });
          }
        }

        // 实例独有的节:须就近自述来源,否则是无主内容。
        // 注意基准是「模板**任何位置**出现过的节」——含位于可选段内的节:
        // 装配参数把某个可选段打开时,实例会合法地多出这一节,那不是无主内容(实测踩到,误报过)。
        const tplAll = new Set(allHeadings(ctx.lines(template)).map((h) => h.title));
        instHeads.forEach((h, idx) => {
          if (tplAll.has(h.title)) return;
          const end = instHeads[idx + 1]?.line ?? instLines.length;
          const body = instLines.slice(h.line + 1, end).join('\n');
          if (!body.includes(cfg.absorbedMarker)) {
            out.push({
              file: instance,
              loc: h.line + 1,
              msg: `实例独有的节「${h.title}」未就近标注「${cfg.absorbedMarker}」(无主内容会被当成漂移)`,
            });
          }
        });
      }
      return out;
    },
  },
];
