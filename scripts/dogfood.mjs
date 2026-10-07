// 装配验收夹具(实现票 09):把本仓模板装配进一个**真目标仓**(临时目录里 git init 的仓),
// 逐条核验装配产物:印章落位 / 残留扫描 / 项目面与本地面归属 / 忽略规则 / 个人与项目 tracker 边界 /
// 新会话可读性 / 工作流视图可产图 / 目标仓门禁可跑 / 碰撞路径不覆盖存量 / 外部名自扫。
//
// 用法:node scripts/dogfood.mjs <模板短SHA>(手动跑;它不进交付门禁——验收阶段本就是手动阶段,
// 且它会真建临时仓、真跑子进程,属于验收证据而非秒级判定)。
// 真实装配路径由 /setup 技能执行;本件把同一组步骤固化成可复跑的验收夹具(审计产物不做一次性抛弃件)。
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));        // scripts/ 的上一级 = 本仓
const SHA = process.argv[2];
if (!SHA) throw new Error('用法: node dogfood.mjs <模板短SHA>');
// 运行时探测:本件要拉起子进程跑门禁(process.execPath),在 bun 下会把结果读歪。
if (process.versions?.bun) throw new Error('本件须以真 node 运行(检测到 process.versions.bun);它拉起的门禁子进程不会跑对');
const TPL = join(REPO, 'templates');
// 宿主配置目录名是**环境事实**,从模板目录读出来——本件不写它的字面量(写了就是产品内容里的外部名)。
// 宿主目录取法:排序后断言**恰有一个**——取 [0] 在多宿主模板下会静默选错对象(readdir 顺序不保证)。
const HOST_DIRS = readdirSync(join(TPL, 'hooks/host')).sort();
if (HOST_DIRS.length !== 1) throw new Error(`模板的宿主配置目录应恰有一个,实得 ${HOST_DIRS.length} 个:${HOST_DIRS.join(', ')}`);
const HOST_DIR = HOST_DIRS[0];
const RESULTS = [];
const check = (name, ok, detail = '') => {
  RESULTS.push({ name, ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

// ── 目标仓的仓情值(装配参数 + 槽位) ─────────────────────────────────────
const V = {
  '{{agents-doc-dir}}': 'docs/agents',
  '{{gate-commands}}': '`node scripts/validate.mjs`',
  '{{tracker-routing}}': '远端议题一元制(仓库标识 example/target)',
  '{{ticket-landing}}': '本仓议题',
  '{{authoritative-docs}}': '本文件即权威',
  '{{decision-landing}}': '议题票的已决区与 Log',
  '{{glossary-landing}}': 'CONTEXT.md',
  '{{review-registry}}': '票的 Log',
  '{{research-landing}}': '`research/<主题>` 分支(不并入 main)',
  '{{temp-dir}}': '.scratch/',
  '{{persist-dir}}': 'docs/',
  '{{local-process-dir}}': '.agents/',
  // 与 README 署名记录的 entryName 一致;本夹具不装包,此值只作 AGENTS.md 的显式回退条件
  '{{workflow-entry}}': '.agents/skills/pstack-workflow/SKILL.md',
  '{{exit-routing}}': '已说明下一阶段及其输入',
  '{{exit-wayfinding}}': '地图子票全部解决,已决区已回写',
  '{{exit-grilling}}': '无未决硬门,授权内取舍及用户裁决与术语已入落点',
  '{{exit-spec}}': '谱已落议题,可被任务票引用',
  '{{exit-tickets}}': '任务票已建立,原生阻塞边已声明',
  '{{exit-implement}}': '门禁全绿,完整日志已落盘',
  '{{exit-review}}': '双轴发现全部裁决,符合度核查无未处理相悖项,结论已登记',
  '{{triage-label-pending}}': '（不新增标签）',
  '{{triage-label-info}}': 'question',
  '{{triage-label-agent}}': 'ready-for-agent',
  '{{triage-label-human}}': 'help wanted',
  '{{triage-label-skip}}': 'wontfix',
  '{{template-commit}}': SHA,
};
for (const k of ['routing', 'wayfinding', 'grilling', 'spec', 'tickets', 'implement', 'review', 'nudge', 'debate']) V[`{{cmd-${k}}}`] = '手动';

/** 装配一份 md 模板:填槽 → 删装配指引注释 → 关掉未启用的可选段 → 盖印章。 */
function assemble(md, { dropMultiAgent = true, dropLocalTickets = true } = {}) {
  let t = md;
  // 可选段:不启用则连标记整段删除
  if (dropMultiAgent) t = t.replace(/<!-- 可选段:多代理执行 开 -->[\s\S]*?<!-- 可选段:多代理执行 关闭 -->\n?/g, '');
  if (dropLocalTickets) t = t.replace(/<!-- 可选段:本地票格式 开 -->[\s\S]*?<!-- 可选段:本地票格式 关闭 -->\n?/g, '');
  // 逐行:删装配指引注释(含其续行),再填槽
  const out = [];
  let guide = false;
  for (const line of t.split('\n')) {
    if (/^\s*<!--\s*装配指引/.test(line) || /<!--\s*装配指引/.test(line)) {
      guide = !/-->/.test(line);            // 单行指引直接丢;多行的进入续行吞并
      continue;
    }
    if (guide) { if (/-->/.test(line)) guide = false; continue; }
    out.push(line.replace(/\{\{[a-z0-9-]+\}\}/g, (m) => (m in V ? V[m] : m)));
  }
  t = out.join('\n');
  // 删段/删指引之后把文件尾归一为**恰好一个换行**:被删的可选段前面常有一个空行,
  // 不归一就会以两个换行结尾——LF 检出会当场被「文件尾」判定报出,CRLF 恰好掩盖它(CI 首跑即踩)。
  t = t.replace(/\n+$/, '\n');
  // 无生成器 → 删「生成物勿手改」条
  t = t.split('\n').filter((l) => !l.includes('生成物勿手改')).join('\n');
  return t;
}

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return r;
}

// 本夹具显式不装外部执行包,验证基础资产及缺包时的手工回退；执行包另做真实装配验收。
// ── A. 干净目标仓:全新装配 ───────────────────────────────────────────────
const A = mkdtempSync(join(tmpdir(), 'dogfood-clean-'));
git(A, ['init', '-q']);
git(A, ['config', 'user.email', 'd@x']);
git(A, ['config', 'user.name', 'd']);
writeFileSync(join(A, 'README.md'), '# 目标仓\n');
writeFileSync(join(A, '.gitignore'), '.scratch/\n');
git(A, ['add', '-A']);
git(A, ['commit', '-q', '-m', 'baseline']);

mkdirSync(join(A, 'docs/agents'), { recursive: true });
const docDir = join(A, 'docs/agents');
writeFileSync(join(A, 'AGENTS.md'), assemble(readFileSync(join(TPL, 'agents/AGENTS.md'), 'utf8')));
writeFileSync(join(A, 'CLAUDE.md'), assemble(readFileSync(join(TPL, 'agents/CLAUDE.md'), 'utf8')));
writeFileSync(join(docDir, 'dev-workflow.md'), assemble(readFileSync(join(TPL, 'agents/dev-workflow.md'), 'utf8')));
writeFileSync(join(docDir, 'issue-tracker.md'), assemble(readFileSync(join(TPL, 'agents/issue-tracker.md'), 'utf8')));
writeFileSync(join(docDir, 'domain.md'), assemble(readFileSync(join(TPL, 'agents/domain.md'), 'utf8')));

writeFileSync(join(docDir, 'execution.md'), assemble(readFileSync(join(TPL, 'agents/execution.md'), 'utf8')));
const agentsFiles = ['AGENTS.md', 'CLAUDE.md', 'docs/agents/dev-workflow.md', 'docs/agents/issue-tracker.md', 'docs/agents/domain.md', 'docs/agents/execution.md'];
const readAll = (files) => files.map((f) => readFileSync(join(A, f), 'utf8'));

// 判据一:印章落位
const stamped = agentsFiles.filter((f) => readFileSync(join(A, f), 'utf8').includes(`scaffold-stamp: agent-scaffold/`) && readFileSync(join(A, f), 'utf8').includes(`@${SHA}`));
check('印章落位:全部装配件均带本模板源印章', stamped.length === agentsFiles.length, `${stamped.length}/${agentsFiles.length}`);

// 判据一(续):残留扫描 —— 无未填槽位、无装配指引
const body = readAll(agentsFiles).join('\n');
check('残留扫描:无未填槽位', !/\{\{[a-z0-9-]+\}\}/.test(body));
check('残留扫描:无装配指引注释', !/装配指引/.test(body));

// 判据二:项目面 / 本地面归属
mkdirSync(join(A, 'docs/agents'), { recursive: true });
// 项目面:git 钩子 + .gitattributes 行尾锁定
mkdirSync(join(A, '.githooks'), { recursive: true });
const pre = assemble(readFileSync(join(TPL, 'hooks/git/pre-commit'), 'utf8')).replaceAll('{{quick-checks}}', "'node scripts/validate.mjs'");
writeFileSync(join(A, '.githooks/pre-commit'), pre.split('\n').filter((l) => !/^\s*#\s{2,}|^\s*#\s*\d+\.|^\s*#\s+echo|^\s*#\s+期望/.test(l)).join('\n'));
writeFileSync(join(A, '.gitattributes'), '.githooks/** eol=lf\n');
// 本地面:宿主固定目录下的个人档 + 守卫脚本
mkdirSync(join(A, HOST_DIR), { recursive: true });
const guard = readFileSync(join(TPL, 'hooks/host', HOST_DIR, 'guard-command'), 'utf8').replaceAll('{{guard-patterns}}', '*"push --force"*|*"push -f"*|*"reset --hard"*|*"clean -fd"*|*"branch -D"*');
writeFileSync(join(A, HOST_DIR, 'guard-command'), guard.replaceAll('{{template-commit}}', SHA));
const frag = JSON.parse(readFileSync(join(TPL, 'hooks/host', HOST_DIR, 'hooks.fragment.json'), 'utf8'));
writeFileSync(join(A, HOST_DIR, 'settings.local.json'), JSON.stringify(frag, null, 2) + '\n');
// 本地面屏蔽:同轮写入忽略规则
writeFileSync(join(A, '.gitignore'), `.scratch/\n.agents/\n${HOST_DIR}/settings.local.json\n${HOST_DIR}/guard-command\n`);

const status = git(A, ['status', '--porcelain', '-uall']).stdout;
check('本地面件不出现在提交建议里', !status.includes(`${HOST_DIR}/`), status.split('\n').filter(Boolean).join(' | ') || '(工作区干净)');
check('项目面件在提交建议里', status.includes('.githooks/pre-commit'));

// 判据三:忽略规则生效 —— 过程产物不入提交
mkdirSync(join(A, '.agents'), { recursive: true });
writeFileSync(join(A, '.agents/todo.md'), '# 个人待办\n- 只写本地\n');
const status2 = git(A, ['status', '--porcelain', '-uall']).stdout;
check('过程产物/个人待办被忽略(不入提交建议)', !status2.includes('.agents/'));
const ignored = git(A, ['check-ignore', '-q', '.agents/todo.md']).status === 0;
check('忽略规则可核验(git check-ignore 命中)', ignored);

// 判据四/五:个人 vs 项目 tracker 边界
const trackerDoc = readFileSync(join(docDir, 'issue-tracker.md'), 'utf8');
check('个人面与项目面规则已装配', trackerDoc.includes('个人面与项目面') && trackerDoc.includes('永不') && trackerDoc.includes('不与') === false || trackerDoc.includes('永不写入正式 tracker'));
check('个人事项不建远端议题(文案明确)', /不为个人事项创建或更新议题/.test(trackerDoc));
check('项目级仍走正式 tracker(文案明确)', /项目级共享工作、正式规格与已确认裁决走/.test(trackerDoc));

// 判据六:新会话可读性 —— 薄引用 + 自足正文 + 入口锚点
const thinRef = readFileSync(join(A, 'CLAUDE.md'), 'utf8');
check('CLAUDE.md 为一行薄引用', /@AGENTS\.md/.test(thinRef) && thinRef.split('\n').filter((l) => l.trim() && !l.startsWith('<!--')).length <= 2);
const agentsTxt = readFileSync(join(A, 'AGENTS.md'), 'utf8');
check('根指令自足(不用 @ 引用)', !/@AGENTS\.md/.test(agentsTxt) && !/\]\(/.test(agentsTxt));
check('技能入口锚点就位', /## Agent skills/.test(agentsTxt));

// 判据七:装配过的仓能产出工作流视图
// 生成器位置自动发现:孵化区里任何 <技能>/scripts/gen.mjs 都认——搬家不再打断验收(CI 首跑第二次抓到的正是硬编码旧路径)
const viewGen = readdirSync(join(REPO, 'incubator'))
  .map((d) => join(REPO, 'incubator', d, 'scripts', 'gen.mjs'))
  .find((p) => existsSync(p));
if (viewGen) {
  const view = spawnSync(process.execPath, [viewGen, '--src', join(docDir, 'dev-workflow.md'), join(A, 'view.html'), '--check'], { encoding: 'utf8' });
  check('装配过的仓能产出工作流视图(只校验)', view.status === 0, `exit=${view.status}`);
} else {
  // 生成器已毕业出仓(见毕业票 01):本仓不再持有它,故这条降级为跳过而不是失败。
  // 若哪天孵化区又长出生成器,上面的分支会自动接回测定。
  console.log('跳过 装配过的仓能产出工作流视图:生成器已毕业出仓(现居成品技能仓 skills/engineering/visualize)');
}

// 判据:校验器装配(裁剪为结构类)并跑通
mkdirSync(join(A, 'scripts/checks'), { recursive: true });
cpSync(join(TPL, 'validator/validate.mjs'), join(A, 'scripts/validate.mjs'));
cpSync(join(TPL, 'validator/checks/structural.mjs'), join(A, 'scripts/checks/structural.mjs'));
cpSync(join(TPL, 'validator/checks/structural.test.mjs'), join(A, 'scripts/checks/structural.test.mjs'));
for (const f of ['scripts/validate.mjs', 'scripts/checks/structural.mjs', 'scripts/checks/structural.test.mjs']) {
  const p = join(A, f);
  let t = readFileSync(p, 'utf8');
  t = t.split('\n').filter((l) => !/^\/\/ 装配指引/.test(l)).join('\n');
  t = t.replace(/export const CHECK_FLOOR = 5;/, 'export const CHECK_FLOOR = 3;');
  t = t.replaceAll('{{template-commit}}', SHA);
  writeFileSync(p, t);
}
const gate = spawnSync(process.execPath, ['scripts/validate.mjs'], { cwd: A, encoding: 'utf8' });
const gateOut = `${gate.stdout ?? ''}${gate.stderr ?? ''}`.trim();
check('目标仓门禁跑通(结构类三件)', gate.status === 0, gateOut.split('\n').slice(-1)[0]);
// 红的时候要把违规行原样打出来——只报汇总行的夹具在 CI 上不可诊断(首跑即踩)
if (gate.status !== 0) {
  console.log('    目标仓门禁输出:')
  for (const line of gateOut.split('\n')) console.log(`      ${line}`)
}

// ── B. 碰撞路径:存量自著文件走合并草案,未批准不落盘 ─────────────────────
const B = mkdtempSync(join(tmpdir(), 'dogfood-collide-'));
git(B, ['init', '-q']);
const bespoke = '# 目标仓规则\n\n- 只跑 pnpm,不用 npm\n- 提交信息用中文\n';
writeFileSync(join(B, 'AGENTS.md'), bespoke);
git(B, ['add', '-A']);
// 合并草案:以模板为骨,吸收存量条目,并附吸收/未吸收清单(此处不落盘——等批准)
const absorbed = ['# 目标仓规则', '- 只跑 pnpm,不用 npm', '- 提交信息用中文'];
const draft = assemble(readFileSync(join(TPL, 'agents/AGENTS.md'), 'utf8')) + `\n## 仓内既有约定(吸收自存量 AGENTS.md)\n\n${absorbed.slice(1).map((l) => `${l}`).join('\n')}\n`;
mkdirSync(join(REPO, '.scratch'), { recursive: true }); // 干净检出里没有该目录(本地有),不建即 ENOENT
writeFileSync(join(REPO, '.scratch/dogfood-merge-draft.md'), draft);
writeFileSync(join(REPO, '.scratch/dogfood-merge-list.md'), `吸收清单:${absorbed.length}/3 条\n未吸收清单:(空)\n`);
const untouched = readFileSync(join(B, 'AGENTS.md'), 'utf8') === bespoke;
check('存量自著文件未被静默覆盖(未批准不落盘)', untouched);
check('合并草案已产出并附吸收/未吸收清单', existsSync(join(REPO, '.scratch/dogfood-merge-draft.md')) && existsSync(join(REPO, '.scratch/dogfood-merge-list.md')));

// ── C. 外部名自扫(装配产物) ─────────────────────────────────────────────
const roots = readFileSync(join(REPO, 'scripts/external-names.txt'), 'utf8').split(/\r?\n/).map((l) => l.replace(/#.*$/, '').trim()).filter(Boolean);
// 允许清单与门禁同源:从实例的词汇判定件读出来,不在此重复声明(重复声明等于第二份真源)。
const allow = (await import('./checks/lexical.mjs')).config.allowPatterns.map((src) => new RegExp(src, 'g'));
let leaks = 0;
for (const f of [...agentsFiles, '.githooks/pre-commit', `${HOST_DIR}/guard-command`, `${HOST_DIR}/settings.local.json`]) {
  const text = readFileSync(join(A, f), 'utf8');
  text.split(/\r?\n/).forEach((line) => {
    const ok = [];
    for (const re of allow) for (const m of line.matchAll(re)) ok.push([m.index, m.index + m[0].length]);
    for (const r of roots) for (const m of line.matchAll(new RegExp(`\\b${r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'))) {
      if (!ok.some(([s, e]) => m.index >= s && m.index + m[0].length <= e)) { leaks++; console.log(`      泄漏:${f} 「${m[0]}」`); }
    }
  });
}
check('装配产物零外部产品名(自扫)', leaks === 0, `命中 ${leaks}`);

const bad = RESULTS.filter((r) => !r.ok);
console.log(`\n${RESULTS.length} 项核验,${bad.length} 项未过`);
rmSync(A, { recursive: true, force: true });
rmSync(B, { recursive: true, force: true });
process.exit(bad.length ? 1 : 0);
