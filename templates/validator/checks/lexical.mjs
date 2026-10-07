// scaffold-stamp: agent-scaffold/templates/validator/checks/lexical.mjs@{{template-commit}}
// 装配指引(填毕删本段):按目标仓实情填写下面 config;不需要本件则整件删除。

/**
 * 词汇类:禁用词根 + 允许区间。判的是「不该出现的词」,故发现面是全仓文本。
 * 收窄防护:词根表缺失 / 为空 / 含非法词根,一律算校验器自身故障(退 2),不静默放行。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const config = {
  rootsFile: 'scripts/external-names.txt', // {{lexical-roots-file}}
  allowPatterns: [], // {{lexical-allow-patterns}}:RegExp 源串数组,命中区间完全落其内则放行
  allowPatternsByFile: {}, // 可选:相对文件路径 → 正则源串数组,只放行该文件的指定区间
  // {{lexical-exempt}}:整份内容均为数据或署名时才使用文件豁免。
  // 单行来源等局部例外使用 allowPatternsByFile,不要连正文一起放行。
  exempt: [],
  // {{lexical-scan-prefixes}}:扫描面路径前缀数组。默认只管**会随装配分发的面**——
  // 脚手架仓自己的内部脚本不适用本规则,扫全仓会把它们误报(原型次跑即踩)。
  // 规则在全仓生效的仓则填 ['']。
  scanPrefixes: ['templates/'],
};

const TEXT_EXT = /\.(md|mjs|json|yaml|yml|txt)$/;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const under = (f, prefixes) => prefixes.some((p) => f.startsWith(p));

export const checks = [
  {
    id: 'forbidden-words',
    kind: 'lexical',
    hint: '换成自研措辞;确属运行必需的环境事实则在允许清单登记,署名面则在豁免面登记',
    floor: 5,
    discover: (ctx) => ctx.files(TEXT_EXT).filter((f) => {
      const { rootsFile, exempt, scanPrefixes } = ctx.config;
      if (!under(f, scanPrefixes ?? [''])) return false;
      const skip = [rootsFile, ...(exempt ?? [])];
      return !skip.some((p) => f === p || (p.endsWith('/') && f.startsWith(p)));
    }),
    run(ctx, corpus) {
      const { rootsFile, allowPatterns } = ctx.config;
      const abs = join(ctx.root, rootsFile);
      if (!existsSync(abs)) throw new Error(`词根表缺失:${rootsFile}`);
      const roots = [...new Set(
        readFileSync(abs, 'utf8').split(/\r?\n/)
          .map((l) => l.replace(/#.*$/, '').trim().toLowerCase())
          .filter(Boolean),
      )];
      if (roots.length === 0) throw new Error('词根表为空,词汇判定失去意义');
      const rootRes = [];
      for (const root of roots) {
        if (!/^[a-z0-9][a-z0-9.-]*[a-z0-9]$|^[a-z0-9]$/.test(root)) {
          throw new Error(`非法词根「${root}」(首尾须为小写字母或数字,否则词边界失效)`);
        }
        rootRes.push({ root, re: new RegExp(`\\b${escapeRe(root)}\\b`, 'gi') });
      }
      const allowRes = allowPatterns.map((p) => new RegExp(p, 'g'));
      const out = [];
      for (const f of corpus) {
        const fileAllowRes = [...allowRes, ...(ctx.config.allowPatternsByFile?.[f] ?? []).map((p) => new RegExp(p, 'g'))];
        ctx.lines(f).forEach((line, i) => {
          const allowed = [];
          for (const re of fileAllowRes) {
            for (const m of line.matchAll(re)) allowed.push([m.index, m.index + m[0].length]);
          }
          for (const { root, re } of rootRes) {
            for (const m of line.matchAll(re)) {
              const s = m.index;
              const e = s + m[0].length;
              if (allowed.some(([a, b]) => s >= a && e <= b)) continue;
              out.push({ file: f, loc: i + 1, msg: `命中禁用词根「${root}」(原文「${m[0]}」)` });
            }
          }
        });
      }
      return out;
    },
  },
];
