// 本仓自加(不在装配模板内):双语 README 的阶段技能索引必须与实际资产一致。
export const config = {
  readonly: true,
};

const SKILL_LINK = /\]\(templates\/stage-skills\/([a-z0-9]+(?:-[a-z0-9]+)*)\/SKILL\.md\)/g;

export const checks = [
  {
    id: 'readme-skill-list',
    kind: 'registry',
    hint: '增删阶段技能时同步中英文 README 的阶段资产链接;安装脚本按模板目录发现技能,不再维护手工挂载清单',
    floor: 7,
    face: ['templates/stage-skills/'],
    discover: (ctx) => ctx.files(/^templates\/stage-skills\/[^/]+\/SKILL\.md$/),
    run(ctx, corpus) {
      const actual = [...new Set(corpus.map((f) => f.split('/').at(-2)))].sort();
      const out = [];
      for (const file of ['README.md', 'README-zh.md']) {
        const entries = ctx.lines(file).flatMap((line, index) =>
          [...line.matchAll(SKILL_LINK)].map((match) => ({ name: match[1], loc: index + 1 })),
        );
        if (entries.length === 0) {
          out.push({ file, loc: 1, msg: 'README 里找不到阶段技能索引' });
          continue;
        }
        const listed = new Set(entries.map((entry) => entry.name));
        for (const name of actual) {
          if (!listed.has(name)) out.push({ file, loc: entries[0].loc, msg: `阶段技能 ${name} 没列进阶段技能索引` });
        }
        for (const name of listed) {
          if (!actual.includes(name)) out.push({ file, loc: entries.find((entry) => entry.name === name).loc, msg: `阶段技能索引里的 ${name} 没有对应的技能目录` });
        }
      }
      return out;
    },
  },
];
