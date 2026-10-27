// 本仓自加:运行辅助资产模板与本仓实现的逐字节防漂移检查。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const files = [
  ['templates/runtime/automation-policy.mjs', 'scripts/automation-policy.mjs'],
  ['templates/runtime/platform-observer.mjs', 'scripts/platform-observer.mjs'],
  ['templates/runtime/merge-executor.mjs', 'scripts/merge-executor.mjs'],
  ['templates/runtime/checks/automation-policy.test.mjs', 'scripts/checks/automation-policy.test.mjs'],
  ['templates/runtime/checks/platform-observer.test.mjs', 'scripts/checks/platform-observer.test.mjs'],
  ['templates/runtime/checks/merge-executor.test.mjs', 'scripts/checks/merge-executor.test.mjs'],
];

const withoutStamp = (text) => text.replace(/^\/\/ scaffold-stamp: .*\r?\n/m, '');

test('运行辅助资产:模板与本仓实现除印章外逐字节一致', () => {
  for (const [template, implementation] of files) {
    assert.equal(withoutStamp(readFileSync(template, 'utf8')), withoutStamp(readFileSync(implementation, 'utf8')), `${template} 漂移`);
  }
});
