// 本仓自加(不在装配模板内):共用语法常量的自测。
// 这几条正则被多个判定件引用,改错一处会同时在几处显形,所以先把语法本身钉住。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEADING, OPTIONAL_ANY, OPTIONAL_MARKER, STAMP_LINE, STAMP_VALUE } from './_support.mjs';

test('可选段标记:成对标记逐行命中,正文不命中', () => {
  assert.equal(OPTIONAL_MARKER.open.test('<!-- 可选段:多代理执行 开 -->'), true);
  assert.equal(OPTIONAL_MARKER.close.test('<!-- 可选段:多代理执行 关闭 -->'), true);
  assert.equal(OPTIONAL_MARKER.open.test('<!-- 可选段:多代理执行 关闭 -->'), false);
  assert.equal(OPTIONAL_ANY.test('<!-- 可选段:多代理执行 关闭 -->'), true);
  assert.equal(OPTIONAL_ANY.test('- 正文里提到可选段 开 -->'), false);
});

test('二级标题:只认 ##,不认 ###', () => {
  assert.equal(HEADING.exec('## 流水线')?.[1], '流水线');
  assert.equal(HEADING.exec('### 小节'), null);
  assert.equal(HEADING.exec('# 一级'), null);
});

test('印章行:三种注释前缀都能解析出模板路径与印章值', () => {
  const html = STAMP_LINE.exec('<!-- scaffold-stamp: agent-scaffold/templates/agents/AGENTS.md@041f11c+dirty -->');
  assert.deepEqual([html[1], html[2]], ['templates/agents/AGENTS.md', '041f11c+dirty']);
  const js = STAMP_LINE.exec('// scaffold-stamp: agent-scaffold/templates/validator/validate.mjs@abc1234');
  assert.deepEqual([js[1], js[2]], ['templates/validator/validate.mjs', 'abc1234']);
  const shell = STAMP_LINE.exec('# scaffold-stamp: agent-scaffold/templates/hooks/git/pre-commit@{{template-commit}}');
  assert.deepEqual([shell[1], shell[2]], ['templates/hooks/git/pre-commit', '{{template-commit}}']);
});

test('印章行:普通注释不算印章', () => {
  assert.equal(STAMP_LINE.test('// 这是普通注释'), false);
  assert.equal(STAMP_LINE.test('<!-- 装配指引:… -->'), false);
});

test('印章值:槽位记号、短 SHA、+dirty 合法;其它形状不合法', () => {
  for (const ok of ['{{template-commit}}', '7fde65a', '041f11c+dirty', 'a'.repeat(40)]) {
    assert.equal(STAMP_VALUE.test(ok), true, ok);
  }
  for (const bad of ['HEAD', '', 'main', 'abc', '041f11c+DIRTY']) {
    assert.equal(STAMP_VALUE.test(bad), false, bad);
  }
});
