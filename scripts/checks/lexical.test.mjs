// scaffold-stamp: agent-scaffold/templates/validator/checks/lexical.test.mjs@9081221

/**
 * 判定件自测:词汇类。双向对抗——禁用词必须报出,允许区间内与豁免面必须不报。
 * 误报与漏报同罪:误报会被绕过,漏报等于没有这条判定。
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
import { checks as lexical, config as installedConfig } from './lexical.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-lexical-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

function run(root, config) {
  const check = lexical.find((c) => c.id === 'forbidden-words');
  assert.ok(check, '判定件不存在:forbidden-words');
  const ctx = createContext(root, new Set(), config);
  return check.run(ctx, check.discover(ctx));
}

const ROOTS = 'roots.txt';
const base = { rootsFile: ROOTS, allowPatterns: [], exempt: [], scanPrefixes: ['templates/'] };

test('lexical:命中禁用词根必须报出,并带原文与行号', () => {
  const root = fixture({ [ROOTS]: 'banned\n', 'templates/a.md': '# 标题\n这里是 banned 词\n' });
  const found = run(root, base);
  assert.equal(found.length, 1);
  assert.equal(found[0].loc, 2);
  assert.match(found[0].msg, /命中禁用词根「banned」/);
});

test('lexical:允许区间内的命中放行,区间外的仍报出', () => {
  const root = fixture({
    [ROOTS]: 'banned\n',
    'templates/a.md': '允许 banned.md 出现\n另一行 banned-other\n',
  });
  const found = run(root, { ...base, allowPatterns: ['banned\\.md'] });
  assert.equal(found.length, 1);
  assert.equal(found[0].loc, 2);
});

test('lexical:扫描面外不判', () => {
  const root = fixture({ [ROOTS]: 'banned\n', 'scripts/a.mjs': '// banned\n', 'docs/a.md': 'banned\n' });
  assert.deepEqual(run(root, base), []);
});

test('lexical:豁免面与词根表自身不判', () => {
  const root = fixture({ [ROOTS]: 'banned\n', 'templates/a.md': 'banned\n', 'templates/b.md': 'banned\n' });
  const found = run(root, { ...base, exempt: ['templates/b.md'] });
  assert.equal(found.length, 1);
  assert.equal(found[0].file, 'templates/a.md');
});

test('lexical:词根表缺失即故障,不静默放行', () => {
  assert.throws(() => run(fixture({ 'templates/a.md': 'banned\n' }), base), /词根表缺失/);
});

test('lexical:词根表为空即故障', () => {
  assert.throws(() => run(fixture({ [ROOTS]: '# 只有注释\n', 'templates/a.md': '# a\n' }), base), /词根表为空/);
});

test('lexical:非法词根(首尾非字母数字)即故障', () => {
  assert.throws(() => run(fixture({ [ROOTS]: '-bad-\n', 'templates/a.md': '# a\n' }), base), /非法词根/);
});

test('lexical:定向允许只作用于指定文件和指定行,不放宽其他内容', () => {
  const line = '[source]: https://example.test/banned/project';
  const root = fixture({ [ROOTS]: 'banned\n', 'README.md': `${line}\n正文 banned\n`, 'other.md': `${line}\n` });
  const found = run(root, { ...base, scanPrefixes: [''], allowPatternsByFile: { 'README.md': ['^\\[source\\]: https://example\\.test/banned/project$'] } });
  assert.deepEqual(found.map((x) => `${x.file}:${x.loc}`).sort(), ['README.md:2', 'other.md:1']);
});

test('lexical:定向允许与原有全局允许区间合并', () => {
  const root = fixture({ [ROOTS]: 'banned\n', 'README.md': 'banned.md\nsource=banned\n' });
  assert.deepEqual(run(root, { ...base, scanPrefixes: [''], allowPatterns: ['banned\\.md'], allowPatternsByFile: { 'README.md': ['^source=banned$'] } }), []);
});

test('lexical:本仓环境字段豁免不接受点号以外的分隔符', () => {
  const patterns = installedConfig.allowPatterns.filter((pattern) => pattern.endsWith('[a-z_]+'));
  assert.equal(patterns.length, 1);
  const word = patterns[0].match(/^[a-z]+/)[0];
  const root = fixture({
    [ROOTS]: `${word}\n`,
    'templates/a.md': `${word}.event\n${word}-platform\n${word} platform\n${word}.event ${word}\n`,
  });
  const found = run(root, { ...base, allowPatterns: installedConfig.allowPatterns });
  assert.deepEqual(found.map((item) => item.loc), [2, 3, 4]);
});
