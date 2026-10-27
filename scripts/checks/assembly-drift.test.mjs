// 本仓自加(不在装配模板内):装配件章节漂移判定的行为自测。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assemblyDrift, parseStamp } from './assembly-drift.mjs';

const template = ['# 开发工作流', '## 流水线', '## 全量测试纪律', '## 多代理执行纪律', '### 隔离', '## 依赖与命令绑定'].join('\n');

test('assembly-drift:逐节一致时通过', () => {
  const result = assemblyDrift(template, template);
  assert.equal(result.ok, true);
  assert.deepEqual(result.missing, []);
  assert.match(result.message, /母版的全部节都在装配件里/);
});

test('assembly-drift:缺一整节时报出节名并给补齐指引', () => {
  const assembled = ['# 开发工作流', '## 流水线', '## 全量测试纪律', '## 依赖与命令绑定'].join('\n');
  const result = assemblyDrift(assembled, template);
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, ['多代理执行纪律']);
  assert.match(result.message, /缺少 1 节/);
  assert.match(result.message, /- 缺:多代理执行纪律/);
  assert.match(result.message, /不要手改母版去迁就装配件/);
});

test('assembly-drift:装配件多出的节只登记不判失败', () => {
  const assembled = template + '\n## 本仓补充\n正文';
  const result = assemblyDrift(assembled, template);
  assert.equal(result.ok, true);
  assert.deepEqual(result.extra, ['本仓补充']);
  assert.match(result.message, /不判失败/);
});

test('assembly-drift:只比二级标题,三级小节不计入缺失', () => {
  const assembled = ['## 流水线', '## 全量测试纪律', '## 多代理执行纪律', '## 依赖与命令绑定'].join('\n');
  const result = assemblyDrift(assembled, template);
  assert.equal(result.ok, true);
  assert.deepEqual(result.missing, []);
});

test('assembly-drift:CRLF 与空输入不炸', () => {
  assert.equal(assemblyDrift(template.replace(/\n/g, '\r\n'), template).ok, true);
  assert.equal(assemblyDrift('', '').ok, true);
  const result = assemblyDrift('', template);
  assert.equal(result.ok, false);
  assert.equal(result.missing.length, 4);
});

test('stamp:解析出母版路径与提交', () => {
  const parsed = parseStamp('<!-- scaffold-stamp: agent-scaffold/templates/agents/dev-workflow.md@bc4526e -->\n# 开发工作流');
  assert.deepEqual(parsed, { templatePath: 'templates/agents/dev-workflow.md', commit: 'bc4526e' });
});

test('stamp:未填槽位的母版与无印章的件都不算印章', () => {
  assert.equal(parseStamp('<!-- scaffold-stamp: agent-scaffold/templates/agents/AGENTS.md@{{template-commit}} -->'), null);
  assert.equal(parseStamp('# 没有印章'), null);
  assert.equal(parseStamp(undefined), null);
});
