// 本仓自加:运行辅助资产模板与本仓实现的逐字节防漂移检查。
//
// 对应关系取自族表(agents-parity.mjs 的 FAMILIES, mode: 'bytes'),本文件不再自持一份清单。
// 这一族不带槽位,装配不改内容,所以比的是逐字节——与判定件那族「按行为面比」是两种尺度。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAMILIES } from './agents-parity.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FAMILY = FAMILIES.find((item) => item.mode === 'bytes');
const withoutStamp = (text) => text.replace(/^\/\/ scaffold-stamp: .*\r?\n/m, '');

test('运行辅助资产:模板与本仓实现除印章外逐字节一致', () => {
  for (const { template, instance } of FAMILY.pairs) {
    assert.ok(existsSync(join(REPO, template)), `模板缺失:${template}`);
    assert.ok(existsSync(join(REPO, instance)), `实例缺失:${instance}`);
    assert.equal(
      withoutStamp(readFileSync(join(REPO, template), 'utf8')),
      withoutStamp(readFileSync(join(REPO, instance), 'utf8')),
      `${template} 漂移`,
    );
  }
});
