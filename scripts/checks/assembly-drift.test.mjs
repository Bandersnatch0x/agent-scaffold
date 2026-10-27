// 本仓自加(不在装配模板内):装配件章节漂移判定的行为自测。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assemblyDrift, parseStamp } from './assembly-drift.mjs';

const template = ['# 开发工作流', '## 流水线', '## 全量测试纪律', '## 依赖与命令绑定'].join('\n');

const withOptional = [
  '# 开发工作流',
  '## 流水线',
  '## 全量测试纪律',
  '<!-- 可选段:多代理执行 开 -->',
  '## 多代理执行纪律',
  '正文',
  '<!-- 可选段:多代理执行 关闭 -->',
  '## 依赖与命令绑定',
].join('\n');

test('assembly-drift:逐节一致时通过', () => {
  const result = assemblyDrift(template, template);
  assert.equal(result.ok, true);
  assert.deepEqual(result.missing, []);
  assert.match(result.message, /必装小节都在/);
});

test('assembly-drift:缺必装小节时报出节名并给补齐指引', () => {
  const assembled = ['# 开发工作流', '## 流水线', '## 依赖与命令绑定'].join('\n');
  const result = assemblyDrift(assembled, template);
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, ['全量测试纪律']);
  assert.match(result.message, /缺少 1 节必装小节/);
  assert.match(result.message, /- 缺:全量测试纪律/);
  assert.match(result.message, /不要手改母版去迁就装配件/);
});

test('assembly-drift:可选段整段缺席是合法状态,不判失败', () => {
  const assembled = ['# 开发工作流', '## 流水线', '## 全量测试纪律', '## 依赖与命令绑定'].join('\n');
  const result = assemblyDrift(assembled, withOptional);
  assert.equal(result.ok, true);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.optionalOff, ['多代理执行纪律']);
  assert.match(result.message, /可选段未启用:多代理执行纪律/);
  assert.match(result.message, /不判失败/);
});

test('assembly-drift:可选段留在装配件里时按启用处理', () => {
  const enabled = withOptional
    .split('\n')
    .filter((line) => !/^<!--\s*可选段:/.test(line))
    .join('\n');
  const result = assemblyDrift(enabled, withOptional);
  assert.equal(result.ok, true);
  assert.deepEqual(result.optionalOff, []);
});

test('assembly-drift:残留可选段标记是缺陷', () => {
  const assembled = ['## 流水线', '## 全量测试纪律', '<!-- 可选段:多代理执行 开 -->', '## 依赖与命令绑定'].join('\n');
  const result = assemblyDrift(assembled, withOptional);
  assert.equal(result.ok, false);
  assert.equal(result.strayMarkers.length, 1);
  assert.match(result.message, /还留着 1 条可选段标记/);
});

test('assembly-drift:装配件多出的节只登记不判失败', () => {
  const result = assemblyDrift(template + '\n## 本仓补充\n正文', template);
  assert.equal(result.ok, true);
  assert.deepEqual(result.extra, ['本仓补充']);
  assert.match(result.message, /不判失败/);
});

test('assembly-drift:只比二级标题,三级小节不计入缺失', () => {
  const assembled = ['## 流水线', '### 小节', '## 全量测试纪律', '## 依赖与命令绑定'].join('\n');
  const result = assemblyDrift(assembled, template);
  assert.equal(result.ok, true);
});

test('assembly-drift:CRLF 与空输入不炸', () => {
  assert.equal(assemblyDrift(template.replace(/\n/g, '\r\n'), template).ok, true);
  assert.equal(assemblyDrift('', '').ok, true);
  const result = assemblyDrift('', template);
  assert.equal(result.ok, false);
  assert.equal(result.missing.length, 3);
});

test('stamp:解析出母版路径与提交', () => {
  const parsed = parseStamp('<!-- scaffold-stamp: agent-scaffold/templates/agents/dev-workflow.md@bc4526e -->\n# 开发工作流');
  assert.deepEqual(parsed, { templatePath: 'templates/agents/dev-workflow.md', commit: 'bc4526e', dirty: false });
});

test('stamp:+dirty 剥成基础提交并记标记', () => {
  const parsed = parseStamp('<!-- scaffold-stamp: agent-scaffold/templates/agents/dev-workflow.md@041f11c+dirty -->');
  assert.deepEqual(parsed, { templatePath: 'templates/agents/dev-workflow.md', commit: '041f11c', dirty: true });
});

test('stamp:未填槽位的母版与无印章的件都不算印章', () => {
  assert.equal(parseStamp('<!-- scaffold-stamp: agent-scaffold/templates/agents/AGENTS.md@{{template-commit}} -->'), null);
  assert.equal(parseStamp('# 没有印章'), null);
  assert.equal(parseStamp(undefined), null);
});
