// 本仓自加(不在装配模板内):孵化技能的形态判定。
// 技能的 frontmatter 是路由依据,写歪等于技能失联;三段正文缺一段,就没有执行结构可循。
export const config = {
  // 技能母版已迁入装配路径:孵化区(未毕业的骨架)与 templates/stage-skills/(阶段技能)两处都受本件辖制
  scopes: ['incubator/', 'templates/stage-skills/'],
  sectionGroups: [['何时使用', 'When to use'], ['怎么用', 'How to use'], ['边界', 'Boundaries']],
  nameRe: /^[a-z0-9]+(-[a-z0-9]+)*$/,
  descMax: 1024,
  cjk: /[\u4e00-\u9fff]/,
};
const SKILL_FILE = /^(?:incubator|templates\/stage-skills)\/[^/]+\/SKILL\.md$/;

function frontmatter(text) {
  const all = String(text ?? '').split(/\r?\n/);
  if ((all[0] ?? '').trim() !== '---') return null;
  const end = all.findIndex((line, i) => i > 0 && line.trim() === '---');
  return end < 0 ? null : all.slice(1, end);
}

function field(block, key) {
  const line = block.find((l) => l.startsWith(`${key}:`));
  if (!line) return null;
  let value = line.slice(key.length + 1).trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
  return value;
}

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
        const block = frontmatter(text);
        if (!block) {
          out.push({ file, loc: 1, msg: '缺少 frontmatter 块(首行须为 ---,并有一条闭合行)' });
          continue;
        }
        const name = field(block, 'name');
        if (!name) {
          out.push({ file, loc: 1, msg: 'frontmatter 缺少 name' });
        } else if (!nameRe.test(name) || name.length > 64) {
          out.push({ file, loc: 1, msg: `name「${name}」不合规:须为小写 kebab,不以连字符起止,不出现连续连字符,长度不超过 64` });
        } else if (file.split('/').at(-2) !== name) {
          out.push({ file, loc: 1, msg: `name「${name}」与目录名不一致;目录名必须与 name 相同,否则装配后路由不到` });
        }
        const desc = field(block, 'description');
        if (!desc) {
          out.push({ file, loc: 1, msg: 'frontmatter 缺少 description;模型只凭这一句决定是否选用' });
        } else if (desc.length > descMax) {
          out.push({ file, loc: 1, msg: `description 长 ${desc.length},超过 ${descMax}` });
        } else if (cjk.test(desc)) {
          out.push({ file, loc: 1, msg: 'description 含中日韩字符;约定用英文,触发词写成英文说法' });
        }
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
