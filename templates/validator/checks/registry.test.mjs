// scaffold-stamp: agent-scaffold/templates/validator/checks/registry.test.mjs@{{template-commit}}
// 装配指引(填毕删本段):照本件为每个判定件补一支同形自测;跑法 `node --test scripts/checks/*.test.mjs`。

/**
 * 判定件自测:登记类。重点验**归属取自登记表自身声明的范围**——
 * 两张表各管各的范围,互不误判。若归属退化成硬编码前缀表,第 4 组必然失败。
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
import { checks as registry } from './registry.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-spec-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

const table = (slots) => [
  '# 槽位表',
  '',
  '## 槽位登记',
  '',
  '| 槽位 | 填法 |',
  '| --- | --- |',
  ...slots.map((s) => `| {{${s}}} | 值 |`),
  '',
].join('\n');

const A = 'templates/agents/SLOTS.md';
const B = 'templates/hooks/SLOTS.md';
const CONFIG = {
  registries: [
    { file: A, scope: ['templates/agents/'], section: '槽位登记' },
    { file: B, scope: ['templates/hooks/'], section: '槽位登记' },
  ],
};

function run(root, config = CONFIG) {
  const check = registry.find((c) => c.id === 'registry-consistency');
  assert.ok(check, '判定件不存在:registry-consistency');
  const ctx = createContext(root, new Set(), config);
  return check.run(ctx, check.discover(ctx));
}

test('registry:两侧同名则全绿,不得报出', () => {
  const root = fixture({
    [A]: table(['slot-a']),
    [B]: table(['slot-b']),
    'templates/agents/x.md': '使用 {{slot-a}} 与 {{slot-a}} 两次\n',
    'templates/hooks/y.md': '使用 {{slot-b}}\n',
  });
  assert.deepEqual(run(root), []);
});

test('registry:使用了本表未登记的槽位必须报出', () => {
  const root = fixture({
    [A]: table(['slot-a']),
    [B]: table(['slot-b']),
    'templates/agents/x.md': '使用 {{slot-a}}\n',
    'templates/hooks/y.md': '使用 {{slot-b}} 和 {{slot-ghost}}\n',
  });
  const found = run(root);
  assert.equal(found.length, 1);
  assert.equal(found[0].file, 'templates/hooks/y.md');
  assert.equal(found[0].loc, 1);
  assert.match(found[0].msg, /slot-ghost/);
});

test('registry:登记了而使用面从未出现必须报出,位置指向登记表', () => {
  const root = fixture({
    [A]: table(['slot-a', 'slot-unused']),
    [B]: table(['slot-b']),
    'templates/agents/x.md': '使用 {{slot-a}}\n',
    'templates/hooks/y.md': '使用 {{slot-b}}\n',
  });
  const found = run(root);
  assert.equal(found.length, 1);
  assert.equal(found[0].file, A);
  assert.match(found[0].loc, /slot-unused/);
});

test('registry:归属按范围划分,表不得越界判定他表范围(硬编码前缀表在此失败)', () => {
  const root = fixture({
    [A]: table(['slot-a']),
    [B]: table(['slot-b']),
    'templates/agents/x.md': '使用 {{slot-a}}\n',
    'templates/hooks/y.md': '使用 {{slot-b}}\n',
    // 本范围用了只在他表登记的槽位:两张表的范围各自成立,故两侧各报一条
    'templates/agents/leak.md': '使用 {{slot-b}}\n',
    'templates/hooks/leak.md': '使用 {{slot-a}}\n',
    'templates/other/free.md': '使用 {{slot-a}} 与 {{slot-nowhere}}\n', // 范围外,一律不判
  });
  const found = run(root);
  assert.deepEqual(
    found.map((f) => f.file).sort(),
    ['templates/agents/leak.md', 'templates/hooks/leak.md'],
  );
});

test('registry:范围落空即故障,不静默空转', () => {
  const root = fixture({
    [A]: table(['slot-a']),
    'templates/agents/x.md': '使用 {{slot-a}}\n',
  });
  assert.throws(
    () => run(root, { registries: [{ file: A, scope: ['templates/nope/'], section: '槽位登记' }] }),
    /范围声明落空/,
  );
});

test('registry:登记表声明为空即故障,不得当成「零违规」', () => {
  const root = fixture({ [A]: table(['slot-a']), 'templates/agents/x.md': '使用 {{slot-a}}\n' });
  assert.throws(() => run(root, { registries: [] }), /声明为空/);
});

test('registry:豁免面内的示例槽位不计入使用面', () => {
  const root = fixture({
    [A]: table(['slot-a']),
    'templates/agents/x.md': '使用 {{slot-a}}\n',
    'templates/agents/README.md': '示例写法 {{slot-example}}\n',
  });
  const withExample = { registries: [{ file: A, scope: ['templates/agents/'], section: '槽位登记' }] };
  // 不豁免:说明件的示例槽位被当成使用面,报「使用了未登记」——这是误报
  const before = run(root, withExample);
  assert.equal(before.length, 1);
  assert.match(before[0].msg, /slot-example/);
  // 豁免该说明件:同一夹具零违规,且登记了未用的方向仍有效
  const after = run(root, {
    registries: [{ ...withExample.registries[0], exempt: ['templates/agents/README.md'] }],
  });
  assert.deepEqual(after, []);
});

test('registry:复用槽——他表已登记者不算「使用了未登记」', () => {
  const root = fixture({
    [A]: table(['slot-a']),
    [B]: table(['slot-b']),
    'templates/agents/x.md': '使用 {{slot-a}}\n',
    // B 表的模板用了他表登记的 slot-a(复用槽):不配 reuse 即误报,B 表自己也不再重登
    'templates/hooks/y.sh': `#!/bin/sh\n# 使用 {{slot-b}} 与 {{slot-a}}\n`,
  });
  const without = run(root, { registries: [{ file: B, scope: ['templates/hooks/'], section: '槽位登记' }] });
  assert.equal(without.length, 1);
  assert.match(without[0].msg, /slot-a/);
  const withReuse = run(root, {
    registries: [
      { file: B, scope: ['templates/hooks/'], section: '槽位登记', reuse: [{ file: A, section: '槽位登记' }] },
    ],
  });
  assert.deepEqual(withReuse, []);
});

test('registry:复用槽只放行使用,不要求本表把他表槽位全部用上', () => {
  const root = fixture({
    // 来源表有两个槽,本表只用了其中一个——复用不是全量搬入,不得报「登记了未用」
    [A]: table(['slot-a', 'slot-unused-elsewhere']),
    [B]: table(['slot-b']),
    'templates/hooks/y.sh': '使用 {{slot-b}} 与 {{slot-a}}\n',
  });
  const found = run(root, {
    registries: [
      { file: B, scope: ['templates/hooks/'], section: '槽位登记', reuse: [{ file: A, section: '槽位登记' }] },
    ],
  });
  assert.deepEqual(found, []);
});

test('registry:复用槽来源表解析为空即故障(配置漂移不得静默)', () => {
  const root = fixture({
    [A]: '# 槽位表\n', // 无登记节
    [B]: table(['slot-b']),
    'templates/hooks/y.sh': '使用 {{slot-b}}\n',
  });
  assert.throws(
    () => run(root, {
      registries: [{ file: B, scope: ['templates/hooks/'], section: '槽位登记', reuse: [{ file: A, section: '槽位登记' }] }],
    }),
    /复用槽来源表未解析出任何槽位/,
  );
});
