#!/usr/bin/env node
// scaffold-stamp: agent-scaffold/templates/runtime/platform-observer.mjs@{{template-commit}}
// 本仓自加:平台观察器——只读平台状态,产出准入评估(scripts/automation-policy.mjs)所需的 snapshot。
//
// 纪律(#34 / #45):信息不可得时一律报 known:false,不猜测、不用空数组冒充「没有」、不用旧快照顶替。
// 凭据来自宿主的既有已认证 CLI,本组件不建凭据存储、不持有令牌——故它只能跑在宿主 CLI 已登录的上下文里。
//
// 进程边界(#44 已决):评估入口继续以独立进程吃标准输入;本件同为独立进程,只做查询型调用,无任何远端写入。
//
// 用法:node scripts/platform-observer.mjs <owner/repo> <pr>   # snapshot 以单行 JSON 打到标准输出

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// 宿主既有已认证 CLI。环境变量只作测试/替换宿主时的接缝,默认即宿主登录态所用的 CLI。
const DEFAULT_CLI = process.env.PLATFORM_CLI || 'gh';
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const PR_FIELDS = [
  'state', 'headRefOid', 'baseRefOid', 'baseRefName', 'author',
  'isDraft', 'mergeable', 'mergeStateStatus', 'reviewDecision', 'statusCheckRollup',
].join(',');
// 评审线程的解决状态只在图查询里:REST 与 `pr view --json` 都不提供。首屏 100 条,一旦还有下一页即视为未知。
const THREADS_QUERY =
  'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name)' +
  '{pullRequest(number:$number){reviewThreads(first:100){pageInfo{hasNextPage} nodes{isResolved}}}}}';
const SHA_RE = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const text = (v) => typeof v === 'string' && v.length > 0 && v.length <= 1024 && v === v.trim();

export function observerTimeoutMs() {
  const timeoutMs = Number(process.env.AGENT_SCAFFOLD_OBSERVER_TIMEOUT_MS);
  return Number.isSafeInteger(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
}

/** 跑一条宿主 CLI 查询。任何失败(非零退出、超时、输出超限、非 JSON)一律归一为 { ok: false }。 */
export function runCli(args, { cli = DEFAULT_CLI, timeoutMs = observerTimeoutMs() } = {}) {
  const r = spawnSync(cli, args, { encoding: 'utf8', timeout: timeoutMs, maxBuffer: MAX_OUTPUT_BYTES });
  if (r.error || r.status !== 0) return { ok: false };
  try {
    return { ok: true, data: JSON.parse(r.stdout) };
  } catch {
    return { ok: false };
  }
}

const unknownSnapshot = (repo, pr, checkedAt) => ({
  repo, pr, checkedAt,
  state: 'UNKNOWN', headSha: null, baseSha: null, authorId: null,
  isDraft: null, mergeable: 'UNKNOWN', mergeState: 'UNKNOWN',
  protection: { known: false, satisfied: false, enforcesCurrentBase: false },
  checks: { known: false, required: [], results: [] },
  reviews: { known: false, unresolved: 0, decision: 'REVIEW_REQUIRED' },
});

/** 从分支规则里取必需检查集合与「是否要求分支与基线同步」。读到了就是已知;没有该规则即确认没有,不是未知。 */
function protectionRules(rules) {
  const rule = rules.find((r) => r && r.type === 'required_status_checks');
  const contexts = rule?.parameters?.required_status_checks;
  const required = Array.isArray(contexts)
    ? contexts.map((c) => c?.context).filter((c) => text(c))
    : [];
  return { required, strict: rule?.parameters?.strict_required_status_checks_policy === true };
}

// ponytail: 检查结果一律归到当前 head —— 汇总结果是平台按 PR 当前 head 出的(实测该 head 的
// check-runs 全部 head_sha 相同)。若将来平台改成跨提交汇总,改取按 sha 的端点。
function checkResults(rollup, headSha) {
  if (!Array.isArray(rollup)) return null;
  const out = [];
  for (const item of rollup) {
    if (!item || typeof item !== 'object') continue;
    const isStatus = item.__typename === 'StatusContext';
    const name = isStatus ? item.context : item.name;
    if (!text(name)) continue;
    const state = isStatus ? item.state : item.status === 'COMPLETED' ? item.conclusion : item.status;
    out.push({ name, state: typeof state === 'string' && state ? state : 'UNKNOWN', headSha });
  }
  return out;
}

/** 平台评审结论 → 评估入口受理的取值;取不到即 null(未知),不冒充 NOT_REQUIRED。 */
function reviewDecision(value) {
  if (value === undefined) return null;
  if (value === 'APPROVED' || value === 'REVIEW_REQUIRED' || value === 'CHANGES_REQUESTED') return value;
  if (value === '' || value === null) return 'NOT_REQUIRED';
  return typeof value === 'string' ? value : null;
}

/**
 * 纯函数:把平台读数折成 snapshot。reads 为 { pr, rules, threads },各为 { ok, data } 或 { ok: false }。
 * 结构不可用(缺 sha / 作者)时整份退化为未知,免得评估入口把「没读到」读成 invalid。
 */
export function buildSnapshot(request, reads) {
  const { repo, pr } = request;
  const checkedAt = new Date().toISOString();
  const prRead = reads?.pr;
  if (!prRead?.ok) return unknownSnapshot(repo, pr, checkedAt);
  const d = prRead.data ?? {};
  const headSha = d.headRefOid;
  const baseSha = d.baseRefOid;
  const authorId = d.author?.login;
  if (!SHA_RE.test(String(headSha)) || !SHA_RE.test(String(baseSha)) || !text(authorId)) {
    return unknownSnapshot(repo, pr, checkedAt);
  }

  const rulesRead = reads?.rules;
  const rulesOk = Boolean(rulesRead?.ok) && Array.isArray(rulesRead.data);
  const { required, strict } = rulesOk ? protectionRules(rulesRead.data) : { required: [], strict: false };
  const results = rulesOk ? checkResults(d.statusCheckRollup, headSha) : null;
  const checksKnown = rulesOk && results !== null;

  const threads = reads?.threads?.ok ? reads.threads.data?.data?.repository?.pullRequest?.reviewThreads : null;
  const threadsOk = Boolean(threads) && threads.pageInfo?.hasNextPage === false;
  const decision = reviewDecision(d.reviewDecision);
  const reviewsOk = threadsOk && typeof decision === 'string';

  return {
    repo, pr, checkedAt,
    state: ['OPEN', 'CLOSED', 'MERGED'].includes(d.state) ? d.state : 'UNKNOWN',
    headSha, baseSha, authorId,
    isDraft: typeof d.isDraft === 'boolean' ? d.isDraft : null,
    mergeable: d.mergeable === 'MERGEABLE' || d.mergeable === 'CONFLICTING' ? d.mergeable : 'UNKNOWN',
    mergeState: text(d.mergeStateStatus) ? d.mergeStateStatus : 'UNKNOWN',
    protection: {
      known: rulesOk,
      satisfied: rulesOk && d.mergeStateStatus === 'CLEAN',
      enforcesCurrentBase: rulesOk && strict,
    },
    checks: {
      known: checksKnown,
      required: checksKnown ? required : [],
      results: checksKnown ? results : [],
    },
    reviews: {
      known: reviewsOk,
      unresolved: threadsOk ? threads.nodes.filter((n) => n && n.isResolved === false).length : 0,
      decision: reviewsOk ? decision : 'REVIEW_REQUIRED',
    },
  };
}

/** 读一次平台:PR 字段 → 基线分支规则 → 评审线程。任一步失败只让它自己那部分字段报未知。 */
export function observe(request, run = runCli) {
  const prRead = run(['pr', 'view', String(request.pr), '--repo', request.repo, '--json', PR_FIELDS]);
  if (!prRead.ok) process.stderr.write(`平台观察器:PR 读数失败(${request.repo}#${request.pr}),相关字段报未知\n`);
  const base = prRead.ok ? prRead.data?.baseRefName : null;
  const rules = typeof base === 'string' && base !== ''
    ? run(['api', `repos/${request.repo}/rules/branches/${base}`])
    : { ok: false };
  if (!rules.ok) process.stderr.write(`平台观察器:分支规则读数失败(${base ?? '基线未知'}),保护与必需检查报未知\n`);
  const [owner, name] = String(request.repo).split('/');
  const threads = prRead.ok
    ? run(['api', 'graphql', '-f', `query=${THREADS_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${request.pr}`])
    : { ok: false };
  return buildSnapshot(request, { pr: prRead, rules, threads });
}

function parseRequest(argv) {
  if (argv.length !== 4) return null;
  const repo = argv[2];
  const pr = Number(argv[3]);
  if (!repo || !Number.isSafeInteger(pr) || pr < 1) return null;
  return { repo, pr };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const request = parseRequest(process.argv);
  if (!request) {
    process.stderr.write('用法:node scripts/platform-observer.mjs <owner/repo> <pr>\n');
    process.exitCode = 2;
  } else {
    process.stdout.write(`${JSON.stringify(observe(request))}\n`);
  }
}
