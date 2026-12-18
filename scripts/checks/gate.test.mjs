// 本仓自加(不在装配模板内):门禁端到端回归。
// 验的是「一条命令进出三态」:干净退 0、有违规退 1、门禁自身坏了退 2,且汇总行必报 faults。
//
// 夹具刻意用**合成判定面**(临时目录里的平凡判定件),不用本仓真实的判定件面:
// 门禁会把 checks/ 下的自测一并拉起,若这里再拉起真实面,就会自测套自测地递归下去。

/**
 * 判定面按调度壳的件数基线 CHECK_FLOOR 生成同量平凡件,且**逐件配同形自测**(调度壳的硬要求),
 * 故基线或自测规则的改动不会让本文件失效。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync as mkdtempRaw, readdirSync, unlinkSync, writeFileSync, rmSync } from 'node:fs';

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
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHECK_FLOOR, NESTED_ENV } from '../validate.mjs';

const CHECKS_DIR = dirname(fileURLToPath(import.meta.url));
const GATE = join(CHECKS_DIR, '..', 'validate.mjs');

const TRIVIAL = (id, extra = '') =>
  `export const checks = [{ id: '${id}', kind: 'structural', hint: '照做即可', run() { return []; }${extra} }];\n`;
const TRIVIAL_TEST = (id) => `import { test } from 'node:test';\ntest('${id}', () => {});\n`;

function face(overrides = {}, withTests = true) {
  const dir = mkdtempSync(join(tmpdir(), 'validator-gate-face-'));
  for (let i = 0; i < CHECK_FLOOR; i += 1) {
    writeFileSync(join(dir, `c${i}.mjs`), overrides[i] ?? TRIVIAL(`ok${i}`));
    if (withTests) writeFileSync(join(dir, `c${i}.test.mjs`), TRIVIAL_TEST(`c${i}`));
  }
  return dir;
}

function gate(checksDir, root = undefined, extraEnv = {}) {
  const env = { ...process.env };
  // 外层测试运行器留下的变量会让子进程退码失真,这里一并剔除
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_TEST_WORKER_ID;
  // 嵌套标记同样要剔:本文件验的是「最外层那一次」的完整行为,带着它跑会静默跳过自测调度
  delete env[NESTED_ENV];
  Object.assign(env, { VALIDATE_CHECKS_DIR: checksDir }, extraEnv);
  if (root) env.VALIDATE_ROOT = root;
  const r = spawnSync(process.execPath, [GATE], { encoding: 'utf8', env });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

const summary = (out) => {
  const m = out.match(/(\d+) checks, (\d+) failures, (\d+) faults/);
  assert.ok(m, `输出里没有汇总行:\n${out}`);
  return { checks: Number(m[1]), failures: Number(m[2]), faults: Number(m[3]) };
};

test('门禁端到端:满基线且零违规退 0', () => {
  const r = gate(face());
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(summary(r.out), { checks: CHECK_FLOOR, failures: 0, faults: 0 });
});

// ponytail: 仅在夹具子进程注入 spawn 结果，验证分支而不等待生产 timeout。
function gateWithSelfTestResult(result) {
  const dir = face();
  const preload = join(mkdtempSync(join(tmpdir(), 'validator-gate-spawn-')), 'spawn-result.mjs');
  writeFileSync(preload, [
    "import childProcess from 'node:child_process';",
    "import { syncBuiltinESMExports } from 'node:module';",
    `const result = ${JSON.stringify({ status: 1, signal: null, stdout: '', stderr: '', ...result })};`,
    'const original = childProcess.spawnSync;',
    'childProcess.spawnSync = (command, args, options) => args?.[0] === "--test"',
    '  ? { ...result, ...(result.error ? { error: Object.assign(new Error(result.error), result.errorCode ? { code: result.errorCode } : {}) } : {}) }',
    '  : original(command, args, options);',
    'syncBuiltinESMExports();',
  ].join('\n'));
  return gate(dir, undefined, {
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(preload).href}`.trim(),
  });
}

for (const [name, result, expected] of [
  ['ETIMEDOUT 明确报告自测超时', {
    status: null, signal: 'SIGTERM', error: 'spawnSync ETIMEDOUT', errorCode: 'ETIMEDOUT',
    stdout: '✖ 不应把部分输出作为完成的测试失败摘要\n',
  }, '自测超时(ETIMEDOUT):spawnSync ETIMEDOUT'],
  ['ENOENT 明确报告自测启动失败', {
    status: null, signal: null, error: 'spawnSync ENOENT', errorCode: 'ENOENT',
  }, '自测启动失败(ENOENT):spawnSync ENOENT'],
  ['子进程测试失败保留真实失败摘要', {
    status: 1, stdout: '✖ observed-test-failure\n', stderr: 'failed details\n',
  }, `判定件自测未全过(${CHECK_FLOOR} 支);✖ observed-test-failure`],
  ['无失败行时保留末五行并排除成功与信息行', {
    stdout: '不应保留的首行\r\n不应保留的次行\r\n  ℹ tests 0\r\n  ✔ 通过用例\r\n',
    stderr: '  诊断三\r\n  诊断四\r\n  诊断五\r\n',
  }, `判定件自测未全过(${CHECK_FLOOR} 支);无失败用例行,输出尾部:ℹ tests 0 / ✔ 通过用例 / 诊断三 / 诊断四 / 诊断五`],
  ['无输出时保留空输出兜底', {},
    `判定件自测未全过(${CHECK_FLOOR} 支);无失败用例行,输出尾部:(空)`],
  ['进程被信号终止且无 spawn error 时归类为测试运行失败', {
    status: null, signal: 'SIGTERM', stderr: '进程收到 SIGTERM\n',
  }, `判定件自测未全过(${CHECK_FLOOR} 支);无失败用例行,输出尾部:进程收到 SIGTERM`],
]) {
  test(`门禁端到端:${name}`, () => {
    const r = gateWithSelfTestResult(result);
    assert.equal(r.status, 2, r.out);
    assert.deepEqual(summary(r.out), { checks: CHECK_FLOOR, failures: 0, faults: 1 });
    assert.deepEqual(r.out.trim().split(/\r?\n/), [
      `校验器自身故障:${expected}`,
      `${CHECK_FLOOR} checks, 0 failures, 1 faults`,
    ]);
  });
}
test('门禁端到端:有违规退 1,违规行带 kind 与修复指引', () => {
  const r = gate(
    face({
      0: `export const checks = [{ id: 'hits', kind: 'structural', hint: '改指向真实路径', run() { return [{ file: 'docs/x.md', loc: 3, msg: '相对链接目标不存在' }]; } }];\n`,
    }),
  );
  assert.equal(r.status, 1, r.out);
  assert.deepEqual(summary(r.out), { checks: CHECK_FLOOR, failures: 1, faults: 0 });
  assert.match(r.out, /docs\/x\.md:3 structural 相对链接目标不存在 — 改指向真实路径/);
});

test('门禁端到端:判定件执行异常退 2,且 faults 不得被读成 0', () => {
  const r = gate(face({ 0: `export const checks = [{ id: 'boom', kind: 'structural', run() { throw new Error('炸了'); } }];\n` }));
  assert.equal(r.status, 2, r.out);
  assert.equal(summary(r.out).faults, 1);
  assert.match(r.out, /校验器自身故障:boom 执行异常:炸了/);
});

test('门禁端到端:发现面求值抛异常也退 2(不得以非零码冒充「有违规」)', () => {
  const r = gate(
    face({
      0: `export const checks = [{ id: 'badDiscover', kind: 'structural', discover() { throw new Error('发现面炸了'); }, run() { return []; } }];\n`,
    }),
  );
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /校验器自身故障:badDiscover 发现面求值异常:发现面炸了/);
});

test('门禁端到端:没填够基线(判定面被收窄)退 2', () => {
  const dir = face();
  assert.equal(gate(dir).status, 0);
  const last = readdirSync(dir).filter((f) => /^c\d+\.mjs$/.test(f)).sort().at(-1);
  unlinkSync(join(dir, last));
  const after = gate(dir);
  assert.equal(after.status, 2, after.out);
  assert.match(after.out, /低于基线/);
});

test('门禁端到端:判定件缺同形自测退 2', () => {
  const r = gate(face({}, false));
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /判定件缺同形自测/);
});

test('门禁端到端:嵌套调用不调度自测(子门禁只跑判定件)', () => {
  // 同上一条同用的面(无同形自测):不带嵌套标记退 2,带上后退 0。
  // 差别只可能来自「自测调度被跳过」——这正是深度封顶的契约。
  const r = gate(face({}, false), undefined, { [NESTED_ENV]: '1' });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(summary(r.out), { checks: CHECK_FLOOR, failures: 0, faults: 0 });
});
