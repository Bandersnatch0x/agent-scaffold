// 本仓自加(不在装配模板内):README 的挂载清单与孵化区实际技能必须一致。
// 动因是实测:两次新增技能都只改了 README 的数目,漏改挂载清单,而清单才是真正决定挂不挂的那一行。
export const config = {
  readonly: true,
};

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const checks = [
  {
    id: 'readme-skill-list',
    kind: 'registry',
    hint: '增删孵化技能时同步 README「阶段技能挂载」里的 foreach 清单;只改数目不算改',
    floor: 5,
    face: ['incubator/'],
    discover: (ctx) => ctx.files(/^incubator\/[^/]+\/SKILL\.md$/),
    run(ctx, corpus) {
      const actual = [...new Set(corpus.map((f) => f.split('/')[1]))].sort();
      const readme = ctx.lines('README.md');
      const start = readme.findIndex((line) => /foreach \(\$n in /.test(line));
      if (start < 0) {
        return [{ file: 'README.md', loc: 1, msg: 'README 里找不到阶段技能挂载清单(foreach 行)' }];
      }
      const names = [...readme[start].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((n) => NAME.test(n));
      const listed = [...new Set(names)].sort();
      const out = [];
      for (const name of actual) {
        if (!listed.includes(name)) {
          out.push({ file: 'README.md', loc: start + 1, msg: `阶段技能 ${name} 没列进挂载清单;不列就不会被挂上` });
        }
      }
      for (const name of listed) {
        if (!actual.includes(name)) {
          out.push({ file: 'README.md', loc: start + 1, msg: `挂载清单里的 ${name} 没有对应的技能目录` });
        }
      }
      return out;
    },
  },
];
