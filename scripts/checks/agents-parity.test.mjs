// 本仓自加(不在装配模板内):agents-parity 判定的自测。
// 双向对抗:同步的模板↔实例不报;缺节、无自述的本地节必报;可选段缺席与带自述的本地节不报。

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
import { checks as agentsParity } from './agents-parity.mjs';

const TPL = 'templates/agents/X.md';
const INST = 'docs/X.md';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-agents-parity-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

function run(files, cfg = { pairs: [{ template: TPL, instance: INST }], absorbedMarker: '本仓吸收进来' }) {
  const root = fixture(files);
  const check = agentsParity.find((c) => c.id === 'agents-parity');
  assert.ok(check, '判定件不存在:agents-parity');
  const ctx = createContext(root, new Set(), cfg);
  return check.run(ctx);
}

const tpl = ['# 标题', '', '## 甲', '正文', '', '## 乙', '正文', '', '<!-- 可选段:开关 开 -->', '## 丙', '<!-- 可选段:开关 关闭 -->', ''].join('\n');

test('agents-parity:实例含模板全部非可选节时零违规', () => {
  const inst = ['# 标题', '', '## 甲', '正文', '', '## 乙', '正文', ''].join('\n');
  assert.deepEqual(run({ [TPL]: tpl, [INST]: inst }), []);
});

test('agents-parity:缺模板的非可选节必须报出', () => {
  const inst = ['# 标题', '', '## 甲', '正文', ''].join('\n');
  const found = run({ [TPL]: tpl, [INST]: inst });
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /缺模板的非可选节「## 乙」/);
});

test('agents-parity:可选段内的节缺席合法,不必报', () => {
  const inst = ['# 标题', '', '## 甲', '', '## 乙', ''].join('\n');
  assert.deepEqual(run({ [TPL]: tpl, [INST]: inst }), []);
});

test('agents-parity:实例独有的节带自述则不报', () => {
  const inst = ['# 标题', '', '## 甲', '', '## 乙', '', '## 本仓专属', '<!-- 本仓吸收进来:装配时由存量文档并入 -->', '内容', ''].join('\n');
  assert.deepEqual(run({ [TPL]: tpl, [INST]: inst }), []);
});

test('agents-parity:实例里多出的节若模板可选段内已有,不算无主内容(参数打开时合法)', () => {
  // 模板的「丙」在可选段内;实例把该段打开了 → 实例多出「## 丙」,但那不是实例独有内容
  const inst = ['# 标题', '', '## 甲', '', '## 乙', '', '## 丙', '正文', ''].join('\n');
  assert.deepEqual(run({ [TPL]: tpl, [INST]: inst }), []);
});

test('agents-parity:实例独有的节无自述必须报出', () => {
  const inst = ['# 标题', '', '## 甲', '', '## 乙', '', '## 无主内容', '内容', ''].join('\n');
  const found = run({ [TPL]: tpl, [INST]: inst });
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /实例独有的节「## 无主内容」未就近标注/);
});

test('agents-parity:全角半角差异算漂移(标题逐字比对)', () => {
  const inst = ['# 标题', '', '## 甲(全角)', ''].join('\n');
  assert.ok(run({ [TPL]: '# 标题\n\n## 甲(半角)\n', [INST]: inst }).some((f) => /缺模板的非可选节/.test(f.msg)));
});

test('agents-parity:实例缺失即报出', () => {
  assert.match(run({ [TPL]: tpl })[0].msg, /实例缺失/);
});

test('agents-parity:模板缺失按故障抛出(配对数与语料面不一致)', () => {
  assert.throws(() => run({ [INST]: '# 标题\n' }), /模板缺失/);
});
