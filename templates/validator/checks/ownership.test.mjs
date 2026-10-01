// scaffold-stamp: agent-scaffold/templates/validator/checks/ownership.test.mjs@{{template-commit}}
// 装配指引(填毕删本段):照本件为每个判定件补一支同形自测;不需要本件则整件删除。

/**
 * 判定件自测:归属类(强制归类)。双向对抗——未归类必须报出,已归类必须不报。
 * 本件堵的是整类盲区:别的判定只查它认得的面,新文件不属于任何面时它们集体沉默。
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
import { checks as ownership } from './ownership.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-ownership-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

function run(root, config) {
  const check = ownership.find((c) => c.id === 'declared-set');
  assert.ok(check, '判定件不存在:declared-set');
  const ctx = createContext(root, new Set(), config);
  return check.run(ctx, check.discover(ctx));
}

const SETS = { sets: { 文档: 'docs/', 脚本: 'scripts/', 仓根: ['AGENTS.md'] } };

test('declared-set:不属于任何已声明集合必须报出', () => {
  const root = fixture({ 'docs/a.md': '# a\n', 'stray/b.md': '# b\n' });
  const found = run(root, SETS);
  assert.equal(found.length, 1);
  assert.equal(found[0].file, 'stray/b.md');
  assert.match(found[0].msg, /不属于任何已声明集合/);
});

test('declared-set:全部归类时零违规', () => {
  const root = fixture({ 'docs/a.md': '# a\n', 'scripts/b.mjs': '// b\n', 'AGENTS.md': '# 规则\n' });
  assert.deepEqual(run(root, SETS), []);
});

test('declared-set:集合为空即故障,不静默放行', () => {
  assert.throws(() => run(fixture({ 'docs/a.md': '# a\n' }), { sets: {} }), /归属集合声明为空/);
});

test('declared-set:多模式集合按任一命中放行', () => {
  const root = fixture({ 'a/x.md': '# x\n', 'b/y.md': '# y\n' });
  assert.deepEqual(run(root, { sets: { 甲乙: ['a/', 'b/'] } }), []);
});
