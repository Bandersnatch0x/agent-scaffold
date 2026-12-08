// scaffold-stamp: agent-scaffold/templates/validator/checks/dispatch.test.mjs@{{template-commit}}
// 装配指引(填毕删本段):调度壳自测——三自检与退码三态须各有一反一正;不需要则整件删除。

/**
 * 调度壳自测:验的是**失败安全**——三自检必须真的能报警,退码三态必须分得开。
 * 门禁最危险的失效不是「报错」,是「坏了却读成全绿」:故每类故障都配一条必报夹具。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
import { KINDS, createContext, exitCode, runChecks, runSelfTests } from '../validate.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-dispatch-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

const withCheck = (id, body) => `export const checks = [{ id: '${id}', ${body} }];\n`;

test('exitCode:三态互不混同,自身故障优先于违规', () => {
  assert.equal(exitCode({}), 0);
  assert.equal(exitCode({ failures: ['a'] }), 1);
  assert.equal(exitCode({ faults: ['b'] }), 2);
  assert.equal(exitCode({ failures: ['a'], faults: ['b'] }), 2);
});

test('KINDS:判定类目为闭集五型', () => {
  assert.deepEqual([...KINDS].sort(), ['budget', 'lexical', 'ownership', 'registry', 'structural']);
});

test('判定件目录不存在即自身故障,不得读成全绿', async () => {
  const root = fixture({ 'a.md': '# a\n' });
  const r = await runChecks(createContext(root, new Set(), {}), join(root, 'nope'), 0);
  assert.equal(exitCode(r), 2);
  assert.match(r.faults.join('\n'), /判定件目录不存在/);
});

test('类目不在闭集即自身故障,不静默降级成通用判定', async () => {
  const root = fixture({ 'a.md': '# a\n' });
  const dir = fixture({ 'x.mjs': withCheck('weird', "kind: 'vibes', run(){ return []; }") });
  const r = await runChecks(createContext(root, new Set(), {}), dir, 1);
  assert.equal(exitCode(r), 2);
  assert.match(r.faults.join('\n'), /不在闭集五型内/);
});

test('自检一:判定件数低于基线即故障(判定面被悄悄收窄)', async () => {
  const root = fixture({ 'a.md': '# a\n' });
  const dir = fixture({ 'x.mjs': withCheck('ok', "kind: 'structural', run(){ return []; }") });
  const r = await runChecks(createContext(root, new Set(), {}), dir, 3);
  assert.equal(exitCode(r), 2);
  assert.match(r.faults.join('\n'), /低于基线 3 件/);
});

test('自检二:语料低于下限即故障(空语料下零违规是假绿)', async () => {
  const root = fixture({ 'a.md': '# a\n' });
  const dir = fixture({ 'x.mjs': withCheck('ok', "kind: 'structural', floor: 5, run(){ return []; }") });
  const r = await runChecks(createContext(root, new Set(), {}), dir, 1);
  assert.equal(exitCode(r), 2);
  assert.match(r.faults.join('\n'), /语料 1 低于下限 5/);
});

test('自检三:发现面缺关键区域即故障', async () => {
  const root = fixture({ 'a.md': '# a\n' });
  const dir = fixture({ 'x.mjs': withCheck('ok', "kind: 'structural', face: ['templates/'], run(){ return []; }") });
  const r = await runChecks(createContext(root, new Set(), {}), dir, 1);
  assert.equal(exitCode(r), 2);
  assert.match(r.faults.join('\n'), /发现面缺关键区域 templates\//);
});

test('违规与故障分行:违规走 failures(退 1),不混进 faults', async () => {
  const root = fixture({ 'a.md': '# a\n' });
  const dir = fixture({
    'x.mjs': withCheck('hits', "kind: 'structural', hint: '修一下', run(){ return [{ file: 'a.md', loc: 1, msg: '坏了' }]; }"),
  });
  const r = await runChecks(createContext(root, new Set(), {}), dir, 1);
  assert.equal(exitCode(r), 1);
  assert.equal(r.faults.length, 0);
  assert.equal(r.failures.length, 1);
  assert.match(r.failures[0], /a\.md:1 structural 坏了 — 修一下/);
});

test('判定件执行异常归 faults 而非 failures', async () => {
  const root = fixture({ 'a.md': '# a\n' });
  const dir = fixture({ 'x.mjs': withCheck('boom', "kind: 'structural', run(){ throw new Error('炸了'); }") });
  const r = await runChecks(createContext(root, new Set(), {}), dir, 1);
  assert.equal(exitCode(r), 2);
  assert.match(r.faults.join('\n'), /执行异常:炸了/);
});

test('发现面求值抛异常也归 faults(不得以非零码冒充「有违规」)', async () => {
  const root = fixture({ 'a.md': '# a\n' });
  const dir = fixture({
    'x.mjs': withCheck('badDiscover', "kind: 'structural', discover(){ throw new Error('发现面炸了'); }, run(){ return []; }"),
  });
  const r = await runChecks(createContext(root, new Set(), {}), dir, 1);
  assert.equal(exitCode(r), 2);
  assert.match(r.faults.join('\n'), /发现面求值异常:发现面炸了/);
});

test('自测调度:判定件缺同形自测即故障', () => {
  const dir = fixture({ 'x.mjs': withCheck('ok', "kind: 'structural', run(){ return []; }") });
  const r = runSelfTests(dir);
  assert.equal(r.ran, 0);
  assert.match(r.faults.join('\n'), /缺同形自测:x\.mjs/);
});

test('自测调度:多件时只缺一件也要报出(不只看「一支都没有」)', () => {
  const dir = fixture({
    'a.mjs': withCheck('oa', "kind: 'structural', run(){ return []; }"),
    'b.mjs': withCheck('ob', "kind: 'structural', run(){ return []; }"),
    'a.test.mjs': "import { test } from 'node:test';\ntest('a', () => {});\n",
  });
  const r = runSelfTests(dir);
  assert.match(r.faults.join('\n'), /缺同形自测:b\.mjs/);
});

test('自测调度:自测未全过即故障,全过则零故障', () => {
  const bad = fixture({ 'x.test.mjs': "import { test } from 'node:test';\ntest('x', () => { throw new Error('boom'); });\n" });
  const badRun = runSelfTests(bad);
  assert.equal(badRun.ran, 1);
  assert.match(badRun.faults.join('\n'), /自测未全过/);
  const good = fixture({ 'x.test.mjs': "import { test } from 'node:test';\ntest('x', () => {});\n" });
  const goodRun = runSelfTests(good);
  assert.deepEqual(goodRun, { ran: 1, faults: [] });
});

for (const reporter of ['spec', 'tap']) {
  test(`自测调度:${reporter} 报告器的失败摘要保留前五个用例名`, () => {
    const dir = fixture({
      'x.test.mjs': "import { test } from 'node:test';\n" + Array.from({ length: 6 }, (_, i) =>
        `test('reporter-case-${i + 1}', () => { throw new Error('boom'); });\n`).join(''),
    });
    const r = spawnSync(process.execPath, ['--input-type=module', '-e',
      `import { runSelfTests } from ${JSON.stringify(new URL('../validate.mjs', import.meta.url).href)};
       console.log(JSON.stringify(runSelfTests(process.argv[1])));`, dir], {
      encoding: 'utf8',
      env: { ...process.env, NODE_OPTIONS: `--test-reporter=${reporter}` },
    });
    assert.equal(r.status, 0, r.stderr || r.error?.message);
    const result = JSON.parse(r.stdout);
    assert.equal(result.ran, 1);
    assert.equal(result.faults.length, 1);
    assert.doesNotMatch(result.faults[0], /无失败用例行/);
    assert.deepEqual(result.faults[0].match(/reporter-case-\d+/g),
      ['reporter-case-1', 'reporter-case-2', 'reporter-case-3', 'reporter-case-4', 'reporter-case-5']);
    assert.match(result.faults[0], reporter === 'spec' ? /✖ reporter-case-1/ : /not ok 1 - reporter-case-1/);
  });
}

test('自测调度:判定件目录不存在即故障', () => {
  const root = mkdtempSync(join(tmpdir(), 'validator-dispatch-'));
  assert.match(runSelfTests(join(root, 'nope')).faults.join('\n'), /判定件目录不存在/);
});
