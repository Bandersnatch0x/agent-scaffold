// scaffold-stamp: agent-scaffold/templates/validator/checks/structural.test.mjs@{{template-commit}}
// 装配指引(填毕删本段):照本件为每个判定件补一支同形自测;跑法 `node --test scripts/checks/*.test.mjs`。

/**
 * 判定件自测:双向对抗夹具。
 * 每件至少要有一正一反两条——**该报的必须报出,合法的必须不报**。
 * 只测「该报的报了」会漏掉误报;误报的门禁会被绕过,比漏报更早失效。
 * 夹具用真实临时目录,不用快照;判定件是纯函数,直接 import 后调用。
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
import { checks as structural } from './structural.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-spec-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

function run(id, root, config = {}) {
  const check = structural.find((c) => c.id === id);
  assert.ok(check, `判定件不存在:${id}`);
  const ctx = createContext(root, new Set(), config);
  return check.run(ctx, check.discover(ctx));
}

test('tail-newline:缺尾换行必须报出', () => {
  const root = fixture({ 'a.md': 'no trailing newline' });
  const found = run('tail-newline', root);
  assert.equal(found.length, 1);
  assert.equal(found[0].file, 'a.md');
});

test('tail-newline:单尾换行与空文件都合法,不得报出', () => {
  const root = fixture({ 'ok.md': '# fine\n', 'empty.md': '' });
  assert.deepEqual(run('tail-newline', root), []);
});

test('tail-newline:多尾换行必须报出', () => {
  const root = fixture({ 'double.md': '# x\n\n' });
  assert.equal(run('tail-newline', root).length, 1);
});
test('tail-newline:CRLF 检出下的多尾换行同样必须报出', () => {
  // 旧写法只在 LF 上判 '\n\n':CRLF 检出以 \r\n\r\n 结尾 → 整类漏报
  const root = fixture({ 'crlf.md': '# x\r\n\r\n' });
  assert.equal(run('tail-newline', root).length, 1);
});

test('json-parse:坏 JSON 报出并带行号,好 JSON 不报', () => {
  const root = fixture({ 'bad.json': '{\n  "a": 1,\n}\n', 'good.json': '{"a": 1}\n' });
  const found = run('json-parse', root);
  assert.equal(found.length, 1);
  assert.equal(found[0].file, 'bad.json');
  assert.ok(found[0].loc >= 1);
});

test('dead-link:死链报出,活链与页外链不报', () => {
  const root = fixture({
    'doc.md': '[死](missing.md) [活](here.md) [外](https://example.invalid) [锚](#x)\n',
    'here.md': '# here\n',
  });
  const found = run('dead-link', root);
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /missing\.md/);
});

test('dead-link:围栏代码块内的链接不判', () => {
  const root = fixture({ 'doc.md': '```\n[死](missing.md)\n```\n' });
  assert.deepEqual(run('dead-link', root), []);
});

test('dead-link:带标题的死链报出,活链与页外链不误报', () => {
  const root = fixture({
    'docs/doc.md': [
      '[死](missing.md "说明")',
      "[死](missing.md '说明')",
      '[死](missing.md (说明))',
      '[活](../here.md#part "说明")',
      '[外](https://example.invalid "说明") [锚](#part "说明")',
      '```',
      '[示例](missing.md "说明")',
      '```',
      '',
    ].join('\n'),
    'here.md': '# here\n',
  });
  const found = run('dead-link', root);
  assert.deepEqual(found.map((item) => item.loc), [1, 2, 3]);
  assert.ok(found.every((item) => item.file === 'docs/doc.md' && item.msg.endsWith('missing.md')));
});
