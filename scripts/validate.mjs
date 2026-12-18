#!/usr/bin/env node
// scaffold-stamp: agent-scaffold/templates/validator/validate.mjs@9081221
// 本仓实例:由上述模板装配而来(槽位已按本仓填定);本仓自加的判定另有件,见 scripts/checks/stamp.mjs。
//
// 本仓裁剪(对照 templates/validator/SLOTS.md 的裁剪规则):
//   装   structural / registry / lexical / budget / ownership(五类)+ 本仓自加的 optional-sections 与 stamp
//   不装 doc-format ——本仓的谱与决策记录落议题票,不以文件形态存在,无判定语料
//
// 交付门禁:node scripts/validate.mjs —— 本仓唯一的机械门禁入口。
/**
 * 机械校验器骨架 — 调度壳
 *
 * 本件只有六件事:遍历发现面 → 载入判定件 → 判定件自检 → 调度 → 统一调度判定件自测 → 汇总退出。
 * 判定逻辑一律不进本件,住 checks/ 下各件;每件导出 config 与 checks[]。
 *
 * 两模式(同一条命令,只差一个旗标):
 *   默认 = 交付门禁:判定件全部 + 判定件自测全部调度(穷尽面)。
 *   `--quick` = 快检:只跑判定件,不调度自测——供钩子等秒级场景用。
 *   两模式共用同一组判定件与同一套退码语义,只是深度不同:「本地快检 / 全量归门禁」的分工线。
 * 另有 `--list` 只列判定面就退 0,不跑任何判定;清单由判定件自身导出,不会与实现走散。
 *
 * 退出码:0 = 全绿;1 = 存在违规;2 = 校验器自身故障(件数低于基线、语料低于下限、发现面断言不成立、
 * 判定件自测未全过)。三态可区分是刻意的:自身故障与违规混成一态,会把「门禁坏了」读成「有违规」。
 *
 * 违规行:`<file>:<loc> <kind> <说明> — <hint>`
 * 汇总行:`N checks, M failures, K faults`(faults 必报:只报 failures 会把自身故障读成全绿)
 *
 * 载体:仅 node 内建;无第三方依赖。核心流程为可直测纯函数(runChecks / runSelfTests)。
 */

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = process.env.VALIDATE_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..');
export const CHECKS_DIR = process.env.VALIDATE_CHECKS_DIR || join(ROOT, 'scripts', 'checks');
export const CHECK_FLOOR = 16; // 本仓判定件数(计数的是 checks[] 条目,不是文件数);只增不减
export const SKIP_DIRS = new Set(['.git', '.scratch', '.agents', 'node_modules']);
// 嵌套标记:自测里的子门禁见到它就跳过自测调度。深度因此封在调用点——
// 只压并发数封的是宽度,树深无界时并发仍逐级相乘。
export const NESTED_ENV = 'VALIDATE_NESTED';

// 判定类目闭集五型。类目给逻辑形状,参数给仓情;扩类目须给理由(已有类目能表达的差异一律落参数)。
export const KINDS = new Set(['structural', 'registry', 'lexical', 'budget', 'ownership']);

/**
 * 发现面:仓根下除 SKIP_DIRS 外的全部文件(仓相对路径、正斜杠、已排序)。
 * ctx 不用 this,可自由展开注入 config。
 */
export function createContext(root = ROOT, skipDirs = SKIP_DIRS, config = {}) {
  const cache = new Map();
  const walk = (abs) => {
    const out = [];
    for (const ent of readdirSync(abs, { withFileTypes: true })) {
      if (skipDirs.has(ent.name)) continue;
      const p = join(abs, ent.name);
      if (ent.isDirectory()) out.push(...walk(p));
      else out.push(p);
    }
    return out;
  };
  const all = walk(root)
    .map((p) => p.slice(root.length + 1).replaceAll('\\', '/'))
    .sort();
  const text = (rel) => {
    if (!cache.has(rel)) cache.set(rel, readFileSync(join(root, rel), 'utf8'));
    return cache.get(rel);
  };
  return {
    root,
    all,
    config,
    files: (re) => all.filter((f) => re.test(f)),
    text,
    lines: (rel) => text(rel).split(/\r?\n/),
  };
}

function checkFilesIn(checksDir) {
  if (!existsSync(checksDir)) return [];
  return readdirSync(checksDir).sort();
}

/**
 * 自测子进程的环境:剔除外层测试运行器留下的两个变量。
 * 嵌套跑(门禁的自测里再跑门禁)时,它们在位会让内层运行器不再用失败退码报告结果,
 * 于是一场全红自测被读成「全过」——失败安全方向要求把它剔干净。
 */
function selfTestEnv() {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_TEST_WORKER_ID;
  // 子门禁带着这个标记跑:它只跑判定件,不再调度自测。自测调度只发生在最外层。
  env[NESTED_ENV] = '1';
  return env;
}

/**
 * 载入并运行全部判定件。纯函数:不打印、不退出,结果全在返回值里,便于直测。
 * @returns {Promise<{checks:number, failures:string[], faults:string[]}>}
 */
export async function runChecks(ctx, checksDir = CHECKS_DIR, floor = CHECK_FLOOR) {
  const failures = [];
  const faults = [];
  if (!existsSync(checksDir)) {
    return { checks: 0, failures, faults: [`校验器自身故障:判定件目录不存在:${checksDir}`] };
  }

  // 先全量载入再自检:件可增可拆,故基线数的是**判定件数**而非文件数。
  const loaded = [];
  for (const entry of checkFilesIn(checksDir).filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs'))) {
    try {
      const mod = await import(pathToFileURL(join(checksDir, entry)).href);
      for (const c of mod.checks ?? []) loaded.push({ ...c, config: mod.config ?? {} });
    } catch (e) {
      faults.push(`校验器自身故障:判定件载入失败 ${entry}:${e?.message ?? e}`);
    }
  }

  // 自检一:件数棘轮。少于此数说明判定面被悄悄收窄——静默变窄的门禁比没有门禁更危险。
  if (loaded.length < floor) {
    faults.push(`校验器自身故障:判定件 ${loaded.length} 件低于基线 ${floor} 件;收窄判定面须显式改基线并给理由`);
  }

  let checks = 0;
  for (const c of loaded) {
    if (!c.id || !c.kind || typeof c.run !== 'function') {
      faults.push(`校验器自身故障:判定件契约不完整(需 id / kind / run):${c.id ?? '(无名)'}`);
      continue;
    }
    // 类目闭集:写错的 kind 说明该判定形状没被承认,按自身故障报出,不静默降级成通用判定。
    if (!KINDS.has(c.kind)) {
      faults.push(`校验器自身故障:${c.id} 的判定类目「${c.kind}」不在闭集五型内(${[...KINDS].join(' / ')});扩类目须给理由`);
      continue;
    }
    checks++;
    const sub = { ...ctx, config: c.config };
    // 发现面求值也得包在故障层里:它抛异常若直接冒到顶层,进程会以非零码死掉,
    // 与「有违规」不可区分——三态契约就断了。
    let corpus;
    try {
      corpus = c.discover ? c.discover(sub) : ctx.all;
    } catch (e) {
      faults.push(`校验器自身故障:${c.id} 发现面求值异常:${e?.message ?? e}`);
      continue;
    }
    // 自检二:语料下限。空语料下「零违规」是假绿。
    if (c.floor != null && corpus.length < c.floor) {
      faults.push(`校验器自身故障:${c.id} 语料 ${corpus.length} 低于下限 ${c.floor};发现方式失效或面被收窄`);
      continue;
    }
    // 自检三:发现面断言。关键区域必须真的出现在本次发现结果里。
    for (const must of c.face ?? []) {
      if (!corpus.some((f) => f.startsWith(must))) faults.push(`校验器自身故障:${c.id} 发现面缺关键区域 ${must}`);
    }
    try {
      for (const f of c.run(sub, corpus) ?? []) {
        const hint = f.hint ?? c.hint;
        failures.push(`${f.file}:${f.loc} ${c.kind} ${f.msg}${hint ? ` — ${hint}` : ''}`);
      }
    } catch (e) {
      faults.push(`校验器自身故障:${c.id} 执行异常:${e?.message ?? e}`);
    }
  }
  return { checks, failures, faults };
}

/**
 * 统一调度判定件自测:同一入口既跑判定,也跑资产自带的自测与复现清单。
 * 判定面收窄的三条路都被堵:件数棘轮管「件少了」,逐件对齐管「件没自测」,自测退出码管「件坏了」。
 * 纯函数:不打印、不退出,自测输出只取失败行做成 fault。
 * @returns {{ran:number, faults:string[]}}
 */
export function runSelfTests(checksDir = CHECKS_DIR) {
  const faults = [];
  if (!existsSync(checksDir)) {
    return { ran: 0, faults: [`校验器自身故障:判定件目录不存在:${checksDir}`] };
  }
  const entries = checkFilesIn(checksDir);
  const testFiles = entries.filter((f) => f.endsWith('.test.mjs'));
  const checkFileNames = entries.filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs'));
  // 逐件对齐:每个判定件都要有同形的 <名>.test.mjs。只卡「一支都没有」会放过
  // 「新增一件却没自测」这种更常见的情形。
  const missingSpecs = checkFileNames.filter((f) => !testFiles.includes(f.replace(/\.mjs$/, '.test.mjs')));
  if (missingSpecs.length) {
    faults.push(
      `校验器自身故障:判定件缺同形自测:${missingSpecs.join(', ')};每件须配 <名>.test.mjs(一正一反夹具)`,
    );
  }
  // 运行时探测:自测用 process.execPath 拉起,非 node 运行时(如 bun)跑不起来,
  // 表现为「自测未过」——把「跑不起来」读成「自测失败」会把人引到错处,故显式报出。
  if (process.versions?.bun) {
    faults.push('校验器自身故障:当前运行时不是 node(检测到 process.versions.bun);自测须以真 node 运行,否则「跑不起来」会被读成「自测未过」');
    return { ran: 0, faults };
  }
  // 无自测可跑时**不得**裸起 node --test:零文件参数会让 node 按默认发现面在 cwd 下自扫全仓测试文件,
  // 子门禁借此重新触发本函数,变成无界递归(20 核机上逐级扇出上千进程,实测拖崩桌面)。
  if (testFiles.length === 0) return { ran: 0, faults };
  // 并发上限:自测是嵌套的——gate、judgment-power 的自测会各自再拉起子门禁,子门禁又跑自己的
  // --test,并发数在每一级乘一遍。裸跑(默认并发=核数)时 20 核机上逐级扇出成上千 node 进程,
  // 实测拖崩桌面(深度那条由 NESTED_ENV 封在调用点,见 main)。取 4:同层至多 4 支自测并跑,
  // 嵌套后峰值仍远低于核数;调大前先想清楚它是乘上去的。
  const SELF_TEST_CONCURRENCY = 4;
  const r = spawnSync(
    process.execPath,
    ['--test', `--test-concurrency=${SELF_TEST_CONCURRENCY}`, ...testFiles.map((f) => join(checksDir, f))],
    {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 1_800_000,
      env: selfTestEnv(),
    },
  );
  if (r.error) {
    faults.push(r.error.code === 'ETIMEDOUT'
      ? `校验器自身故障:自测超时(ETIMEDOUT):${r.error.message}`
      : `校验器自身故障:自测启动失败(${r.error.code ?? '未知'}):${r.error.message}`);
    return { ran: testFiles.length, faults };
  }
  if (r.status !== 0) {
    const raw = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    // 先找失败用例行;找不到时**把输出的尾巴带出来**——
    // 非零退出而没有 not ok 或 ✖ 行,可能是启动期失败(如刚被改写的文件读不动),
    // 只回一句「重跑看详情」等于不留线索(实测两次瞬时故障都栽在这里)。
    const failed = [/^\s*not ok /, /^\s*✖ /].flatMap((pattern) =>
      raw.split(/\r?\n/).filter((l) => pattern.test(l)).slice(0, 5).map((l) => l.trim()));
    const tail = raw.trim().split(/\r?\n/).slice(-5).map((l) => l.trim()).join(' / ');
    faults.push(`校验器自身故障:判定件自测未全过(${testFiles.length} 支);${failed.join(' | ') || `无失败用例行,输出尾部:${tail || '(空)'}`}`);
  }
  return { ran: testFiles.length, faults };
}

/**
 * 列出判定面:一条判定一行,带类目、语料下限与所在文件。
 * 门禁守什么不该只能靠翻源码得知;这份清单由判定件自身导出,不会与实现走散。
 */
export async function listChecks(checksDir = CHECKS_DIR) {
  const out = [];
  for (const entry of checkFilesIn(checksDir).filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs'))) {
    const mod = await import(pathToFileURL(join(checksDir, entry)).href);
    for (const c of mod.checks ?? []) {
      out.push({
        id: c.id ?? '(无名)',
        kind: c.kind ?? '(无类目)',
        floor: c.floor ?? null,
        file: entry,
      });
    }
  }
  return out;
}

async function main() {
  // 顶层兜底:任何未预期异常都必须落到 faults(退 2),绝不能以「非零退出码」冒充「有违规」。
  const quick = process.argv.includes('--quick');
  if (process.argv.includes('--list')) {
    const rows = await listChecks();
    for (const row of rows) {
      console.log(`${row.id}\t${row.kind}\t语料下限 ${row.floor ?? '-'}\t${row.file}`);
    }
    console.log(`${rows.length} 条判定`);
    return 0;
  }
  let res;
  try {
    const ctx = createContext();
    res = await runChecks(ctx);
  } catch (e) {
    res = { checks: 0, failures: [], faults: [`校验器自身故障:调度异常:${e?.message ?? e}`] };
  }
  const { checks, failures, faults } = res;
  // 嵌套调用只跑判定件:否则 gate、judgment-power 的自测会各自再拉起完整门禁,
  // 深度无界、并发逐级相乘。自测纪律由最外层那一次负责,不需要每层重复。
  if (!quick && !process.env[NESTED_ENV]) faults.push(...runSelfTests().faults);
  for (const f of failures) console.log(f);
  for (const f of faults) console.log(f);
  if (quick) console.log('快检模式:已跳过判定件自测调度(交付门禁默认模式才是穷尽面)');
  // 汇总行必须带 faults:只报 failures 时,校验器自身故障会读成「0 failures」= 全绿。
  console.log(`${checks} checks, ${failures.length} failures, ${faults.length} faults`);
  return exitCode({ failures, faults });
}

/**
 * 退出码三态:0 = 全绿;1 = 存在违规;2 = 校验器自身故障。
 * 自身故障优先于违规——门禁坏了比门禁报红更严重,两者不能混成一态。
 */
export function exitCode({ failures = [], faults = [] } = {}) {
  if (faults.length) return 2;
  return failures.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
