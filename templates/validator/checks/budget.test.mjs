// scaffold-stamp: agent-scaffold/templates/validator/checks/budget.test.mjs@{{template-commit}}
// 装配指引(填毕删本段):照本件为每个判定件补一支同形自测;不需要本件则整件删除。

/**
 * 判定件自测:配额类。双向对抗——超限必须报出,未超限必须不报;
 * 清单坏掉(缺失/空/上限非正整数/指向不存在的文件)一律按故障处理,不静默放过。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createContext } from '../validate.mjs';
import { checks as budget } from './budget.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-budget-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

function run(root, config = { manifest: 'budgets.json', unit: 'bytes' }) {
  const check = budget.find((c) => c.id === 'size-budget');
  assert.ok(check, '判定件不存在:size-budget');
  const ctx = createContext(root, new Set(), config);
  return check.run(ctx, check.discover(ctx));
}

test('budget:超上限必须报出,未超不报', () => {
  const root = fixture({
    'budgets.json': JSON.stringify({ 'big.md': 4, 'small.md': 100 }) + '\n',
    'big.md': '12345\n',
    'small.md': 'ok\n',
  });
  const found = run(root);
  assert.equal(found.length, 1);
  assert.equal(found[0].file, 'big.md');
  assert.match(found[0].msg, /超出上限 4/);
});

test('budget:词为单位时按词数判', () => {
  const root = fixture({ 'budgets.json': JSON.stringify({ 'a.md': 2 }) + '\n', 'a.md': 'one two three\n' });
  const found = run(root, { manifest: 'budgets.json', unit: 'words' });
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /3 words 超出上限 2/);
});

test('budget:清单条目指向不存在的文件必须报出', () => {
  const root = fixture({ 'budgets.json': JSON.stringify({ 'ghost.md': 10 }) + '\n' });
  assert.match(run(root)[0].msg, /指向的文件不存在:ghost\.md/);
});

test('budget:清单缺失即故障', () => {
  assert.throws(() => run(fixture({ 'a.md': 'x\n' })), /预算清单缺失/);
});

test('budget:清单为空即故障,不得当成「零违规」', () => {
  assert.throws(() => run(fixture({ 'budgets.json': '{}\n', 'a.md': 'x\n' })), /预算清单为空/);
});

test('budget:上限非正整数即故障', () => {
  assert.throws(() => run(fixture({ 'budgets.json': JSON.stringify({ 'a.md': 0 }) + '\n', 'a.md': 'x\n' })), /上限非正整数/);
});
