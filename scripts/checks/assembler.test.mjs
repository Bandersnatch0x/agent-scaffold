// 本仓自加(不在装配模板内):装配器自测。
//
// 夹具刻意**包含真母版**一件:templates/agents/AGENTS.md。错题本第 4 条记着,
// 全用单行自造夹具会漏掉一整类输入(跨行注释、无标题段、非花括号占位),
// assembly-content 首版就是这么 12 条全绿、一跑真文件全红。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemble } from './assembler.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REAL_TEMPLATE = join(REPO, 'templates', 'agents', 'AGENTS.md');
const SLOT = /\{\{[a-z0-9]+(?:-[a-z0-9]+)*\}\}/;

/** 从模板文本本身推出全量槽位值——不复制夹具的值映射,只验装配规则。 */
const valuesFor = (text) => {
  const names = new Set([...text.matchAll(/\{\{([a-z0-9]+(?:-[a-z0-9]+)*)\}\}/g)].map((m) => m[1]));
  return Object.fromEntries([...names].map((n) => [n, `<${n}>`]));
};

test('装配:真母版装配后无残留槽位、无标记、恰好一个尾换行', () => {
  const text = readFileSync(REAL_TEMPLATE, 'utf8');
  const out = assemble(text, {
    slots: valuesFor(text),
    optionalSections: { 多代理执行: 'off', 本地票格式: 'off' },
    dropRules: ['生成物勿手改'],
  });
  assert.equal(SLOT.test(out), false, `残留槽位:${out.match(SLOT)?.[0]}`);
  assert.equal(/<!--\s*可选段/.test(out), false, '残留可选段标记');
  assert.equal(/<!--\s*装配指引|^\s*\/\/\s*装配指引|^\s*#\s*装配指引/m.test(out), false, '残留装配指引');
  assert.equal(out.endsWith('\n') && !out.endsWith('\n\n'), true, '文件尾不是恰好一个换行');
  assert.match(out, /^# 代理工作规则/m, '首行应是一级标题');
});

test('装配:模板有槽位而值里没有 → 抛错并带出槽位名', () => {
  assert.throws(() => assemble('正文 {{missing-slot}} 尾巴\n', { slots: {} }), /missing-slot/);
});

test('装配:可选段关 = 连标记整段删;开 = 只删标记留内容', () => {
  const tpl = 'A\n<!-- 可选段:演示 开 -->\n段内\n<!-- 可选段:演示 关闭 -->\nB\n';
  assert.equal(assemble(tpl, { optionalSections: { 演示: 'off' } }), 'A\nB\n');
  assert.equal(assemble(tpl, { optionalSections: { 演示: 'on' } }), 'A\n段内\nB\n');
});

test('装配:可选段名未登记 → 残留标记触发后置断言', () => {
  const tpl = '<!-- 可选段:没人管 开 -->\nx\n<!-- 可选段:没人管 关闭 -->\n';
  assert.throws(() => assemble(tpl, { optionalSections: {} }), /残留可选段标记/);
});

test('装配:删整条规则早于填槽——待删行里的槽位不需要值', () => {
  const tpl = '- 生成物勿手改:改源后跑 {{regen-commands}} 重新生成。\n- 保留这条\n';
  const out = assemble(tpl, { slots: {}, dropRules: ['生成物勿手改'] });
  assert.equal(out, '- 保留这条\n');
});

test('装配:跨行 HTML 装配指引整块剔除,不留续行', () => {
  const tpl = '头\n<!-- 装配指引(填毕删本段):\n  续行一\n  续行二\n-->\n尾\n';
  assert.equal(assemble(tpl), '头\n尾\n');
});

test('装配:shell 的连续 # 指引整块剔除,普通注释保留', () => {
  const tpl = '#!/bin/sh\n# 普通注释\n# 装配指引(填毕删除本段,印章行保留):\n#   1. 第一条\n#   2. 第二条\n\necho ok\n';
  assert.equal(assemble(tpl), '#!/bin/sh\n# 普通注释\n\necho ok\n');
});

test('装配:文件尾归一到恰好一个换行', () => {
  assert.equal(assemble('x\n\n\n'), 'x\n');
  assert.equal(assemble('x'), 'x\n');
  assert.equal(assemble('A\r\n\r\n<!-- 可选段:演示 开 -->\r\n段\r\n<!-- 可选段:演示 关闭 -->\r\n', { optionalSections: { 演示: 'off' } }), 'A\r\n');
});
