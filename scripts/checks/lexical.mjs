// scaffold-stamp: agent-scaffold/templates/validator/checks/lexical.mjs@9081221

/**
 * 词汇类:禁用词根 + 允许区间。判的是「不该出现的词」,故发现面是全仓文本。
 * 收窄防护:词根表缺失 / 为空 / 含非法词根,一律算校验器自身故障(退 2),不静默放行。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const config = {
  rootsFile: 'scripts/external-names.txt',
  // 运行必需的环境事实:宿主固定入口文件名、清单目录名、技能目录路径,按区间整体放行
  allowPatterns: [
    'CLAUDE(?:\\.local)?\\.md',
    '\\.claude-plugin',
    '\\.qoder-plugin',
    '\\.claude[\\\\/]skills',
    '\\.github[\\\\/]',
    'github\.[a-z_]+',
    'GITHUB_[A-Z_]+',
    '\\.codex[\\\\/]skills',
    '\\.claude[\\\\/]',
    'CLAUDE_[A-Z_]+',
    'descriptionZh',
  ],
  // 只允许 README 的来源引用行,不放宽正文或其他文件。
  allowPatternsByFile: {
    'README.md': ['^\\[workflow-source\\]: https://github\\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/?$'],
  },
  // 豁免面:词根表自身(自动)与词汇判定件本身——它整篇就是允许清单的字面量,不豁免即自曝
  // 豁免面还含:冻结票况快照——它的字段值是本仓历史议题题名,属数据不是产品措辞
  exempt: ['scripts/checks/lexical.mjs', 'incubator/workflow-view/census.json'],
  // 本仓规则在全仓生效:产品内容、代理指令、门禁脚本一视同仁
  scanPrefixes: [''],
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
