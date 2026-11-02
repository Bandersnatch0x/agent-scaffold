// 本仓自加(不在装配模板内):印章面判定的自测。
// 双向对抗:未登记必须报出,登记且印章形状正确必须不报;印章值只校验形状,不写死某一个值。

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
import { checks as stampChecks, config as stampConfig } from './stamp.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-stamp-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

// scope 与实例配对直接取真配置:夹具里没有的路径不会出现在发现面,多余的分支无害。
// 不在测试里重写一遍落点路径,否则又多一份对应关系。
const CONFIG = {
  ...stampConfig,
  required: ['templates/agents/AGENTS.md', 'templates/validator/'],
  exempt: ['templates/SLOTS.md'],
  instancePairs: stampConfig.instancePairs.filter((pair) => pair.instance === 'AGENTS.md'),
};

function run(root, config = CONFIG) {
  const check = stampChecks.find((c) => c.id === 'stamp');
  assert.ok(check, '判定件不存在:stamp');
  const ctx = createContext(root, new Set(), config);
  return check.run(ctx, check.discover(ctx));
}

const md = (p, value) => `<!-- scaffold-stamp: agent-scaffold/${p}@${value} -->\n# 正文\n`;

test('stamp:印章面外未登记的新模板必须报出(强制归类)', () => {
  const found = run(fixture({ 'templates/hooks/x.mjs': '// x\n' }));
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /未归入印章面或豁免面/);
});

test('stamp:槽位记号形态的印章合法', () => {
  const root = fixture({ 'templates/agents/AGENTS.md': md('templates/agents/AGENTS.md', '{{template-commit}}') });
  assert.deepEqual(run(root), []);
});

test('stamp:短 SHA 与 +dirty 形态也合法(不写死某一个值)', () => {
  const ok = fixture({ 'templates/agents/AGENTS.md': md('templates/agents/AGENTS.md', '7fde65a') });
  assert.deepEqual(run(ok), []);
  const dirty = fixture({ 'templates/agents/AGENTS.md': md('templates/agents/AGENTS.md', '7fde65a+dirty') });
  assert.deepEqual(run(dirty), []);
});

test('stamp:JS 件用 // 前缀同样受理', () => {
  const root = fixture({
    'templates/validator/validate.mjs': '// scaffold-stamp: agent-scaffold/templates/validator/validate.mjs@abc1234\n',
  });
  assert.deepEqual(run(root), []);
});

test('stamp:印章值形状不合法必须报出', () => {
  const root = fixture({ 'templates/agents/AGENTS.md': md('templates/agents/AGENTS.md', 'HEAD') });
  assert.match(run(root)[0].msg, /与自身路径不一致/);
});

test('stamp:印章路径与自身不符必须报出', () => {
  const root = fixture({ 'templates/agents/AGENTS.md': md('templates/agents/OTHER.md', '{{template-commit}}') });
  assert.match(run(root)[0].msg, /与自身路径不一致/);
});

test('stamp:缺少印章行必须报出', () => {
  assert.match(run(fixture({ 'templates/agents/AGENTS.md': '# 正文\n' }))[0].msg, /缺少印章行/);
});

test('stamp:印章面之外的路径不判', () => {
  const root = fixture({
    'templates/SLOTS.md': '# 表\n',
    'docs/a.md': '# a\n',
    'scripts/x.mjs': '// x\n',
  });
  assert.deepEqual(run(root), []);
});

test('stamp:实例文档缺印章必须报出(原先这一面整面不判)', () => {
  assert.match(run(fixture({ 'AGENTS.md': '# 仓根规则\n' }))[0].msg, /缺少印章行/);
});

test('stamp:实例印章指向模板路径才合法', () => {
  const root = fixture({ 'AGENTS.md': md('templates/agents/AGENTS.md', '041f11c+dirty') });
  assert.deepEqual(run(root), []);
});

test('stamp:实例印章指向自身路径必须报出', () => {
  const root = fixture({ 'AGENTS.md': md('AGENTS.md', '041f11c+dirty') });
  assert.match(run(root)[0].msg, /与自身路径不一致/);
});
