// 本仓自加(不在装配模板内):shell-lf 判定的自测。
// 双向对抗:CRLF 壳脚本必须报出,LF 壳脚本与非壳文件必须不报。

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
import { checks as shellLf } from './shell-lf.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-shelllf-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

function run(root) {
  const check = shellLf.find((c) => c.id === 'shell-lf');
  assert.ok(check, '判定件不存在:shell-lf');
  const ctx = createContext(root, new Set(), {});
  return check.run(ctx, check.discover(ctx));
}

test('shell-lf:LF 壳脚本合法,不得报出', () => {
  const root = fixture({ 'templates/hooks/git/pre-commit': '#!/bin/sh\nexit 0\n' });
  assert.deepEqual(run(root), []);
});

test('shell-lf:CRLF 壳脚本必须报出', () => {
  const root = fixture({ 'templates/hooks/git/pre-commit': '#!/bin/sh\r\nexit 2\r\n' });
  const found = run(root);
  assert.equal(found.length, 1);
  assert.equal(found[0].file, 'templates/hooks/git/pre-commit');
  assert.match(found[0].msg, /含 CR/);
});

test('shell-lf:非壳文件即使含 CR 也不判', () => {
  const root = fixture({ 'templates/agents/AGENTS.md': '<!-- x -->\r\n正文\r\n' });
  assert.deepEqual(run(root), []);
});

test('shell-lf:其他解释器行首同样受理(env sh / bash)', () => {
  const root = fixture({
    'a': '#!/usr/bin/env bash\r\necho x\r\n',
    'b': '#!/bin/bash\r\necho x\r\n',
  });
  assert.equal(run(root).length, 2);
});
