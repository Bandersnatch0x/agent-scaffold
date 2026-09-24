// scaffold-stamp: agent-scaffold/templates/validator/checks/budget.mjs@{{template-commit}}
// 装配指引(填毕删本段):按目标仓实情改 config;目标仓无预算需求则整件删除。

/**
 * 配额类:按清单给单文件体积封顶。防的是指令文件与文档随时间膨胀。
 * 只判上限,不判「离上限还有多少」——余量策略属团队约定,不是机械可判的事实。
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const config = {
  manifest: 'scripts/doc-budgets.json', // {{budget-manifest}}
  unit: 'bytes', // {{budget-unit}}:'bytes' 或 'words'
};

export const checks = [
  {
    id: 'size-budget',
    kind: 'budget',
    hint: '按 Relocate → Condense → Raise 处置;提额须在报告里给理由',
    discover: (ctx) => ctx.all,
    run(ctx) {
      const { manifest: manifestPath, unit } = ctx.config;
      const abs = join(ctx.root, manifestPath);
      if (!existsSync(abs)) throw new Error(`预算清单缺失:${manifestPath}`);
      const manifest = JSON.parse(ctx.text(manifestPath));
      if (Object.keys(manifest).length === 0) throw new Error('预算清单为空,配额判定失去意义');
      const out = [];
      for (const [path, ceiling] of Object.entries(manifest)) {
        if (!Number.isInteger(ceiling) || ceiling <= 0) {
          throw new Error(`预算上限非正整数:${path} → ${ceiling}`);
        }
        if (!existsSync(join(ctx.root, path))) {
          out.push({ file: manifestPath, loc: path, msg: `清单条目指向的文件不存在:${path}` });
          continue;
        }
        const raw = ctx.text(path);
        const actual = unit === 'words' ? raw.split(/\s+/).filter(Boolean).length : Buffer.byteLength(raw, 'utf8');
        if (actual > ceiling) {
          out.push({ file: path, loc: 1, msg: `${actual} ${unit} 超出上限 ${ceiling}(清单:${manifestPath})` });
        }
      }
      return out;
    },
  },
];
