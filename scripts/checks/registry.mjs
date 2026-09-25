// scaffold-stamp: agent-scaffold/templates/validator/checks/registry.mjs@9081221

/**
 * 登记类:登记表 ↔ 使用面**双向**一致,且范围内无归属盲区。
 * 双向一致都判:用了未登记(违规)、登记了未用(违规)。
 * 「范围内无归属盲区」不归本件,归 `ownership` 件(强制归类);两件配合覆盖登记表全貌。
 *
 * 归属来自登记表**自身声明的范围**,不来自本件的硬编码前缀表——
 * 加第三张登记表只须在 config 追加一条,判定逻辑不动。
 * 硬编码前缀表的毛病:未列出的新目录会落到某个「默认表」上,判定看似正常实则错判。
 */
const SLOT_RE = /\{\{([a-z0-9]+(?:-[a-z0-9]+)*)\}\}/g;

export const config = {
  // 归属 = 各表自身声明的范围;加一张表只加一条配置,不落默认前缀表。
  // 说明件/自测夹具里出现的示例写法不算使用面,故逐表登记 exempt。
  registries: [
    {
      file: 'templates/agents/SLOTS.md',
      scope: ['templates/agents/'],
      section: '槽位登记|印章槽',
    },
    {
      file: 'templates/SLOTS.md',
      scope: ['templates/skill/', 'templates/plugin/'],
      section: '槽位登记|印章槽',
      exempt: ['templates/plugin/README.md'],
    },
    {
      file: 'templates/validator/SLOTS.md',
      scope: ['templates/validator/'],
      section: '槽位登记|印章槽',
      exempt: ['templates/validator/checks/registry.test.mjs'],
    },
    {
      file: 'templates/hooks/SLOTS.md',
      scope: ['templates/hooks/'],
      section: '槽位登记',
      reuse: [{ file: 'templates/agents/SLOTS.md', section: '槽位登记|印章槽' }],
    },
  ],
};

function parseRegistry(ctx, reg) {
  const sectionRe = new RegExp(reg.section);  const slots = new Map();
  let inSection = false;
  ctx.lines(reg.file).forEach((line, i) => {
    const h = line.match(/^#{2,}\s*(.+?)\s*$/);
    if (h) {
      inSection = sectionRe.test(h[1]);
      return;
    }
    if (!inSection || !line.trimStart().startsWith('|')) return;
    const firstCell = (line.split('|')[1] ?? '').trim();
    if (/^:?-{3,}:?$/.test(firstCell)) return; // 表格分隔行
    for (const m of firstCell.matchAll(SLOT_RE)) if (!slots.has(m[1])) slots.set(m[1], i + 1);
  });
  return slots;
}

export const checks = [
  {
    id: 'registry-consistency',
    kind: 'registry',
    hint: '补登记表条目,或删掉使用面的残留槽位;两侧必须同名',
    discover: (ctx) => ctx.all,
    run(ctx) {
      const registries = ctx.config.registries ?? [];
      if (registries.length === 0) throw new Error('登记表声明为空,登记判定失去意义');
      const out = [];
      for (const reg of registries) {
        const own = parseRegistry(ctx, reg);
        if (own.size === 0) throw new Error(`登记表未解析出任何槽位(表结构漂移?):${reg.file}`);
        // 复用槽:来源表的声明只**放行**「用了未登记」,不参与「登记了未用」——
        // 否则本表会被迫使用他表全部槽位,复用就变成了全量搬入。
        const declared = new Set(own.keys());
        for (const donor of reg.reuse ?? []) {
          const donorSlots = parseRegistry(ctx, donor);
          if (donorSlots.size === 0) throw new Error(`复用槽来源表未解析出任何槽位(表结构漂移?):${donor.file}`);
          for (const slot of donorSlots.keys()) declared.add(slot);
        }
        const used = new Map();
        const exempt = reg.exempt ?? [];
        for (const f of ctx.all) {
          if (!reg.scope.some((s) => f.startsWith(s))) continue;
          // 登记表本身可能就住在自己的范围内,表行的槽位不是「使用面」——不剔除则「登记了未用」永不自曝。
          if (f === reg.file) continue;
          if (exempt.some((p) => f === p || (p.endsWith('/') && f.startsWith(p)))) continue;
          ctx.lines(f).forEach((line, i) => {
            for (const m of line.matchAll(SLOT_RE)) {
              if (!used.has(m[1])) used.set(m[1], []);
              used.get(m[1]).push({ file: f, line: i + 1 });
            }
          });
        }
        // 范围落空即故障:范围声明没匹配到任何使用面,本件在空转——与「判定看似正常实则错判」同源的失败模式。
        if (used.size === 0) {
          throw new Error(`登记表 ${reg.file} 的范围 [${reg.scope.join(', ')}] 内没有任何槽位使用面,范围声明落空`);
        }
        for (const [slot, occ] of used) {
          if (declared.has(slot)) continue;
          const first = new Map();
          for (const o of occ) if (!first.has(o.file)) first.set(o.file, o.line);
          for (const [file, line] of first) {
            out.push({ file, loc: line, msg: `使用了未在 ${reg.file} 登记的槽位 {{${slot}}}` });
          }
        }
        for (const [slot, line] of own) {
          if (used.has(slot)) continue;
          out.push({ file: reg.file, loc: `{{${slot}}}`, msg: `登记于第 ${line} 行,但使用面无任何出现` });
        }
      }
      return out;
    },
  },
];
