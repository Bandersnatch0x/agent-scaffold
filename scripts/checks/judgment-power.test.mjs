// 本仓自加(不在装配模板内):判定力回归。
//
// 为什么要有这一支:单件夹具验的是「判定件被喂坏数据时会报」,验不了「整套门禁在**真仓**上
// 还认得出每一类违规」。交付时曾用一支一次性脚本做过这件事,按 dev-workflow「审计与测试产物
// 沉淀为可复跑资产」的要求,改成这一支常驻自测。
//
// 做法:把本仓**复制**一份到临时目录,在副本上逐例破坏真文件、跑副本自己的门禁、断言退出码与
// 判定类目,然后还原。全程不动真仓一个字节;副本里剔掉会再拉起门禁的三支自测,避免自测套自测。

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync as mkdtempRaw, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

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
const REPO = join(CHECKS_DIR, '..', '..');

// 这三支自身会再拉起门禁(或复制整仓),副本里剔掉。
const RECURSIVE = ['gate.test.mjs', 'judgment-power.test.mjs', 'template-instance-parity.test.mjs'];

// 禁用词根**从词根表现取**,不在本文件里写出任何一个外部名——
// 词法判定面覆盖全仓,写进字面量会被自己的门禁报出(实测撞过)。
const FORBIDDEN_ROOT = readFileSync(join(REPO, 'scripts', 'external-names.txt'), 'utf8')
  .split(/\r?\n/)
  .map((l) => l.replace(/#.*$/, '').trim())
  .filter(Boolean)[0];

let COPY = '';

before(() => {
  COPY = mkdtempSync(join(tmpdir(), 'validator-power-'));
  cpSync(REPO, COPY, {
    recursive: true,
    filter: (src) => {
      const rel = src.slice(REPO.length + 1).replaceAll('\\', '/');
      if (!rel) return true;
      if (/^(\.git|\.scratch|\.agents|node_modules)(\/|$)/.test(rel)) return false;
      if (rel.startsWith('scripts/checks/') && RECURSIVE.includes(rel.slice('scripts/checks/'.length))) return false;
      return true;
    },
  });
  // 副本里的件自测换成平凡件:本支验的是**判定力**,不是副本的自测;留着真自测会让
  // 每次子门禁都拉起一堆子进程(实测把门禁从秒级拖到 23s)。
  const copyChecks = join(COPY, 'scripts', 'checks');
  for (const f of readdirSync(copyChecks)) {
    if (f.endsWith('.test.mjs')) rmSync(join(copyChecks, f));
  }
  for (const f of readdirSync(copyChecks).filter((x) => x.endsWith('.mjs'))) {
    const id = f.replace(/\.mjs$/, '');
    writeFileSync(join(copyChecks, `${id}.test.mjs`), `import { test } from 'node:test';\ntest('${id}', () => {});\n`);
  }
});

/** 跑副本自己的门禁。 */
function gate() {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_TEST_WORKER_ID;
  delete env.VALIDATE_ROOT;
  delete env.VALIDATE_CHECKS_DIR;
  // 本文件验的是最外层门禁的判定力,嵌套标记会让自测调度被跳过
  delete env[NESTED_ENV];
  const r = spawnSync(process.execPath, [join(COPY, 'scripts', 'validate.mjs')], { encoding: 'utf8', env, cwd: COPY });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

const path = (rel) => join(COPY, rel);

/** 破坏 → 断言 → 还原。mutate 返回还原函数(省略则按内容还原)。 */
function probe(rel, mutate, expect) {
  const abs = path(rel);
  const before_ = existsSync(abs) ? readFileSync(abs) : null;
  const undo = mutate(abs) ?? (() => (before_ === null ? rmSync(abs, { force: true }) : writeFileSync(abs, before_)));
  const r = gate();
  undo();
  assert.equal(r.status, expect.status, `[${rel}] 退出码不符;输出:\n${r.out}`);
  assert.match(r.out, expect.match, `[${rel}] 未报出预期内容;输出:\n${r.out}`);
}

test('判定力:副本上的门禁自身无故障(基准)', () => {
  const r = gate();
  // 副本从活仓复制,活仓有违规副本就有。这里若要求零违规,活仓一脏这条自测先挂,
  // 违规就被算成「校验器自身故障」,退码从 1 变成 2——三态契约恰在最该分清时失效。
  // 基准只保证门禁自身没坏;违规数由门禁自己报,不自测代报。
  assert.notEqual(r.status, 2, r.out);
  assert.match(r.out, /^\d+ checks, \d+ failures, 0 faults$/m);
});

test('判定力:登记类 —— 未登记槽位', () => {
  probe(
    'templates/agents/AGENTS.md',
    (abs) => {
      const t = readFileSync(abs, 'utf8');
      writeFileSync(abs, t.replace('## 门禁', '{{ghost-slot}}\n## 门禁'));
      return () => writeFileSync(abs, t);
    },
    { status: 1, match: /registry 使用了未在 templates\/agents\/SLOTS\.md 登记的槽位/ },
  );
});

test('判定力:结构类 —— 可选段未配对', () => {
  probe(
    'templates/agents/dev-workflow.md',
    (abs) => {
      const t = readFileSync(abs, 'utf8');
      writeFileSync(abs, t.replace('\n## ', '\n<!-- 可选段:测试 开 -->\n## '));
      return () => writeFileSync(abs, t);
    },
    { status: 1, match: /structural 可选段「测试」开启后未关闭/ },
  );
});

test('判定力:结构类 —— 文件尾缺换行', () => {
  probe(
    'docs/agents/dev-workflow.md',
    (abs) => {
      const t = readFileSync(abs, 'utf8');
      writeFileSync(abs, t.replace(/\n+$/, ''));
      return () => writeFileSync(abs, t);
    },
    { status: 1, match: /structural 文件不以换行结尾/ },
  );
});

test('判定力:结构类 —— 仓内相对死链', () => {
  probe(
    'docs/agents/dev-workflow.md',
    (abs) => {
      const t = readFileSync(abs, 'utf8');
      writeFileSync(abs, `${t}\n[死链](nowhere-here.md)\n`);
      return () => writeFileSync(abs, t);
    },
    { status: 1, match: /structural 相对链接目标不存在:nowhere-here\.md/ },
  );
});

test('判定力:结构类 —— JSON 不可解析', () => {
  probe(
    'templates/plugin/.claude-plugin/plugin.json',
    (abs) => {
      const t = readFileSync(abs, 'utf8');
      writeFileSync(abs, t.replace('{', '{\n  "broken": ,'));
      return () => writeFileSync(abs, t);
    },
    { status: 1, match: /structural JSON 解析失败/ },
  );
});

test('判定力:词汇类 —— 外部名词根(词根从词根表现取)', () => {
  probe(
    'templates/skill/SKILL.md',
    (abs) => {
      const t = readFileSync(abs, 'utf8');
      writeFileSync(abs, t.replace('\n#', `\n这里提到 ${FORBIDDEN_ROOT} 产品\n#`));
      return () => writeFileSync(abs, t);
    },
    { status: 1, match: new RegExp(`lexical 命中禁用词根「${FORBIDDEN_ROOT}」`) },
  );
});

test('判定力:配额类 —— 超出体量上限', () => {
  probe(
    'scripts/doc-budgets.json',
    (abs) => {
      const t = readFileSync(abs, 'utf8');
      writeFileSync(abs, t.replace('16384', '100'));
      return () => writeFileSync(abs, t);
    },
    { status: 1, match: /budget .* bytes 超出上限 100/ },
  );
});

test('判定力:归属类 —— 印章行与自身路径不一致', () => {
  probe(
    'templates/agents/AGENTS.md',
    (abs) => {
      const t = readFileSync(abs, 'utf8');
      writeFileSync(abs, t.replace('agent-scaffold/templates/agents/AGENTS.md@', 'agent-scaffold/templates/agents/WRONG.md@'));
      return () => writeFileSync(abs, t);
    },
    { status: 1, match: /ownership 印章行与自身路径不一致/ },
  );
});

test('判定力:归属类 —— 新模板未归入印章面', () => {
  probe(
    'templates/agents/newcomer.md',
    (abs) => {
      writeFileSync(abs, '# 新模板块\n');
      return () => rmSync(abs, { force: true });
    },
    { status: 1, match: /ownership 新模板未归入印章面或豁免面/ },
  );
});

test('判定力:归属类 —— 新文件不属于任何已声明集合', () => {
  probe(
    'stray-dir/note.md',
    (abs) => {
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, '# 未归类\n');
      return () => rmSync(path('stray-dir'), { recursive: true, force: true });
    },
    { status: 1, match: /ownership 不属于任何已声明集合/ },
  );
});

test('判定力:失败安全 —— 件数棘轮(删件不改基线)', async () => {
  // 基线的分母是 checks[] **条目**,不是文件数。两者此刻恰好相等纯属巧合:
  // 辅助件贡献 0 条,structural 一件贡献 4 条。故按条目算该删到哪个文件,
  // 不拿文件数去凑条目基线——否则增一件字母序靠前的辅助件,夹具就悄悄失效。
  const dir = 'scripts/checks';
  const files = readdirSync(path(dir)).filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs')).sort();
  const counts = [];
  for (const f of files) {
    const mod = await import(pathToFileURL(path(`${dir}/${f}`)).href);
    counts.push([f, (mod.checks ?? []).length]);
  }
  const total = counts.reduce((n, [, c]) => n + c, 0);
  assert.ok(total >= CHECK_FLOOR, `副本判定面 ${total} 条已低于基线 ${CHECK_FLOOR},夹具失去意义`);
  const victims = [];
  let remaining = total;
  for (const [f, entryCount] of counts) {
    if (remaining < CHECK_FLOOR) break;
    victims.push(f);
    remaining -= entryCount;
  }
  assert.ok(victims.length > 0, '件数棘轮夹具没有可删的件,失去意义');
  const saved = new Map(victims.map((f) => [f, readFileSync(path(`${dir}/${f}`))]));
  for (const f of victims) rmSync(path(`${dir}/${f}`));
  const r = gate();
  for (const [f, buf] of saved) writeFileSync(path(`${dir}/${f}`), buf);
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /校验器自身故障:判定件 \d+ 件低于基线 \d+ 件/);
});

test('判定力:失败安全 —— 判定件自测未全过', () => {
  probe(
    'scripts/checks/budget.test.mjs',
    (abs) => {
      const t = readFileSync(abs, 'utf8');
      writeFileSync(abs, `${t}\nimport { test as t2 } from 'node:test';\nt2('故意挂', () => { throw new Error('x'); });\n`);
      return () => writeFileSync(abs, t);
    },
    { status: 2, match: /校验器自身故障:判定件自测未全过/ },
  );
});
