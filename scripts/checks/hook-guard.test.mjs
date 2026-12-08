// 本仓自加(不在装配模板内):本地面守卫钩子的对抗自测。
//
// 为什么单列一件:守卫是本仓唯一「会被宿主真执行」的拦阻件,而它的输入端是 JSON——
// 抽字段的方法一错,拦阻就整类失效,且失效时**完全静默**(退出 0 与「放行」不可区分)。
// 实测踩过:用 sed 抽 "command" 字段,命令里出现 JSON 转义的引号时抽取在该处截断,
// 于是 `echo "x" && git reset --hard` 直接放过。
//
// 夹具从**模板**装配(不测本仓已装副本),这样模板改坏了当场红;装配方式与 dogfood 同源。
// 无 sh 的环境(部分 Windows)按跳过处理并说明,不伪装成通过。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// 宿主配置目录名是环境事实,从模板树读出来——不写字面量(写了会命中本仓的外部名判定)。
const HOST_ROOT = join(REPO, 'templates', 'hooks', 'host');
const TPL = join(HOST_ROOT, readdirSync(HOST_ROOT).sort()[0]);

/** 找一个能用的 POSIX shell;没有就返回 null(调用方跳过)。 */
function findShell() {
  for (const c of ['sh', 'bash', 'C:/Program Files/Git/bin/sh.exe', 'E:/Git/Git/bin/sh.exe']) {
    const r = spawnSync(c, ['-c', 'true']);
    if (!r.error && r.status === 0) return c;
  }
  return null;
}

/** 按装配规则把模板守卫落成可执行件:填槽、删装配指引注释、去掉印章行后的指引段。 */
function assemble(shell) {
  const src = readFileSync(join(TPL, 'guard-command'), 'utf8').split('\n');
  const keep = [];
  let inGuide = false;
  for (const line of src) {
    if (/^#\s*装配指引/.test(line)) { inGuide = true; continue; }
    if (inGuide) { if (line.startsWith('#')) continue; inGuide = false; }
    keep.push(line);
  }
  const text = keep.join('\n')
    .replaceAll('{{guard-patterns}}', '*"push --force"*|*"push -f"*|*"reset --hard"*|*"clean -fd"*|*"branch -D"*')
    .replaceAll('{{template-commit}}', '0000000');
  const dir = mkdtempSync(join(tmpdir(), 'hook-guard-'));
  const path = join(dir, 'guard-command');
  writeFileSync(path, text);
  return { dir, path, shell };
}

/** 喂一份 JSON,返回退出码与 stderr。 */
function feed(fix, payload) {
  const r = spawnSync(fix.shell, [fix.path], { input: payload, encoding: 'utf8' });
  return { code: r.status, err: `${r.stderr ?? ''}`.trim() };
}

const SHELL = findShell();
const skip = SHELL ? false : '本机没有可用的 POSIX shell(sh/bash),守卫无法被执行——跳过而非伪装通过';

test('守卫拦截:裸形态的危险命令', { skip }, () => {
  const fix = assemble(SHELL);
  try {
    // 裸形态:抽字段的方法对不对都能拦住——它是基线,不是本件的重点
    const r = feed(fix, '{"tool_input":{"command":"git reset --hard HEAD~1"}}');
    assert.equal(r.code, 2, `应拦下并退 2,实得 ${r.code}`);
    assert.match(r.err, /守卫:/, 'stderr 应打印拦截文案');
  } finally {
    rmSync(fix.dir, { recursive: true, force: true });
  }
});

test('守卫拦截:命令里含 JSON 转义引号(曾整类漏过)', { skip }, () => {
  const fix = assemble(SHELL);
  try {
    // 这条是回归钉:命令里先出现一个带引号的字符串,危险命令在它之后。
    // sed 抽字段的写法会在此截断 → 退出 0 = 静默放行,故必须断言拦住。
    const payload = '{"tool_input":{"command":"echo \\"x\\" && git reset --hard HEAD~1"}}';
    const r = feed(fix, payload);
    assert.equal(r.code, 2, `转义引号后的危险命令必须同样被拦(实得 ${r.code});抽字段截断即为此回归`);
  } finally {
    rmSync(fix.dir, { recursive: true, force: true });
  }
});

test('守卫放行:常规命令', { skip }, () => {
  const fix = assemble(SHELL);
  try {
    const r = feed(fix, '{"tool_input":{"command":"git status --short"}}');
    assert.equal(r.code, 0, `常规命令应放行(实得 ${r.code})`);
    assert.equal(r.err, '', '放行时不应打印拦截文案');
  } finally {
    rmSync(fix.dir, { recursive: true, force: true });
  }
});

test('守卫放行:只在说明字段里提到危险命令(真解析的收益)', { skip }, () => {
  const fix = assemble(SHELL);
  try {
    // 真 JSON 解析只取 tool_input.command,故说明字段里的措辞不构成误拦;
    // 退化成「整段匹配」的兜底路径会拦它——那是刻意的方向(宁可误拦,不可漏拦)。
    const payload = '{"tool_input":{"command":"git status","description":"never run \\"reset --hard\\""}}';
    const r = feed(fix, payload);
    assert.equal(r.code, 0, `说明字段里的措辞不应拦下常规命令(实得 ${r.code})`);
  } finally {
    rmSync(fix.dir, { recursive: true, force: true });
  }
});

test('模板守卫存在且带槽位(装配前置)', () => {
  assert.ok(existsSync(join(TPL, 'guard-command')), '模板守卫缺失:装配与上面几条自测都失去对象');
  const t = readFileSync(join(TPL, 'guard-command'), 'utf8');
  assert.match(t, /\{\{guard-patterns\}\}/, '槽位 {{guard-patterns}} 缺失');
  assert.match(t, /JSON\.parse/, '守卫须用真 JSON 解析取命令文本');
  // 只查**代码位**的 sed 抽字段(注释里引用旧写法是留档,不算退回)
  assert.ok(!/^\s*cmd=\$\(sed/m.test(t), '抽字段退回 sed 写法:转义引号截断的回归会复现');
});
