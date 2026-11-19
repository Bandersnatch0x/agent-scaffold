// 本仓自加:机械模板重放夹具,不代表真实装配会话或宿主能力验收。
// 用法:node scripts/dogfood.mjs <模板短SHA>。只在临时目标仓装配与运行门禁。
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { assemble } from './checks/assembler.mjs';

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));        // scripts/ 的上一级 = 本仓
const SHA = process.argv[2];
if (!SHA) throw new Error('用法: node dogfood.mjs <模板短SHA>');
// 运行时探测:本件要拉起子进程跑门禁(process.execPath),在 bun 下会把结果读歪。
if (process.versions?.bun) throw new Error('本件须以真 node 运行(检测到 process.versions.bun);它拉起的门禁子进程不会跑对');
const TPL = join(REPO, 'templates');
const TEMP = realpathSync(tmpdir());
const STRUCTURAL_FLOOR = 3;
const agentsFiles = ['AGENTS.md', 'CLAUDE.md', 'docs/agents/dev-workflow.md', 'docs/agents/issue-tracker.md', 'docs/agents/domain.md', 'docs/agents/execution.md'];
// 阶段技能:随 agents 装配整目录复制进本地面技能目录,无槽位,只填印章。
// 名册与能力矩阵同源——矩阵的 stage 条目 asset 是装配落点 `<本地进程目录>/skills/<名>/SKILL.md`,
// 取倒数第二段即技能名。夹具不再持有第二份七人名单。
const STAGE_SKILLS = JSON.parse(readFileSync(join(REPO, 'skills/workflow/CAPABILITIES.json'), 'utf8'))
  .capabilities.filter((entry) => entry.implementation === 'stage')
  .map((entry) => entry.asset.split('/').at(-2));
const RUNTIME_FILES = [
  ['automation-policy.mjs', 'scripts/automation-policy.mjs'],
  ['platform-observer.mjs', 'scripts/platform-observer.mjs'],
  ['merge-executor.mjs', 'scripts/merge-executor.mjs'],
  ['task-record.mjs', 'scripts/task-record.mjs'],
  ['checks/automation-policy.test.mjs', 'scripts/checks/automation-policy.test.mjs'],
  ['checks/platform-observer.test.mjs', 'scripts/checks/platform-observer.test.mjs'],
  ['checks/merge-executor.test.mjs', 'scripts/checks/merge-executor.test.mjs'],
  ['checks/task-record.test.mjs', 'scripts/checks/task-record.test.mjs'],
];
const NATIVE_WORKFLOW_FILES = [];
const NATIVE_WORKFLOW_ROOT = join(REPO, 'skills/workflow');
const walkNativeWorkflow = (rel = '') => {
  for (const name of readdirSync(join(NATIVE_WORKFLOW_ROOT, rel))) {
    const child = join(rel, name);
    const abs = join(NATIVE_WORKFLOW_ROOT, child);
    if (lstatSync(abs).isDirectory()) walkNativeWorkflow(child);
    else NATIVE_WORKFLOW_FILES.push(child.replaceAll('\\', '/'));
  }
};
walkNativeWorkflow();
const VERIFY_FILES = [];
const VERIFY_ROOT = join(REPO, 'templates/skill/verify');
const walkVerify = (rel = '') => {
  for (const name of readdirSync(join(VERIFY_ROOT, rel))) {
    const child = join(rel, name);
    const abs = join(VERIFY_ROOT, child);
    if (lstatSync(abs).isDirectory()) walkVerify(child);
    else if (child.replaceAll('\\', '/') !== 'SLOTS.md') VERIFY_FILES.push(child.replaceAll('\\', '/'));
  }
};
walkVerify();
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
  // Native pack 的固定入口;此值只作 AGENTS.md 的显式回退条件
  '{{workflow-entry}}': '.agents/skills/agent-workflow/SKILL.md',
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
  // 非 agents 装配面的槽位:钩子与校验器模板各占几格。缺一个装配器就抛错,不会静默留 {{…}}。
  '{{quick-checks}}': "'node scripts/validate.mjs'",
  '{{autofix-commands}}': '# 快修式:本仓无自动修复作业',
  '{{guard-patterns}}': '*"push --force"*|*"push -f"*|*"reset --hard"*|*"clean -fd"*|*"branch -D"*',
  '{{check-count-floor}}': String(STRUCTURAL_FLOOR),
  '{{skip-dirs}}': "['.git', '.scratch', '.agents', 'node_modules']",
  '{{template-commit}}': SHA,
};
for (const k of ['routing', 'nudge', 'debate']) V[`{{cmd-${k}}}`] = '手动';
// 六段阶段行的绑定值取自随装配落地的同名阶段技能(与 dev-workflow.md 的默认值一致)
const STAGE_BINDING = { wayfinding: 'chart', grilling: 'drill', spec: 'charter', tickets: 'slice', implement: 'build', review: 'gate' };
for (const [k, name] of Object.entries(STAGE_BINDING)) V[`{{cmd-${k}}}`] = `\`${name}\``;

// 装配参数:可选段取舍与按条件删除的规则条。段名与规则条写模板里的**字面量**,
// 不折成布尔开关——旧实现的 dropMultiAgent / dropLocalTickets 就是把模板内容抄进代码,
// 模板改了代码不知道。
const ASSEMBLY = {
  slots: V,
  optionalSections: { 多代理执行: 'off', 本地票格式: 'off' },
  dropRules: ['生成物勿手改'],
};

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.error) throw r.error;
  return r;
}

function writeChanged(root, rel, text) {
  const file = join(root, rel);
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return 0;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return 1;
}

function assembleValidator(root) {
  let writes = 0;
  for (const rel of ['scripts/validate.mjs', 'scripts/checks/structural.mjs', 'scripts/checks/structural.test.mjs']) {
    const text = assemble(readFileSync(join(TPL, rel.replace(/^scripts\//, 'validator/')), 'utf8'), ASSEMBLY)
      .replace(/export const CHECK_FLOOR = 5;/, `export const CHECK_FLOOR = ${STRUCTURAL_FLOOR};`);
    writes += writeChanged(root, rel, text);
  }
  return writes;
}

function assembleRuntime(root, { enableExecutor = false, enableTaskRecord = false } = {}) {
  let writes = 0;
  for (const [source, target] of RUNTIME_FILES) {
    if (!enableExecutor && /merge-executor/.test(source)) continue;
    if (!enableTaskRecord && /task-record/.test(source)) continue;
    const text = assemble(readFileSync(join(TPL, 'runtime', source), 'utf8'), ASSEMBLY);
    writes += writeChanged(root, target, text);
  }
  return writes;
}

function assembleTarget(root) {
  let writes = 0;
  for (const rel of agentsFiles) {
    writes += writeChanged(root, rel, assemble(readFileSync(join(TPL, 'agents', rel.split('/').at(-1)), 'utf8'), ASSEMBLY));
  }
  writes += writeChanged(root, '.githooks/pre-commit', assemble(readFileSync(join(TPL, 'hooks/git/pre-commit'), 'utf8'), ASSEMBLY));
  writes += writeChanged(root, '.gitattributes', '.githooks/** eol=lf\n');
  writes += writeChanged(root, `${HOST_DIR}/guard-command`, assemble(readFileSync(join(TPL, 'hooks/host', HOST_DIR, 'guard-command'), 'utf8'), ASSEMBLY));
  const fragment = JSON.parse(readFileSync(join(TPL, 'hooks/host', HOST_DIR, 'hooks.fragment.json'), 'utf8'));
  writes += writeChanged(root, `${HOST_DIR}/settings.local.json`, JSON.stringify(fragment, null, 2) + '\n');
  writes += writeChanged(root, '.gitignore', `.scratch/\n.agents/*\n!.agents/skills/\n${HOST_DIR}/settings.local.json\n${HOST_DIR}/guard-command\n`);
  // 阶段技能:整目录复制进本地面技能目录;唯一装配动作是把 SKILL.md 印章行的槽位填成本次模板执行值
  for (const name of STAGE_SKILLS) {
    const text = assemble(readFileSync(join(TPL, 'stage-skills', name, 'SKILL.md'), 'utf8'), ASSEMBLY);
    writes += writeChanged(root, `.agents/skills/${name}/SKILL.md`, text);
  }
  for (const rel of NATIVE_WORKFLOW_FILES) {
    const text = assemble(readFileSync(join(NATIVE_WORKFLOW_ROOT, rel), 'utf8'), ASSEMBLY);
    writes += writeChanged(root, `.agents/skills/agent-workflow/${rel}`, text);
  }
  return writes + assembleValidator(root);
}

function assembleVerify(root) {
  let writes = 0;
  for (const rel of VERIFY_FILES) {
    const text = assemble(readFileSync(join(VERIFY_ROOT, rel), 'utf8'), ASSEMBLY);
    writes += writeChanged(root, `.agents/skills/verify/${rel}`, text);
  }
  return writes;
}

function snapshot(root) {
  const rows = [];
  const walk = (rel) => {
    for (const name of readdirSync(join(root, rel)).sort()) {
      const child = join(rel, name);
      if (child === '.git') continue;
      const file = join(root, child);
      const stat = lstatSync(file, { bigint: true });
      if (stat.isSymbolicLink()) throw new Error(`夹具出现非预期链接: ${file}`);
      rows.push([child, String(stat.mode), String(stat.mtimeNs), String(stat.ctimeNs), stat.isDirectory() ? 'directory' : createHash('sha256').update(readFileSync(file)).digest('hex')]);
      if (stat.isDirectory()) walk(child);
    }
  };
  walk('');
  return JSON.stringify(rows);
}

// 本夹具验证基础资产与 native workflow pack 的手工回退;宿主能力另做真实环境验收。
// ── A. 干净目标仓:全新装配 ───────────────────────────────────────────────
const A = mkdtempSync(join(TEMP, 'dogfood-clean-'));
git(A, ['init', '-q']);
git(A, ['config', 'user.email', 'd@x']);
git(A, ['config', 'user.name', 'd']);
writeFileSync(join(A, 'README.md'), '# 目标仓\n');
writeFileSync(join(A, '.gitignore'), '.scratch/\n');
git(A, ['add', '-A']);
git(A, ['commit', '-q', '-m', 'baseline']);

assembleTarget(A);
const verifyWrites = assembleVerify(A);
const runtimeWrites = assembleRuntime(A);
const docDir = join(A, 'docs/agents');
const readAll = (files) => files.map((f) => readFileSync(join(A, f), 'utf8'));

// 判据一:印章落位
const stamped = agentsFiles.filter((f) => readFileSync(join(A, f), 'utf8').includes(`scaffold-stamp: agent-scaffold/`) && readFileSync(join(A, f), 'utf8').includes(`@${SHA}`));
check('印章落位:全部装配件均带本模板源印章', stamped.length === agentsFiles.length, `${stamped.length}/${agentsFiles.length}`);

// 判据一(续):残留扫描 —— 无未填槽位、无装配指引
const body = readAll(agentsFiles).join('\n');
check('残留扫描:无未填槽位', !/\{\{[a-z0-9-]+\}\}/.test(body));
check('残留扫描:无装配指引注释', !/装配指引/.test(body));

// 判据一(续):阶段技能整目录落位、印章已填、无残留槽位
const stageTexts = STAGE_SKILLS.map((name) => {
  const rel = `.agents/skills/${name}/SKILL.md`;
  return existsSync(join(A, rel)) ? readFileSync(join(A, rel), 'utf8') : '';
});
const stageStamped = stageTexts.filter((t) => t.includes('scaffold-stamp: agent-scaffold/templates/stage-skills/') && t.includes(`@${SHA}`)).length;
check('阶段技能落位:七份逐一复制且印章已填', stageStamped === STAGE_SKILLS.length, `${stageStamped}/${STAGE_SKILLS.length}`);
check('阶段技能无残留槽位', !/\{\{[a-z0-9-]+\}\}/.test(stageTexts.join('\n')));
const nativeSource = NATIVE_WORKFLOW_FILES.map((rel) => [rel, readFileSync(join(NATIVE_WORKFLOW_ROOT, rel), 'utf8').replaceAll('{{template-commit}}', SHA)]);
const nativeParity = nativeSource.every(([rel, text]) => existsSync(join(A, `.agents/skills/agent-workflow/${rel}`))
  && readFileSync(join(A, `.agents/skills/agent-workflow/${rel}`), 'utf8') === text);
check('native workflow pack 完整复制且内容一致', nativeParity
  && NATIVE_WORKFLOW_FILES.includes('SKILL.md')
  && NATIVE_WORKFLOW_FILES.includes('CAPABILITIES.json'), `${NATIVE_WORKFLOW_FILES.length} files`);
check('运行辅助资产默认只装只读件', runtimeWrites === 4
  && existsSync(join(A, 'scripts/automation-policy.mjs'))
  && existsSync(join(A, 'scripts/platform-observer.mjs'))
  && !existsSync(join(A, 'scripts/merge-executor.mjs'))
  && !existsSync(join(A, 'scripts/task-record.mjs'))
  && !existsSync(join(A, 'scripts/checks/task-record.test.mjs')));
const verifyRun = spawnSync(process.execPath, ['.agents/skills/verify/scripts/run.mjs', 'doctor', '--cdp', 'http://127.0.0.1:1'], { cwd: A, encoding: 'utf8', timeout: 5000 });
check('浏览器验证资产装配且无浏览器时失败关闭', verifyWrites === VERIFY_FILES.length
  && existsSync(join(A, '.agents/skills/verify/SKILL.md'))
  && verifyRun.status === 4
  && readdirSync(join(A, '.scratch', 'verify')).length === 1, `files=${VERIFY_FILES.length}; exit=${verifyRun.status}`);

// 判据二:项目面 / 本地面归属
const status = git(A, ['status', '--porcelain', '-uall']).stdout;
check('本地面件不出现在提交建议里', !status.includes(`${HOST_DIR}/`), status.split('\n').filter(Boolean).join(' | ') || '(工作区干净)');
check('项目面件在提交建议里', status.includes('.githooks/pre-commit'));

// 判据三:忽略规则生效 —— 过程产物不入提交
mkdirSync(join(A, '.agents'), { recursive: true });
writeFileSync(join(A, '.agents/todo.md'), '# 个人待办\n- 只写本地\n');
const status2 = git(A, ['status', '--porcelain', '-uall']).stdout;
check('过程产物/个人待办被忽略(不入提交建议)', !status2.includes('.agents/todo.md'));
const ignored = git(A, ['check-ignore', '-q', '.agents/todo.md']).status === 0;
check('忽略规则可核验(git check-ignore 命中)', ignored);
const packIgnored = git(A, ['check-ignore', '-q', '.agents/skills/agent-workflow/SKILL.md']).status === 0;
check('装配技能不被忽略(随仓分发)', !packIgnored);

// 判据四/五:个人 vs 项目 tracker 边界
const trackerDoc = readFileSync(join(docDir, 'issue-tracker.md'), 'utf8');
// 措辞里「永不」与「写入正式 tracker」之间夹着 Markdown 强调符,故不能按连续串匹配。
check('个人面与项目面规则已装配', trackerDoc.includes('个人面与项目面') && /永不[\s\S]{0,4}写入正式 tracker/.test(trackerDoc));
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

// 判据:复用默认结构类装配结果并实际运行目标门禁。
const gate = spawnSync(process.execPath, ['scripts/validate.mjs'], { cwd: A, encoding: 'utf8' });
const gateOut = `${gate.stdout ?? ''}${gate.stderr ?? ''}`.trim();
check('目标仓门禁跑通(结构类三件)', gate.status === 0, gateOut.split('\n').slice(-1)[0]);
const runtimeTests = spawnSync(process.execPath, ['--test', 'scripts/checks/automation-policy.test.mjs', 'scripts/checks/platform-observer.test.mjs'], {
  cwd: A,
  encoding: 'utf8',
  env: { ...process.env },
});
check('目标仓只读运行辅助资产自测通过', runtimeTests.status === 0, `${runtimeTests.stdout ?? ''}${runtimeTests.stderr ?? ''}`.trim().split('\n').slice(-1)[0]);
// 红的时候要把违规行原样打出来——只报汇总行的夹具在 CI 上不可诊断(首跑即踩)
if (gate.status !== 0) {
  console.log('    目标仓门禁输出:')
  for (const line of gateOut.split('\n')) console.log(`      ${line}`)
}

// ── B. 碰撞路径:存量自著文件走合并草案,未批准不落盘 ─────────────────────
const B = mkdtempSync(join(TEMP, 'dogfood-collide-'));
git(B, ['init', '-q']);
const bespoke = '# 目标仓规则\n\n- 只跑 pnpm,不用 npm\n- 提交信息用中文\n';
writeFileSync(join(B, 'AGENTS.md'), bespoke);
git(B, ['add', '-A']);
// 合并草案:以模板为骨,吸收存量条目,并附吸收/未吸收清单(此处不落盘——等批准)
const absorbed = ['# 目标仓规则', '- 只跑 pnpm,不用 npm', '- 提交信息用中文'];
const draft = assemble(readFileSync(join(TPL, 'agents/AGENTS.md'), 'utf8'), ASSEMBLY) + `\n## 仓内既有约定(吸收自存量 AGENTS.md)\n\n${absorbed.slice(1).map((l) => `${l}`).join('\n')}\n`;
mkdirSync(join(REPO, '.scratch'), { recursive: true }); // 干净检出里没有该目录(本地有),不建即 ENOENT
writeFileSync(join(REPO, '.scratch/dogfood-merge-draft.md'), draft);
writeFileSync(join(REPO, '.scratch/dogfood-merge-list.md'), `吸收清单:${absorbed.length}/3 条\n未吸收清单:(空)\n`);
const untouched = readFileSync(join(B, 'AGENTS.md'), 'utf8') === bespoke;
check('存量自著文件未被静默覆盖(未批准不落盘)', untouched);
check('合并草案已产出并附吸收/未吸收清单', existsSync(join(REPO, '.scratch/dogfood-merge-draft.md')) && existsSync(join(REPO, '.scratch/dogfood-merge-list.md')));
const executorWrites = assembleRuntime(B, { enableExecutor: true });
check('运行辅助资产显式开启执行器才落地', executorWrites === 6
  && existsSync(join(B, 'scripts/merge-executor.mjs'))
  && existsSync(join(B, 'scripts/checks/merge-executor.test.mjs'))
  && !existsSync(join(B, 'scripts/task-record.mjs'))
  && !existsSync(join(B, 'scripts/checks/task-record.test.mjs')));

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

// ── D. 对A的同一装配流程复跑,包含忽略文件而不计Git内部索引刷新。 ───────────
if (git(A, ['add', '-A']).status !== 0 || git(A, ['commit', '-q', '-m', 'assembled fixture']).status !== 0) throw new Error('D:临时仓首次装配基线保存失败');
const beforeReplay = snapshot(A);
const proposalsBefore = git(A, ['status', '--porcelain', '-uall']);
const rerun = assembleTarget(A) + assembleRuntime(A) + assembleVerify(A);
check('D:同版本复跑零文件变更和零写入', rerun === 0 && snapshot(A) === beforeReplay, `写入文件=${rerun}`);
const proposalsAfter = git(A, ['status', '--porcelain', '-uall']);
check('D:同版本复跑零新提交建议', proposalsBefore.status === 0 && proposalsAfter.status === 0 && proposalsBefore.stdout.trim() === '' && proposalsAfter.stdout.trim() === '');

// ── E. 独立干净仓复用同一校验器装配,按登记表填实际装配的三项基线。 ────────
const E = mkdtempSync(join(TEMP, 'dogfood-validator-'));
if (git(E, ['init', '-q']).status !== 0) throw new Error('E:临时目标仓初始化失败');
writeFileSync(join(E, 'README.md'), '# 校验器目标仓\n');
writeFileSync(join(E, 'CONTEXT.md'), '# 术语\n\n暂无专有术语。\n');
if (git(E, ['add', '-A']).status !== 0 || git(E, ['-c', 'user.name=d', '-c', 'user.email=d@x', 'commit', '-q', '-m', 'baseline']).status !== 0) throw new Error('E:临时仓基线保存失败');
const cleanValidator = git(E, ['status', '--porcelain', '-uall']);
assembleValidator(E);
const validatorGate = spawnSync(process.execPath, ['scripts/validate.mjs'], { cwd: E, encoding: 'utf8' });
const validatorOutput = `${validatorGate.stdout ?? ''}${validatorGate.stderr ?? ''}`.trim();
const actualChecks = Number(validatorOutput.match(/(\d+) checks, 0 failures, 0 faults/)?.[1]);
const configuredFloor = Number(readFileSync(join(E, 'scripts/validate.mjs'), 'utf8').match(/export const CHECK_FLOOR = (\d+);/)?.[1]);
check('E:干净仓默认结构类门禁通过且达到登记基线', cleanValidator.status === 0 && cleanValidator.stdout.trim() === '' && validatorGate.status === 0 && configuredFloor === STRUCTURAL_FLOOR && actualChecks >= configuredFloor, `${validatorOutput}; floor=${configuredFloor}`);

// ── F. 显式选择普通任务记录器,在独立目标仓执行受控清单。 ────────────
const F = mkdtempSync(join(TEMP, 'dogfood-task-record-'));
if (git(F, ['init', '-q']).status !== 0) throw new Error('F:临时目标仓初始化失败');
writeFileSync(join(F, '.gitignore'), '.scratch/\n');
const taskRecordWrites = assembleRuntime(F, { enableTaskRecord: true });
check('F:任务记录器独立选择,不连带合并执行器', taskRecordWrites === 6
  && existsSync(join(F, 'scripts/task-record.mjs'))
  && existsSync(join(F, 'scripts/checks/task-record.test.mjs'))
  && !existsSync(join(F, 'scripts/merge-executor.mjs')));
if (git(F, ['add', '-A']).status !== 0 || git(F, ['-c', 'user.name=d', '-c', 'user.email=d@x', 'commit', '-q', '-m', 'task record fixture']).status !== 0) throw new Error('F:临时仓基线保存失败');
const taskTests = spawnSync(process.execPath, ['--test', 'scripts/checks/task-record.test.mjs'], {
  cwd: F, encoding: 'utf8', timeout: 720000,
});
mkdirSync(join(REPO, '.scratch'), { recursive: true });
writeFileSync(join(REPO, '.scratch/dogfood-task-record-tests.log'), `${taskTests.stdout ?? ''}${taskTests.stderr ?? ''}`);
check('F:目标仓任务记录器离线自测通过', taskTests.status === 0,
  `exit=${taskTests.status}; error=${taskTests.error?.message ?? 'none'}; log=.scratch/dogfood-task-record-tests.log`);
mkdirSync(join(F, '.scratch'), { recursive: true });
writeFileSync(join(F, '.scratch/task-manifest.json'), JSON.stringify({
  version: 1, id: 'assembly-smoke', goal: '验证装配后的本地命令与任务状态',
  sourceRef: 'assembly-smoke', mode: 'explore', steps: [{
    id: 'write', role: 'implementer', kind: 'implement', dependsOn: [], inputs: [],
    outputs: ['result.txt'], writePaths: ['result.txt'],
    requirements: [{ id: 'output', description: '写入可检查的结果文件' }],
    command: { argv: [process.execPath, '-e', "require('node:fs').writeFileSync('result.txt', 'assembled\\n')"], timeoutMs: 5000, env: {} },
  }],
}));
const runTask = (command, args = []) => {
  const result = spawnSync(process.execPath, ['scripts/task-record.mjs', command,
    '--root', F, ...(['list', 'inspect'].includes(command) ? ['--tasks', '.scratch'] : ['--task', '.scratch/task-record']), ...args], {
    cwd: F, encoding: 'utf8', timeout: 15000,
  });
  check(`F:任务记录 CLI ${command} 成功`, result.status === 0,
    result.status === 0 ? `exit=${result.status}` : `${result.stdout ?? ''}${result.stderr ?? ''}`.trim());
  writeFileSync(join(REPO, `.scratch/dogfood-task-record-${command}.log`), `${result.stdout ?? ''}${result.stderr ?? ''}`);
  return result;
};
const taskInit = runTask('init', ['--from', '.scratch/task-manifest.json']);
if (taskInit.status === 0) {
  const taskRun = runTask('run', ['--step', 'write']);
  if (taskRun.status === 0) {
    const taskStatus = runTask('status');
    check('F:目标仓真实命令输出且任务完成', taskStatus.status === 0
      && JSON.parse(taskStatus.stdout).done === true
      && existsSync(join(F, 'result.txt'))
      && readFileSync(join(F, 'result.txt'), 'utf8') === 'assembled\n');
    const taskList = runTask('list');
    check('F:目标仓任务汇总与单任务状态一致', taskList.status === 0
      && JSON.stringify(JSON.parse(taskList.stdout)) === JSON.stringify({
        tasks: [{ task: '.scratch/task-record', ...JSON.parse(taskStatus.stdout) }],
      }));
    const taskInspect = runTask('inspect');
    check('F:目标仓 inspect 在任务完成时为空', taskInspect.status === 0
      && JSON.stringify(JSON.parse(taskInspect.stdout)) === JSON.stringify({ tasks: [] }));
    writeFileSync(join(F, 'result.txt'), 'changed after completion\n');
    const staleInspect = runTask('inspect');
    const staleTask = staleInspect.status === 0 ? JSON.parse(staleInspect.stdout).tasks[0] : null;
    check('F:目标仓 inspect 返回失效任务和最后有效证据', staleInspect.status === 0
      && staleTask?.task === '.scratch/task-record'
      && staleTask.steps[0].status === 'stale'
      && staleTask.diagnostics.lastValidEvidence.stepId === 'write'
      && staleTask.diagnostics.lastValidEvidence.validNow === false
      && staleTask.diagnostics.lastValidEvidence.outputs.some(file => file.path === 'result.txt')
      && staleTask.diagnostics.failures.count === 0
      && staleTask.diagnostics.unfinishedAttempts.length === 0);
  }
}
check('F:显式任务记录装配复跑零写入', assembleRuntime(F, { enableTaskRecord: true }) === 0);

const bad = RESULTS.filter((r) => !r.ok);
console.log(`\n${RESULTS.length} 项核验,${bad.length} 项未过`);
for (const root of [A, B, E, F]) {
  if (dirname(root) !== TEMP || realpathSync(root) !== root) throw new Error(`拒绝清理越界夹具: ${root}`);
  rmSync(root, { recursive: true, force: true });
}
process.exit(bad.length ? 1 : 0);
