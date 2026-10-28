// 本仓自加: native workflow pack 的发现面与英文正文判定。
// 该判定避免只检查入口存在,却漏掉缺失叶技能、坏 frontmatter 或未翻译正文。

const ROOT_FILE = 'skills/workflow/SKILL.md';
const CAPABILITY_FILE = 'skills/workflow/CAPABILITIES.json';
const LEAVES = [
  'arena',
  'architect',
  'benchmark',
  'blast-radius',
  'code-review',
  'codebase-design',
  'correct',
  'create-verification',
  'diagnose',
  'domain-modeling',
  'figure-it-out',
  'how',
  'interrogate',
  'maintain-verification',
  'prototype',
  'recall',
  'reflect',
  'refactor',
  'research',
  'show-me-your-work',
  'swarm',
  'tdd',
  'teach',
  'technical-writing',
  'unslop',
  'why',
];
const EXPECTED_SKILLS = [ROOT_FILE, ...LEAVES.map((name) => `skills/workflow/${name}/SKILL.md`)].sort();
const EXPECTED = [...EXPECTED_SKILLS, CAPABILITY_FILE].sort();
const FILE_RE = /^skills\/workflow\/(?:SKILL\.md|[^/]+\/SKILL\.md|CAPABILITIES\.json)$/;
const CJK = /[\u4e00-\u9fff]/;

export const config = {
  requiredFiles: EXPECTED,
  expectedSkills: EXPECTED_SKILLS,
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

function expectedStamp(file) {
  const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^<!-- scaffold-stamp: agent-scaffold/${escaped}@(\\{\\{template-commit\\}\\}|[a-f0-9]{7,40}(?:\\+dirty)?) -->$`);
}

export const checks = [
  {
    id: 'native-workflow-pack',
    kind: 'structural',
    hint: 'Keep the native workflow file set complete, English, stamped, and routable.',
    floor: EXPECTED.length,
    face: ['skills/workflow/'],
    discover: (ctx) => ctx.files(FILE_RE),
    run(ctx, corpus) {
      const out = [];
      const actual = new Set(corpus);
      for (const file of EXPECTED) {
        if (!actual.has(file)) out.push({ file: ROOT_FILE, loc: 1, msg: `Missing native workflow file: ${file}` });
      }
      for (const file of corpus) {
        if (!EXPECTED.includes(file)) out.push({ file, loc: 1, msg: `Unexpected native workflow file: ${file}` });
      }
      for (const file of EXPECTED_SKILLS) {
        if (!actual.has(file)) continue;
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
        if (stamps.length !== 1 || !expectedStamp(file).test(stamps[0] ?? '')) out.push({ file, loc: 1, msg: 'Stamp is missing or does not match the source path.' });
        const body = text.split(/\r?\n/).filter((line) => !line.includes('scaffold-stamp:')).join('\n');
        if (CJK.test(body)) out.push({ file, loc: 1, msg: 'Skill body must be English.' });
        if (/\{\{[^}]+\}\}/.test(body)) out.push({ file, loc: 1, msg: 'Unresolved slot remains in the skill body.' });
        if (/Assembly guide|装配指引/.test(body)) out.push({ file, loc: 1, msg: 'Assembly instructions must not be in the skill body.' });
      }
      if (actual.has(CAPABILITY_FILE)) {
        let matrix;
        try {
          matrix = JSON.parse(ctx.text(CAPABILITY_FILE));
        } catch (error) {
          out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Capability matrix is invalid JSON: ${error.message}` });
          matrix = null;
        }
        const entries = matrix?.capabilities;
        if (matrix?.schemaVersion !== 1 || !Array.isArray(entries)) {
          out.push({ file: CAPABILITY_FILE, loc: 1, msg: 'Capability matrix must declare schemaVersion 1 and a capabilities array.' });
        } else {
          const nativeAssets = new Set();
          const ids = new Set();
          for (const entry of entries) {
            if (!entry || typeof entry.id !== 'string' || ids.has(entry.id)) {
              out.push({ file: CAPABILITY_FILE, loc: 1, msg: 'Capability ids must be unique non-empty strings.' });
              continue;
            }
            ids.add(entry.id);
            if (!['native', 'stage', 'host-dependent'].includes(entry.status)) {
              out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Unknown capability status for ${entry.id}.` });
            }
            if (entry.status === 'native') nativeAssets.add(entry.asset);
          }
          for (const file of EXPECTED_SKILLS) {
            if (!nativeAssets.has(file)) out.push({ file: CAPABILITY_FILE, loc: 1, msg: `Native skill is missing from the capability matrix: ${file}` });
          }
        }
      }
      return out;
    },
  },
];
