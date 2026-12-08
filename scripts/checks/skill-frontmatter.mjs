// 本仓自加(不在装配模板内):孵化技能的形态判定。
// 技能的 frontmatter 是路由依据,写歪等于技能失联;三段正文缺一段,就没有执行结构可循。
import { parseSkillFrontmatter } from './skill-metadata.mjs';

export const config = {
  // setup仅接入元数据;阶段与孵化技能仍执行原有正文规则。
  scopes: ['incubator/', 'templates/stage-skills/', 'skills/setup/'],
  sectionGroups: [['何时使用', 'When to use'], ['怎么用', 'How to use'], ['边界', 'Boundaries']],
  nameRe: /^[a-z0-9]+(-[a-z0-9]+)*$/,
  descMax: 1024,
  cjk: /[\u4e00-\u9fff]/,
};
const SETUP_FILE = 'skills/setup/SKILL.md';
const SKILL_FILE = /^(?:(?:incubator|templates\/stage-skills)\/[^/]+|skills\/setup)\/SKILL\.md$/;

export const checks = [
  {
    id: 'skill-frontmatter',
    kind: 'structural',
    hint: '按 templates/skill/SKILL.md 的槽位规则补齐:name 用 kebab 小写,description 英文且不超过 1024,正文含 何时使用 / 怎么用 / 边界,不留槽位与装配指引',
    floor: 5,
    face: ['templates/stage-skills/'],
    discover: (ctx) => ctx.files(SKILL_FILE),
    run(ctx, corpus) {
      const { sectionGroups, nameRe, descMax, cjk } = ctx.config;
      const out = [];
      for (const file of corpus) {
        const text = ctx.lines(file).join('\n');
        const metadata = parseSkillFrontmatter(text);
        if (!metadata.present) {
          out.push({ file, loc: 1, msg: '缺少 frontmatter 块(首行须为 ---,并有一条闭合行)' });
          continue;
        }
        if (metadata.errors.length) {
          out.push(...metadata.errors.map(error => ({ ...error, file })));
          continue;
        }
        const { name, description: desc } = metadata.fields;
        if (!nameRe.test(name) || name.length > 64) {
          out.push({ file, loc: 1, msg: `name「${name}」不合规:须为小写 kebab,不以连字符起止,不出现连续连字符,长度不超过 64` });
        } else if (file.split('/').at(-2) !== name) {
          out.push({ file, loc: 1, msg: `name「${name}」与目录名不一致;目录名必须与 name 相同,否则装配后路由不到` });
        }
        if (desc.length > descMax) {
          out.push({ file, loc: 1, msg: `description 长 ${desc.length},超过 ${descMax}` });
        } else if (cjk.test(desc)) {
          out.push({ file, loc: 1, msg: 'description 含中日韩字符;约定用英文,触发词写成英文说法' });
        }
        if (file === SETUP_FILE) continue;
        for (const group of sectionGroups) {
          if (!group.some((section) => new RegExp(`^##\\s+${section}\\s*$`, 'm').test(text))) {
            out.push({ file, loc: 1, msg: `正文缺少「${group[0]}」段; English equivalent: ${group[1]}` });
          }
        }
        // 印章行按语法带 {@{{template-commit}}};它是模板出处注记,不是未填槽位,判残留时先剔掉该行。
        const body = text.split('\n').filter((line) => !line.includes('scaffold-stamp:')).join('\n');
        if (/\{\{[^}]+\}\}/.test(body)) {
          out.push({ file, loc: 1, msg: '残留 {{槽位}};技能正文装配后不应带槽位' });
        }
        if (/装配指引/.test(text)) {
          out.push({ file, loc: 1, msg: '残留装配指引注释;那是给装配者的现场说明,不进正文' });
        }
      }
      return out;
    },
  },
];
