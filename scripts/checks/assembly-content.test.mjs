// 本仓自加(不在装配模板内):内容级比对的行为自测。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentDrift } from './assembly-content.mjs';

const template = [
  '<!-- 装配指引:这段说明填毕即删 -->',
  '## 流水线',
  '',
  '| 路由 | {{exit-routing}} |',
  '| 落码 | {{exit-implement}} |',
  '',
  '## 依赖',
  '- 手填',
].join('\n');

const assembled = [
  '<!-- scaffold-stamp: agent-scaffold/templates/agents/dev-workflow.md@abcdef0 -->',
  '## 流水线',
  '| 路由 | 指出下一阶段 |',
  '| 落码 | 门禁全绿 |',
  '## 依赖',
  '- 手填',
].join('\n');

test('content:装配指引、印章与空行不参与比对', () => {
  const result = contentDrift(assembled, template);
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(result.mismatches, []);
});

test('content:槽位按通配处理', () => {
  assert.equal(contentDrift('## 流水线\n| 路由 | 任意写法 |\n| 落码 | 另一写法 |\n## 依赖\n- 手填', template).ok, true);
});

test('content:槽位之外的字改了要报出来', () => {
  const drift = assembled.replace('- 手填', '- 手动填');
  const result = contentDrift(drift, template);
  assert.equal(result.ok, false);
  assert.equal(result.mismatches.length, 1);
  assert.match(result.mismatches[0].want, /手填/);
  assert.match(result.mismatches[0].got, /手动填/);
  assert.match(result.message, /1 处/);
});

test('content:槽位位置的取值本身不可核,只能核它周围的字', () => {
  const changed = assembled.replace('| 落码 | 门禁全绿 |', '| 落码 | 完全不同的说法 |');
  assert.equal(contentDrift(changed, template).ok, true);
});

test('content:少一行或多一行都报', () => {
  const fewer = assembled.split('\n').filter((l) => !l.startsWith('| 落码')).join('\n');
  assert.equal(contentDrift(fewer, template).ok, false);
  const more = `${assembled}\n- 多出来的一行`;
  assert.equal(contentDrift(more, template).ok, false);
});

const optional = [
  '## 甲',
  '- a',
  '<!-- 可选段:乙 开 -->',
  '## 乙',
  '- b',
  '<!-- 可选段:乙 关闭 -->',
  '## 丙',
  '- c',
].join('\n');

test('content:可选段启用时纳入基线', () => {
  const enabled = ['## 甲', '- a', '## 乙', '- b', '## 丙', '- c'].join('\n');
  assert.equal(contentDrift(enabled, optional).ok, true);
});

test('content:可选段未启用时从基线剔除,不算缺行', () => {
  const disabled = ['## 甲', '- a', '## 丙', '- c'].join('\n');
  const result = contentDrift(disabled, optional);
  assert.equal(result.ok, true, result.message);
});

test('content:可选段内容与母版不一致仍要报', () => {
  const wrong = ['## 甲', '- a', '## 乙', '- 别的', '## 丙', '- c'].join('\n');
  assert.equal(contentDrift(wrong, optional).ok, false);
});

test('content:多行装配指引整块剔除,续行不漏进基线', () => {
  const multi = [
    '<!-- 装配指引:第一行说明',
    '     第二行说明,这一行曾被当成正文漏进基线。',
    '     第三行说明。填毕删除本注释。 -->',
    '## 甲',
    '- a',
  ].join('\n');
  const result = contentDrift(['## 甲', '- a'].join('\n'), multi);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.lines, 2);
});

const headingless = [
  '## 甲',
  '- a',
  '<!-- 可选段:指针 开 -->',
  '- 启用时执行代理不动票。',
  '<!-- 可选段:指针 关闭 -->',
  '## 丙',
  '- c',
].join('\n');

test('content:无标题的可选段按要点是否在来判启用', () => {
  const on = ['## 甲', '- a', '- 启用时执行代理不动票。', '## 丙', '- c'].join('\n');
  assert.equal(contentDrift(on, headingless).ok, true);
  const off = ['## 甲', '- a', '## 丙', '- c'].join('\n');
  assert.equal(contentDrift(off, headingless).ok, true);
});

const five = ['## 甲', '- a', '- b', '- c', '- d', '- e'].join('\n');

test('content:删一行只报一处缺行,不报成整段错位', () => {
  const dropped = ['## 甲', '- a', '- c', '- d', '- e'].join('\n');
  const result = contentDrift(dropped, five);
  assert.equal(result.ok, false);
  assert.equal(result.mismatches.length, 1);
  assert.equal(result.mismatches[0].kind, 'missing');
  assert.equal(result.mismatches[0].count, 1);
  assert.match(result.message, /1 处\(缺 1 行\)/);
});

test('content:连删三行合并成一处', () => {
  const dropped = ['## 甲', '- a', '- e'].join('\n');
  const result = contentDrift(dropped, five);
  assert.equal(result.mismatches.length, 1);
  assert.equal(result.mismatches[0].kind, 'missing');
  assert.equal(result.mismatches[0].count, 3);
});

test('content:多出一行只报一处多行', () => {
  const added = ['## 甲', '- a', '- b', '- x', '- c', '- d', '- e'].join('\n');
  const result = contentDrift(added, five);
  assert.equal(result.mismatches.length, 1);
  assert.equal(result.mismatches[0].kind, 'extra');
  assert.match(result.message, /多 1 行/);
});

test('content:改一行报成改,不误判成缺或多', () => {
  const changed = ['## 甲', '- a', '- b', '- C', '- d', '- e'].join('\n');
  const result = contentDrift(changed, five);
  assert.equal(result.mismatches.length, 1);
  assert.equal(result.mismatches[0].kind, 'changed');
  assert.match(result.message, /改 1 行/);
});

test('content:(按后端填) 也算占位,随装配替换', () => {
  const tpl = '## 后端\n- 建票:(按后端填)\n- 关票:(按后端填)';
  const filled = '## 后端\n- 建票:写本地文件\n- 关票:置为 closed';
  assert.equal(contentDrift(filled, tpl).ok, true);
});

test('content:CRLF 与空输入不炸', () => {
  assert.equal(contentDrift(assembled.replace(/\n/g, '\r\n'), template.replace(/\n/g, '\r\n')).ok, true);
  assert.equal(contentDrift('', '').ok, true);
});
