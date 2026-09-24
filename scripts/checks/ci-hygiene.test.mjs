// 本仓自加(不在装配模板内):ci-hygiene 判定的自测。
// 双向对抗:合规工作流必须零违规,四类反例必须逐条报出。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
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
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@${OK_SHA} # v7.0.1
      - run: echo ok
`;

test('ci-hygiene:合规工作流零违规', () => {
  assert.deepEqual(run(fixture({ [WF]: good })), []);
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

test('ci-hygiene:缺顶层 permissions 必须报出', () => {
  const bad = good.replace('permissions: {}\n\n', '');
  assert.ok(run(fixture({ [WF]: bad })).some((f) => /未在顶层声明 permissions/.test(f.msg)));
});

test('ci-hygiene:危险触发器无豁免注释必须报出,带豁免注释则不报', () => {
  const bad = good.replace('on:\n  push:', 'on:\n  pull_request_target:');
  assert.ok(run(fixture({ [WF]: bad })).some((f) => /危险触发器 pull_request_target/.test(f.msg)));
  const ok = bad.replace('  pull_request_target:', '  # ci-hygiene: allow dangerous-trigger - 触发面不检出不可信代码\n  pull_request_target:');
  assert.deepEqual(run(fixture({ [WF]: ok })), []);
});

test('ci-hygiene:缺顶层 on / jobs 与制表符缩进必须报出', () => {
  assert.ok(run(fixture({ [WF]: 'name: x\npermissions: {}\n' })).some((f) => /缺顶层 on/.test(f.msg)));
  assert.ok(run(fixture({ [WF]: 'name: x\non:\n  push:\npermissions: {}\n' })).some((f) => /缺顶层 jobs/.test(f.msg)));
  assert.ok(run(fixture({ [WF]: `${good}\n\tbad: 1\n` })).some((f) => /制表符/.test(f.msg)));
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
