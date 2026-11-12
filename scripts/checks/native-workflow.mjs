// 本仓自加: native workflow pack 的发现面与英文正文判定。
// 该判定避免只检查入口存在,却漏掉缺失叶技能、坏 frontmatter 或未翻译正文。
//
// 名册真值只有一份:skills/workflow/CAPABILITIES.json。本件**不再持有名单副本**——
// 原先两张硬编码表(28 个叶技能 + 12 条非原生能力)必须与 JSON 逐条相等,
// 改一次名册要改三处(目录、本件数组、JSON),而 README 与技能文档里的副本无人判。
// 现在改为「盘上文件 ↔ 矩阵条目」双向一致;防「悄悄收缩」只靠下面两个数量下限。

import { STAMP_LINE, STAMP_VALUE } from './_support.mjs';

const ROOT_FILE = 'skills/workflow/SKILL.md';
const CAPABILITY_FILE = 'skills/workflow/CAPABILITIES.json';
const STAGE_TEMPLATE_ROOT = 'templates/stage-skills/';
const FILE_RE = /^skills\/workflow\/(?:SKILL\.md|[^/]+\/SKILL\.md|CAPABILITIES\.json)$/;
const CJK = /[\u4e00-\u9fff]/;
const IMPLEMENTATIONS = new Set(['native', 'stage', 'host-dependent', 'missing', 'partial']);
const DISCOVERY = new Set(['verified', 'unknown', 'not-run']);
const DEPENDENCIES = new Set(['ready', 'missing', 'unknown', 'not-applicable']);
const RUNTIME = new Set(['passed', 'failed', 'blocked', 'unknown', 'not-run']);

export const config = {
  // 只防「悄悄收缩」,不列名字:名册改了不必动这里;真删掉一项时才动,并须在报告里给理由。
  // 29 -> 28:#52 合并 reflect 与 retro;28 -> 27:#53 合并 codebase-design 进 architect;
  // 27 -> 29:新增 delivery-watch 与 invariant-verification 两个 native 技能。
  nativeFloor: 29,      // skills/workflow 下的 SKILL.md 数(含入口)
  nonNativeFloor: 12,   // 矩阵里 implementation !== 'native' 的条目数
};

function frontmatter(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return null;
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  return end < 0 ? null : lines.slice(1, end);
}

function field(block, name) {
  const line = block.find((item) => item.startsWith(`${name}:`));
  return line ? line.slice(name.length + 1).trim().replace(/^"(.*)"$/, '$1') : null;
}

function expectedName(file) {
  return file === ROOT_FILE ? 'agent-workflow' : file.split('/').at(-2);
}

/** 印章行须指向本文件自身,且印章值形状合法。语法住在 _support.mjs。 */
function stampMatches(line, file) {
  const hit = STAMP_LINE.exec(line);
  return Boolean(hit) && hit[1] === file && STAMP_VALUE.test(hit[2]);
}

/** 阶段能力的 asset 是**装配落点**(`<本地进程目录>/skills/<名>/SKILL.md`),取其名。 */
function stageName(asset) {
  if (typeof asset !== 'string') return null;
  const parts = asset.split('/');
  if (parts.length < 2 || parts.at(-1) !== 'SKILL.md') return null;
  const name = parts.at(-2);
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) ? name : null;
}

export const checks = [
  {
    id: 'native-workflow-pack',
    kind: 'structural',
    hint: 'Keep the native workflow file set complete, English, stamped, and routable.',
    floor: config.nativeFloor + 1, // 语料含 CAPABILITIES.json
    face: ['skills/workflow/'],
    discover: (ctx) => ctx.files(FILE_RE),
    run(ctx, corpus) {
      const out = [];
      const actual = new Set(corpus);
      const skillsOnDisk = corpus.filter((file) => file.endsWith('/SKILL.md')).sort();
      if (!actual.has(ROOT_FILE)) out.push({ file: ROOT_FILE, loc: 1, msg: `Missing native workflow file: ${ROOT_FILE}` });
      if (!actual.has(CAPABILITY_FILE)) out.push({ file: CAPABILITY_FILE, loc: 1, msg: 'Missing capability matrix.' });

      // 盘上每一份 SKILL.md 都过形态判定——不依赖矩阵说了什么。
      for (const file of skillsOnDisk) {
        const text = ctx.lines(file).join('\n');
        const block = frontmatter(text);
        if (!block) {
          out.push({ file, loc: 1, msg: 'Missing frontmatter.' });
          continue;
        }
        const name = field(block, 'name');
        if (name !== expectedName(file)) out.push({ file, loc: 1, msg: `Frontmatter name must be ${expectedName(file)}.` });
        const description = field(block, 'description');
        if (!description || description.length > 1024 || CJK.test(description)) {
          out.push({ file, loc: 1, msg: 'Description must be English and no longer than 1024 characters.' });
        }
        for (const section of ['When to use', 'How to use', 'Boundaries']) {
          if (!new RegExp(`^##\\s+${section}\\s*$`, 'm').test(text)) {
            out.push({ file, loc: 1, msg: `Missing section: ${section}.` });
          }
        }
        if (file === ROOT_FILE && !/^##\s+Route\s*$/m.test(text)) out.push({ file, loc: 1, msg: 'The router must define a Route section.' });
        const stamps = text.split(/\r?\n/).filter((line) => line.includes('scaffold-stamp:'));
        if (stamps.length !== 1 || !stampMatches(stamps[0] ?? '', file)) out.push({ file, loc: 1, msg: 'Stamp is missing or does not match the source path.' });
        const body = text.split(/\r?\n/).filter((line) => !line.includes('scaffold-stamp:')).join('\n');
        if (CJK.test(body)) out.push({ file, loc: 1, msg: 'Skill body must be English.' });
        if (/\{\{[^}]+\}\}/.test(body)) out.push({ file, loc: 1, msg: 'Unresolved slot remains in the skill body.' });
        if (/Assembly guide|装配指引/.test(body)) out.push({ file, loc: 1, msg: 'Assembly instructions must not be in the skill body.' });
      }

      if (!actual.has(CAPABILITY_FILE)) return out;
      let matrix;
      try {
        matrix = JSON.parse(ctx.text(CAPABILITY_FILE));
      } catch (error) {
        out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Capability matrix is invalid JSON: ${error.message}` });
        return out;
      }
      const entries = matrix?.capabilities;
      if (matrix?.schemaVersion !== 2 || !Array.isArray(entries)) {
        out.push({ file: CAPABILITY_FILE, loc: 1, msg: 'Capability matrix must declare schemaVersion 2 and a capabilities array.' });
        return out;
      }

      const ids = new Set();
      const nativeAssets = new Set();
      for (const entry of entries) {
        if (!entry || typeof entry.id !== 'string' || !entry.id.trim() || ids.has(entry.id)) {
          out.push({ file: CAPABILITY_FILE, loc: 1, msg: 'Capability ids must be unique non-empty strings.' });
          continue;
        }
        ids.add(entry.id);
        if (Object.hasOwn(entry, 'status')) {
          out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Capability ${entry.id} still uses the legacy status field.` });
        }
        if (!IMPLEMENTATIONS.has(entry.implementation)) {
          out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Unknown capability implementation for ${entry.id}.` });
        }
        if (!DISCOVERY.has(entry.discovery)) {
          out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Unknown capability discovery state for ${entry.id}.` });
        }
        if (!DEPENDENCIES.has(entry.dependencies)) {
          out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Unknown capability dependency state for ${entry.id}.` });
        }
        if (!RUNTIME.has(entry.runtime)) {
          out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Unknown capability runtime state for ${entry.id}.` });
        }
        if (!((typeof entry.asset === 'string' && entry.asset.trim()) || entry.asset === null)) {
          out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Capability asset must be a path or null for ${entry.id}.` });
        }
        if (['native', 'stage'].includes(entry.implementation) && !(typeof entry.asset === 'string' && entry.asset.trim())) {
          out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Capability ${entry.id} requires an asset path for ${entry.implementation} implementation.` });
        }
        if (!Array.isArray(entry.evidence) || entry.evidence.some((item) => typeof item !== 'string' || !item.trim())) {
          out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Capability evidence must be an array of non-empty paths for ${entry.id}.` });
        }
        if (entry.runtime === 'passed' && (entry.discovery !== 'verified' || !['ready', 'not-applicable'].includes(entry.dependencies) || !Array.isArray(entry.evidence) || entry.evidence.length === 0)) {
          out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Capability ${entry.id} cannot be runtime passed without verified discovery, ready dependencies, and evidence.` });
        }
        if (entry.implementation === 'native') nativeAssets.add(entry.asset);
      }

      // 双向:矩阵声明的 native ↔ 盘上的 SKILL.md。任一侧多出来都报。
      for (const asset of nativeAssets) {
        if (!actual.has(asset)) out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Native skill is declared in the matrix but missing on disk: ${asset}` });
      }
      for (const file of skillsOnDisk) {
        if (!nativeAssets.has(file)) out.push({ file, loc: 1, msg: `Native skill is on disk but undeclared in the matrix: ${file}` });
      }

      // 数量下限:名册收窄必须显式改这两条,不能靠删条目悄悄缩。
      const nonNativeCount = entries.length - nativeAssets.size;
      if (skillsOnDisk.length < ctx.config.nativeFloor) {
        out.push({ file: ROOT_FILE, loc: 1, msg: `Native pack shrank to ${skillsOnDisk.length} skills (floor ${ctx.config.nativeFloor}); narrow it only by changing the floor, with a reason.` });
      }
      if (nonNativeCount < ctx.config.nonNativeFloor) {
        out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Non-native capabilities shrank to ${nonNativeCount} entries (floor ${ctx.config.nonNativeFloor}); narrow it only by changing the floor, with a reason.` });
      }

      // 非 native 条目的落点须真有着落:stage 对模板目录,带路径的其余族对仓内路径。
      for (const entry of entries) {
        if (entry.implementation === 'stage') {
          const name = stageName(entry.asset);
          if (!name) {
            out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Stage capability ${entry.id} must point at <dir>/skills/<name>/SKILL.md, got ${entry.asset}.` });
          } else if (!ctx.all.some((file) => file.startsWith(`${STAGE_TEMPLATE_ROOT}${name}/`))) {
            out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Stage capability ${entry.id} points at ${entry.asset}, but ${STAGE_TEMPLATE_ROOT}${name}/ does not exist.` });
          }
          continue;
        }
        if (entry.implementation === 'native') continue;
        if (typeof entry.asset !== 'string' || !entry.asset.trim()) continue;
        if (!ctx.all.some((file) => file === entry.asset || file.startsWith(entry.asset))) {
          out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Capability ${entry.id} asset does not exist: ${entry.asset}` });
        }
      }
      return out;
    },
  },
];
