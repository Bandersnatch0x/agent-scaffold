// scaffold-stamp: agent-scaffold/templates/validator/checks/doc-format.mjs@{{template-commit}}
// 装配指引(填毕删本段):按目标仓实情填 config(清单 + 按态节表 + 状态键),规格见同目录 FORMAT.md;
// 目标仓若无「带状态的文档」则整件删除。

/**
 * 结构类:带状态文档的**状态头 + 按态必需节**格式门禁。
 * 规格唯一权威是同目录 FORMAT.md;本件与它必须同源,改一处必须改另一处。
 *
 * 判的是文本形态,不判内容对错。态由清单给出——路径编码、态与目录是否一致不进本件。
 * 代码围栏内的内容不判:示例文本不是文档结构。
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const config = {
  manifest: 'docs/notes/manifest.json', // {{doc-format-manifest}}:{"<文档路径>":"<态>"}
  // {{doc-format-sections}}:态 → 该态的必需节标题数组(不含首节与跨态强制节)
  requiredSections: {
    proposed: ['方案', '验收判据', '风险'],
    implemented: ['决定', '后果'],
    rejected: [],
  },
  firstSection: '问题', // {{doc-format-first-section}}:首个二级节标题
  mandatorySections: ['被否选项'], // {{doc-format-mandatory-sections}}:跨态强制节
  // {{doc-format-forbidden-sections}}:态 → 该态禁用的节标题(态间迁移须改写完成)
  forbiddenSections: {
    implemented: ['方案', '计划', '迁移计划', '验收判据'],
  },
  statusKey: 'Status', // {{doc-format-status-key}}:状态行的键名
  exemptionMarker: '<!-- doc-format: alternatives-not-recorded -->', // 历史文档豁免标记
};

const H1_RE = /^#\s+\S/;
const H2_RE = /^##\s+(.+?)\s*$/;
const FENCE_RE = /^\s*```/;

/** 收集二级节标题:跳过代码围栏,返回 [{title, line}]。 */
function sections(lines) {
  const out = [];
  let inFence = false;
  lines.forEach((line, i) => {
    if (FENCE_RE.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const m = line.match(H2_RE);
    if (m) out.push({ title: m[1], line: i + 1 });
  });
  return out;
}

export const checks = [
  {
    id: 'doc-format',
    kind: 'structural',
    hint: '按 FORMAT.md 补齐状态头三行与按态必需节;态间迁移须先把提案期措辞改写掉',
    floor: 1,
    discover: (ctx) => {
      const manifestPath = ctx.config.manifest;
      if (!existsSync(join(ctx.root, manifestPath))) return [];
      let manifest;
      try {
        manifest = JSON.parse(ctx.text(manifestPath));
      } catch {
        return [manifestPath]; // 清单坏掉:留给 run 报故障,不静默空转
      }
      return Object.keys(manifest);
    },
    run(ctx, corpus) {
      const cfg = ctx.config;
      const manifestPath = cfg.manifest;
      if (!existsSync(join(ctx.root, manifestPath))) throw new Error(`格式清单缺失:${manifestPath}`);
      let manifest;
      try {
        manifest = JSON.parse(ctx.text(manifestPath));
      } catch (e) {
        throw new Error(`格式清单不可解析:${manifestPath}:${e.message}`);
      }
      if (Object.keys(manifest).length === 0) throw new Error('格式清单为空,格式判定失去意义');

      const out = [];
      for (const file of corpus) {
        if (!existsSync(join(ctx.root, file))) {
          out.push({ file: manifestPath, loc: file, msg: `清单条目指向的文件不存在:${file}` });
          continue;
        }
        const state = manifest[file];
        if (!(state in cfg.requiredSections)) {
          throw new Error(`清单里的态「${state}」未在 requiredSections 声明:${file};态表与清单必须同源`);
        }
        const lines = ctx.lines(file);
        const statusRe = new RegExp(`^${cfg.statusKey}:\\s*${state}(\\s*—.*)?$`);

        // 头三行文法
        if (!H1_RE.test(lines[0] ?? '')) out.push({ file, loc: 1, msg: '第 1 行须为一级标题(# <文档名>)' });
        if ((lines[1] ?? '') !== '') out.push({ file, loc: 2, msg: '第 2 行须为空行' });
        if (!statusRe.test(lines[2] ?? '')) {
          out.push({ file, loc: 3, msg: `第 3 行须为状态行,形如 ${cfg.statusKey}: ${state}(否决态可后接 — <原因>)` });
        }
        if ((lines[3] ?? '') !== '') out.push({ file, loc: 4, msg: '第 4 行须为空行' });
        const statusLines = lines.filter((l) => new RegExp(`^${cfg.statusKey}:`).test(l));
        if (statusLines.length !== 1) {
          out.push({ file, loc: 1, msg: `状态行须全文件唯一,实测 ${statusLines.length} 处` });
        }

        // 按态必需节 / 跨态强制节 / 按态禁用节
        const found = sections(lines);
        const titles = found.map((s) => s.title);
        const at = (title) => found.find((s) => s.title === title)?.line ?? 1;
        if (titles[0] !== cfg.firstSection) {
          out.push({ file, loc: 1, msg: `首个二级节须为「${cfg.firstSection}」,实测「${titles[0] ?? '(无二级节)'}」` });
        }
        for (const need of cfg.requiredSections[state]) {
          if (!titles.includes(need)) out.push({ file, loc: 1, msg: `态「${state}」缺必需节「${need}」` });
        }
        const exempt = cfg.exemptionMarker && ctx.text(file).includes(cfg.exemptionMarker);
        if (!exempt) {
          for (const need of cfg.mandatorySections) {
            if (!titles.includes(need)) out.push({ file, loc: 1, msg: `缺跨态强制节「${need}」` });
          }
        }
        for (const bad of cfg.forbiddenSections[state] ?? []) {
          if (titles.includes(bad)) {
            out.push({ file, loc: at(bad), msg: `态「${state}」禁用节「${bad}」(态间迁移须先把提案期措辞改写掉)` });
          }
        }
      }
      return out;
    },
  },
];
