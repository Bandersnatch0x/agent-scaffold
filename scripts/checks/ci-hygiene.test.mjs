// 本仓自加(不在装配模板内):ci-hygiene 判定的自测。
// 双向对抗:合规工作流必须零违规,四类反例必须逐条报出。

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
import { createContext } from '../validate.mjs';
import { checks as ciHygiene } from './ci-hygiene.mjs';

const WF = '.github/workflows/x.yml';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-ci-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

function run(root) {
  const check = ciHygiene.find((c) => c.id === 'ci-hygiene');
  assert.ok(check, '判定件不存在:ci-hygiene');
  const ctx = createContext(root, new Set(), {});
  return check.run(ctx, check.discover(ctx));
}

const OK_SHA = '3d3c42e5aac5ba805825da76410c181273ba90b1';
const good = `name: x

on:
  push:

permissions: {}

jobs:
  a:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@${OK_SHA} # v7.0.1
      - run: echo ok
`;

test('ci-hygiene:合规工作流零违规', () => {
  assert.deepEqual(run(fixture({ [WF]: good })), []);
});

test('ci-hygiene:真实工作流的 on 移至 jobs 后仍零违规', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/gate.yml', import.meta.url), 'utf8');
  const trigger = workflow.match(/^on:\r?\n(?:[ \t]+[^\n]*\r?\n)+/m)?.[0];
  assert.ok(trigger, '真实工作流应有块状 on 声明');
  assert.deepEqual(run(fixture({ [WF]: workflow })), []);
  const reordered = `${workflow.replace(trigger, '')}\n${trigger}`;
  assert.deepEqual(run(fixture({ [WF]: reordered })), []);
});

test('ci-hygiene:jobs 后置 env 子键不成为作业', () => {
  const workflow = `${good}env:
  FIRST:
  SECOND:
`;
  assert.deepEqual(run(fixture({ [WF]: workflow })), []);
});

test('ci-hygiene:空行和零缩进注释不截断作业属性及后续作业', () => {
  const workflow = `on: [push]
permissions: {}
jobs:

# 首个作业
  first:
    permissions: {}

# 第二个作业
  second:
    runs-on: ubuntu-latest

# 末尾作业的属性
    permissions: {}
    timeout-minutes: 10
`;
  assert.deepEqual(run(fixture({ [WF]: workflow })), [
    { file: WF, loc: 6, msg: '作业缺少正数 timeout-minutes(防止门禁永久挂起)' },
  ]);
});

test('ci-hygiene:后置顶层映射不能补足缺失属性且违规保留绝对行号', () => {
  const workflow = `name: boundary
permissions: {}
jobs:
  first:
    timeout-minutes: 10
  second:
    runs-on: ubuntu-latest
env:
  CONFIG: |
    permissions: {}
    timeout-minutes: 10
on:
  push:
`;
  assert.deepEqual(run(fixture({ [WF]: workflow })), [
    { file: WF, loc: 4, msg: '作业缺少显式 permissions(每个作业都必须声明最小权限)' },
    { file: WF, loc: 6, msg: '作业缺少显式 permissions(每个作业都必须声明最小权限)' },
    { file: WF, loc: 6, msg: '作业缺少正数 timeout-minutes(防止门禁永久挂起)' },
  ]);
});

test('ci-hygiene:动作未钉全 SHA 必须报出', () => {
  const bad = good.replace(`actions/checkout@${OK_SHA} # v7.0.1`, 'actions/checkout@v7');
  const found = run(fixture({ [WF]: bad }));
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /未钉全 SHA/);
});

test('ci-hygiene:钉了 SHA 但缺版本注释必须报出', () => {
  const bad = good.replace(`actions/checkout@${OK_SHA} # v7.0.1`, `actions/checkout@${OK_SHA}`);
  const found = run(fixture({ [WF]: bad }));
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /缺版本注释/);
});

test('ci-hygiene:注释不像版本号(散文)必须报出', () => {
  // 旧正则 /#\s*v?\d/ 宽到 `# 3 reasons` 都算通过,这条判定形同虚设
  const bad = good.replace(`actions/checkout@${OK_SHA} # v7.0.1`, `actions/checkout@${OK_SHA} # 3 reasons`);
  const found = run(fixture({ [WF]: bad }));
  assert.ok(found.some((f) => /缺版本注释/.test(f.msg)), '散文注释应被判缺版本注释');
  const ok = fixture({ [WF]: good.replace(`actions/checkout@${OK_SHA} # v7.0.1`, `actions/checkout@${OK_SHA} # v7.0.1 pinned`) });
  assert.deepEqual(run(ok), []);
});

test('ci-hygiene:缺顶层 permissions 必须报出', () => {
  const bad = good.replace('permissions: {}\n\n', '');
  assert.ok(run(fixture({ [WF]: bad })).some((f) => /未在顶层声明 permissions/.test(f.msg)));
});

test('ci-hygiene:顶层权限不能替代作业显式权限', () => {
  const bad = good.replace('    permissions:\n      contents: read\n', '');
  assert.deepEqual(run(fixture({ [WF]: bad })), [
    { file: WF, loc: 9, msg: '作业缺少显式 permissions(每个作业都必须声明最小权限)' },
  ]);
});

test('ci-hygiene:作业空权限集也算显式声明', () => {
  const emptyPermissions = good.replace('    permissions:\n      contents: read', '    permissions: {}');
  assert.deepEqual(run(fixture({ [WF]: emptyPermissions })), []);
});

test('ci-hygiene:相邻作业的权限不能替代缺失声明', () => {
  const twoJobs = `${good}  b:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions: {}
    steps:
      - run: echo b
`;
  assert.deepEqual(run(fixture({ [WF]: twoJobs })), []);
  const missingSecond = twoJobs.replace('    permissions: {}\n', '');
  assert.deepEqual(run(fixture({ [WF]: missingSecond })), [
    { file: WF, loc: 17, msg: '作业缺少显式 permissions(每个作业都必须声明最小权限)' },
  ]);
  const missingFirst = twoJobs.replace('    permissions:\n      contents: read\n', '');
  assert.deepEqual(run(fixture({ [WF]: missingFirst })), [
    { file: WF, loc: 9, msg: '作业缺少显式 permissions(每个作业都必须声明最小权限)' },
  ]);
});

test('ci-hygiene:危险触发器无豁免注释必须报出,带豁免注释则不报', () => {
  const bad = good.replace('on:\n  push:', 'on:\n  pull_request_target:');
  assert.ok(run(fixture({ [WF]: bad })).some((f) => /危险触发器 pull_request_target/.test(f.msg)));
  const ok = bad.replace('  pull_request_target:', '  # ci-hygiene: allow dangerous-trigger - 触发面不检出不可信代码\n  pull_request_target:');
  assert.deepEqual(run(fixture({ [WF]: ok })), []);
});

test('ci-hygiene:内联列表写法 on: [t] 的危险触发器必须报出,带豁免则不报', () => {
  // 内联列表是第三种写法,曾整类漏过:只认 t: 与 - t 时,写成 on: [pull_request_target] 检出为假。
  const bad = good.replace('on:\n  push:', 'on: [push, pull_request_target]');
  assert.ok(run(fixture({ [WF]: bad })).some((f) => /危险触发器 pull_request_target/.test(f.msg)));
  // 豁免注释放上一行:内联行须以 ] 收尾才能被解析,行内加注释会破坏该写法。
  const ok = good.replace(
    'on:\n  push:',
    '# ci-hygiene: allow dangerous-trigger - 触发面不检出不可信代码\non: [push, pull_request_target]',
  );
  assert.deepEqual(run(fixture({ [WF]: ok })), []);
});

test('ci-hygiene:缺顶层 on / jobs 与制表符缩进必须报出', () => {
  assert.ok(run(fixture({ [WF]: 'name: x\npermissions: {}\n' })).some((f) => /缺顶层 on/.test(f.msg)));
  assert.ok(run(fixture({ [WF]: 'name: x\non:\n  push:\npermissions: {}\n' })).some((f) => /缺顶层 jobs/.test(f.msg)));
  assert.ok(run(fixture({ [WF]: `${good}\n\tbad: 1\n` })).some((f) => /制表符/.test(f.msg)));
});

test('ci-hygiene:缺硬超时必须报出', () => {
  const bad = good.replace('    timeout-minutes: 10\n', '');
  assert.ok(run(fixture({ [WF]: bad })).some((f) => /timeout-minutes/.test(f.msg)));
});

test('ci-hygiene:多作业必须逐作业声明硬超时', () => {
  const twoJobs = good.replace('  a:\n', '  a:\n').replace('      - run: echo ok\n', '      - run: echo ok\n  b:\n    runs-on: ubuntu-latest\n    permissions:\n      contents: read\n    steps:\n      - run: echo b\n');
  const found = run(fixture({ [WF]: twoJobs }));
  assert.equal(found.filter((f) => /timeout-minutes/.test(f.msg)).length, 1);
});

test('ci-hygiene:独立成行的 uses 同样受理(合规不报,未钉 SHA 必报)', () => {
  const ok = fixture({ [WF]: good.replace(`- uses: actions/checkout@${OK_SHA} # v7.0.1`, `- run: echo x\n      - uses: actions/checkout@${OK_SHA} # v7.0.1`) });
  assert.deepEqual(run(ok), []);
  const bad = fixture({ [WF]: good.replace(`- uses: actions/checkout@${OK_SHA} # v7.0.1`, `- run: echo x\n      - uses: actions/checkout@main`) });
  assert.ok(run(bad).some((f) => /未钉全 SHA/.test(f.msg)));
});

test('ci-hygiene:语料面为空(工作流目录不存在)不算零违规', () => {
  const root = fixture({ 'README.md': '# x\n' });
  const check = ciHygiene.find((c) => c.id === 'ci-hygiene');
  const ctx = createContext(root, new Set(), {});
  assert.deepEqual(check.discover(ctx), []);
});
