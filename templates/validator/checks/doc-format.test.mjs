// scaffold-stamp: agent-scaffold/templates/validator/checks/doc-format.test.mjs@{{template-commit}}
// 装配指引(填毕删本段):照本件为每个判定件补一支同形自测;跑法 `node --test scripts/checks/*.test.mjs`。

/**
 * 判定件自测:格式类,双向对抗。
 * 规格唯一权威是同目录 FORMAT.md;本件逐条把它编成夹具——正例必须零违规,每类反例必须报出。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync as mkdtempRaw, mkdirSync, writeFileSync, rmSync } from 'node:fs';

// 自测夹具建在系统 Temp 下,进程退出时统一清理——否则每跑一次自测就留一批目录,
// 积少成多会拖慢全盘扫描(实测数天内堆到数十万)。
const FIXTURES = new Set();
// 影子包一层:调用点一字不改,凡经此建的夹具目录都登记在案。
const mkdtempSync = (prefix) => {
  const dir = mkdtempRaw(prefix);
  FIXTURES.add(dir);
  return dir;
};
process.once('exit', () => {
  for (const dir of FIXTURES) rmSync(dir, { recursive: true, force: true });
});
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createContext } from '../validate.mjs';
import { checks as docFormat } from './doc-format.mjs';

const CONFIG = {
  manifest: 'm.json',
  requiredSections: { proposed: ['方案', '验收判据', '风险'], implemented: ['决定', '后果'], rejected: [] },
  firstSection: '问题',
  mandatorySections: ['被否选项'],
  forbiddenSections: { implemented: ['方案', '计划', '迁移计划', '验收判据'] },
  statusKey: 'Status',
  exemptionMarker: '<!-- doc-format: alternatives-not-recorded -->',
};

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-doc-format-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

function run(root, config = CONFIG) {
  const check = docFormat.find((c) => c.id === 'doc-format');
  assert.ok(check, '判定件不存在:doc-format');
  const ctx = createContext(root, new Set(), config);
  return check.run(ctx, check.discover(ctx));
}

const doc = (state, sections, extra = '') =>
  `# 某决策\n\nStatus: ${state}${extra}\n\n${sections.map((s) => `## ${s}\n正文\n`).join('\n')}`;

test('doc-format:合规文档零违规(三态各一例)', () => {
  const root = fixture({
    'm.json': JSON.stringify({ 'a.md': 'proposed', 'b.md': 'implemented', 'c.md': 'rejected' }) + '\n',
    'a.md': doc('proposed', ['问题', '方案', '验收判据', '风险', '被否选项']),
    'b.md': doc('implemented', ['问题', '决定', '后果', '被否选项']),
    'c.md': doc('rejected', ['问题', '被否选项']),
  });
  assert.deepEqual(run(root), []);
});

test('doc-format:头三行文法逐条可报', () => {
  const root = fixture({
    'm.json': JSON.stringify({ 'a.md': 'rejected' }) + '\n',
    'a.md': '标题不是一级标题\nStatus: rejected\n\n## 问题\n## 被否选项\n',
  });
  const found = run(root);
  assert.ok(found.some((f) => /第 1 行须为一级标题/.test(f.msg)));
  assert.ok(found.some((f) => /第 2 行须为空行/.test(f.msg)));
});

test('doc-format:状态行必须是第 3 行且全文件唯一', () => {
  const root = fixture({
    'm.json': JSON.stringify({ 'a.md': 'rejected' }) + '\n',
    'a.md': `# 某决策\n\nStatus: rejected\n\n## 问题\n\nStatus: rejected\n\n## 被否选项\n`,
  });
  assert.ok(run(root).some((f) => /状态行须全文件唯一,实测 2 处/.test(f.msg)));
});

test('doc-format:态不符文法要报出(清单说 rejected,正文写 proposed)', () => {
  const root = fixture({
    'm.json': JSON.stringify({ 'a.md': 'rejected' }) + '\n',
    'a.md': doc('proposed', ['问题', '被否选项']),
  });
  assert.ok(run(root).some((f) => /第 3 行须为状态行/.test(f.msg)));
});

test('doc-format:首节必须是固定首节', () => {
  const root = fixture({
    'm.json': JSON.stringify({ 'a.md': 'rejected' }) + '\n',
    'a.md': doc('rejected', ['背景', '被否选项']),
  });
  assert.ok(run(root).some((f) => /首个二级节须为「问题」/.test(f.msg)));
});

test('doc-format:按态必需节缺失要报出', () => {
  const root = fixture({
    'm.json': JSON.stringify({ 'a.md': 'proposed' }) + '\n',
    'a.md': doc('proposed', ['问题', '被否选项']),
  });
  const msgs = run(root).map((f) => f.msg);
  assert.ok(msgs.some((m) => /缺必需节「方案」/.test(m)));
  assert.ok(msgs.some((m) => /缺必需节「验收判据」/.test(m)));
  assert.ok(msgs.some((m) => /缺必需节「风险」/.test(m)));
});

test('doc-format:跨态强制节缺失要报出,带豁免标记则不报', () => {
  const missing = fixture({
    'm.json': JSON.stringify({ 'a.md': 'rejected' }) + '\n',
    'a.md': doc('rejected', ['问题']),
  });
  assert.ok(run(missing).some((f) => /缺跨态强制节「被否选项」/.test(f.msg)));
  const exempted = fixture({
    'm.json': JSON.stringify({ 'a.md': 'rejected' }) + '\n',
    'a.md': `${doc('rejected', ['问题'])}\n${CONFIG.exemptionMarker}\n`,
  });
  assert.deepEqual(run(exempted), []);
});

test('doc-format:已实现态出现提案期措辞要报出(态间迁移未改写)', () => {
  const root = fixture({
    'm.json': JSON.stringify({ 'a.md': 'implemented' }) + '\n',
    'a.md': doc('implemented', ['问题', '决定', '后果', '被否选项', '方案']),
  });
  assert.ok(run(root).some((f) => /禁用节「方案」/.test(f.msg)));
});

test('doc-format:代码围栏内的示例节不算结构', () => {
  const root = fixture({
    'm.json': JSON.stringify({ 'a.md': 'rejected' }) + '\n',
    'a.md': `# 某决策\n\nStatus: rejected\n\n## 问题\n\n\`\`\`\n## 方案\n\`\`\`\n\n## 被否选项\n`,
  });
  assert.deepEqual(run(root), []);
});

test('doc-format:清单缺失 / 为空 / 态未声明,都算故障而非零违规', () => {
  assert.throws(() => run(fixture({ 'a.md': doc('rejected', ['问题', '被否选项']) })), /格式清单缺失/);
  assert.throws(() => run(fixture({ 'm.json': '{}\n' })), /格式清单为空/);
  assert.throws(
    () => run(fixture({ 'm.json': JSON.stringify({ 'a.md': 'unknown-state' }) + '\n', 'a.md': doc('rejected', []) })),
    /未在 requiredSections 声明/,
  );
});

test('doc-format:清单条目指向不存在的文件要报出', () => {
  const root = fixture({ 'm.json': JSON.stringify({ 'ghost.md': 'rejected' }) + '\n' });
  assert.ok(run(root).some((f) => /指向的文件不存在:ghost\.md/.test(f.msg)));
});
