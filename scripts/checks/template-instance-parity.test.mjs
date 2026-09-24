// 本仓自加(不在装配模板内):模板 ↔ 实例防漂移。
//
// 为什么要这一支:实例件是模板件的副本(改配置、补本地判定),这是「本仓吃自己模板」的必然,
// 但副本会漂——模板里的判定改了、实例里没跟,门禁对两边都说绿。印章只记了来源 commit,不报这件事。
//
// 做法:动态载入两侧模块,逐判定件比对**行为面**(id / 类目 / 语料下限 / 发现面断言 /
// discover 与 run 的函数源),配置与注释布局不计——那正是装配该改的部分。
// 实例独有的判定必须在件内带「本仓自加」标记,免得悄悄长出一件无人认领的判定。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CHECKS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO = join(CHECKS_DIR, '..', '..');
const TPL_DIR = join(REPO, 'templates', 'validator', 'checks');

const norm = (fn) => String(fn).replace(/\s+/g, ' ').trim();
const isCheckFile = (f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs');

const listFiles = async () => {
  const { readdirSync } = await import('node:fs');
  return readdirSync(join(REPO, 'scripts', 'checks')).filter(isCheckFile).sort();
};

const load = async (abs) => import(pathToFileURL(abs).href);

test('防漂移:每个实例判定件的判定面与模板一致(实例独有者须带「本仓自加」标记)', async () => {
  const files = await listFiles();
  assert.ok(files.length > 0, '实例判定面为空,本判定失去意义');
  const drifted = [];
  for (const f of files) {
    const instAbs = join(REPO, 'scripts', 'checks', f);
    const tplAbs = join(TPL_DIR, f);
    const inst = await load(instAbs);
    if (!existsSync(tplAbs)) {
      // 模板里没有这一件:必须是本仓自加,且自己声明了身份
      if (!readFileSync(instAbs, 'utf8').includes('本仓自加')) drifted.push(`${f}:实例独有但未标注「本仓自加」`);
      continue;
    }
    const tpl = await load(tplAbs);
    const byId = (m) => new Map((m.checks ?? []).map((c) => [c.id, c]));
    const tplChecks = byId(tpl);
    const instChecks = byId(inst);
    for (const [id, t] of tplChecks) {
      const i = instChecks.get(id);
      if (!i) {
        drifted.push(`${f}:模板有判定「${id}」而实例没有`);
        continue;
      }
      for (const field of ['kind', 'hint', 'floor']) {
        if (JSON.stringify(t[field]) !== JSON.stringify(i[field])) drifted.push(`${f}#${id}:${field} 不一致`);
      }
      if (JSON.stringify(t.face ?? null) !== JSON.stringify(i.face ?? null)) drifted.push(`${f}#${id}:发现面断言不一致`);
      for (const fn of ['discover', 'run']) {
        const a = t[fn] ? norm(t[fn]) : null;
        const b = i[fn] ? norm(i[fn]) : null;
        if (a !== b) drifted.push(`${f}#${id}:${fn} 函数体已漂移`);
      }
    }
    for (const id of instChecks.keys()) {
      if (!tplChecks.has(id)) {
        // 本地加判定是允许的,但要留标记,免得成为无主判定
        if (!readFileSync(instAbs, 'utf8').includes('本仓自加')) drifted.push(`${f}:判定「${id}」为实例独有但件内无「本仓自加」标记`);
      }
    }
  }
  assert.deepEqual(drifted, [], `模板与实例已漂移:\n  ${drifted.join('\n  ')}`);
});

test('防漂移:调度壳的导出函数与模板一致(配置常量除外)', async () => {
  const inst = await load(join(REPO, 'scripts', 'validate.mjs'));
  const tpl = await load(join(REPO, 'templates', 'validator', 'validate.mjs'));
  const drifted = [];
  for (const name of ['createContext', 'runChecks', 'runSelfTests', 'exitCode']) {
    if (typeof tpl[name] !== 'function' || typeof inst[name] !== 'function') {
      drifted.push(`导出函数缺失:${name}`);
      continue;
    }
    if (norm(tpl[name]) !== norm(inst[name])) drifted.push(`调度壳函数已漂移:${name}`);
  }
  assert.deepEqual([...inst.KINDS].sort(), [...tpl.KINDS].sort(), '判定类目闭集不一致');
  assert.deepEqual(drifted, [], `调度壳与模板已漂移:\n  ${drifted.join('\n  ')}`);
});

test('防漂移:比较器本身认得出差异(拿两个已知不同的函数自检)', () => {
  const a = { run() { return []; } };
  const b = { run() { return [1]; } };
  assert.notEqual(norm(a.run), norm(b.run));
  assert.equal(norm(a.run), norm({ run() { return []; } }.run));
});
