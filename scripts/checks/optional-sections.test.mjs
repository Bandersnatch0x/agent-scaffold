// 本仓自加(不在装配模板内):structural 件里那条「可选段配对」的本仓专有判定,自测独立成文件。
// 双件共居一件(structural)是形态使然——它判的就是文本形态;测试按判定 id 取用,与文件划分无关。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync as mkdtempRaw, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';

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
import { fileURLToPath } from 'node:url';
import { createContext } from '../validate.mjs';
import { checks as structural } from './structural.mjs';

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-optional-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

function run(root, config = { optionalSectionExempt: [] }) {
  const check = structural.find((c) => c.id === 'optional-sections');
  assert.ok(check, '判定件不存在:optional-sections');
  const ctx = createContext(root, new Set(), config);
  return check.run(ctx, check.discover(ctx));
}

const NAME = '多代理执行';
const open = `<!-- 可选段:${NAME} 开 -->\n`;
const close = `<!-- 可选段:${NAME} 关闭 -->\n`;

test('optional-sections:成对开关合法,不得报出', () => {
  assert.deepEqual(run(fixture({ 'templates/a.md': `# a\n${open}正文\n${close}` })), []);
});

test('optional-sections:开启后未关闭必须报出', () => {
  const found = run(fixture({ 'templates/a.md': `# a\n${open}正文\n` }));
  assert.equal(found.length, 1);
  assert.equal(found[0].loc, 2);
  assert.match(found[0].msg, /开启后未关闭/);
});

test('optional-sections:关闭无对应开启必须报出', () => {
  assert.match(run(fixture({ 'templates/a.md': `# a\n${close}` }))[0].msg, /关闭无对应开启/);
});

test('optional-sections:交叉嵌套必须报出', () => {
  const root = fixture({
    'templates/a.md': `# a\n<!-- 可选段:甲 开 -->\n<!-- 可选段:乙 开 -->\n<!-- 可选段:甲 关闭 -->\n`,
  });
  assert.match(run(root)[0].msg, /交叉嵌套/);
});

test('optional-sections:重复开启必须报出', () => {
  assert.match(run(fixture({ 'templates/a.md': `# a\n${open}${open}${close}` }))[0].msg, /重复开启/);
});

test('optional-sections:豁免面内的语法示例不判,范围外不判', () => {
  const root = fixture({
    'templates/a.md': `# a\n${open}正文\n`,
    'templates/SLOTS.md': `# 表\n${open}`,
    'docs/b.md': `# b\n${open}`,
  });
  const found = run(root, { optionalSectionExempt: ['templates/SLOTS.md'] });
  assert.equal(found.length, 1);
  assert.equal(found[0].file, 'templates/a.md');
});

// 开关不变量:同一个可选段必须**同名**成对出现在它声明的每份装配件里,
// 且整段删除后不得留下指向它的悬空指针(票 04 判据二)。
test('optional-sections:多代理执行开关在两份装配件里同名成对,关掉后不留悬空指针', () => {
  const OPEN = '<!-- 可选段:多代理执行 开 -->';
  const CLOSE = '<!-- 可选段:多代理执行 关闭 -->';
  for (const rel of ['templates/agents/dev-workflow.md', 'templates/agents/issue-tracker.md']) {
    const text = readFileSync(join(REPO, rel), 'utf8');
    assert.equal(text.split(OPEN).length - 1, 1, `${rel}:开标记不唯一`);
    assert.equal(text.split(CLOSE).length - 1, 1, `${rel}:关闭标记不唯一`);
    const switchedOff = text.replace(/<!-- 可选段:多代理执行 开 -->[\s\S]*?<!-- 可选段:多代理执行 关闭 -->\n?/g, '');
    assert.equal(/多代理/.test(switchedOff), false, `${rel}:关掉开关后仍留「多代理」悬空指针`);
  }
});
