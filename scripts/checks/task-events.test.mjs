// 本仓自加：真实 CI/审查事件观察器的去重、绑定与失败关闭回归。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { acknowledge, claim, loadTaskBindings, normalizeReviews, normalizeRuns, poll, routeEvents } from '../task-events.mjs';

const CLI = fileURLToPath(new URL('../task-events.mjs', import.meta.url));
const REPO = 'example/repo';
const NOW = new Date('2026-11-17T12:00:00.000Z');
const SINCE = '2026-11-16T12:00:00.000Z';
const HEAD = 'a'.repeat(40);

const run = (id, over = {}) => ({
  databaseId: id, attempt: 1, workflowName: 'gate', status: 'completed', conclusion: 'failure',
  event: 'push', headBranch: 'main', headSha: HEAD,
  createdAt: '2026-11-17T11:55:00.000Z', updatedAt: '2026-11-17T11:56:00.000Z',
  url: `https://code.example/${REPO}/actions/runs/${id}`,
  ...over,
});
const pull = (number, reviews = []) => ({
  number, state: 'OPEN', headRefName: 'feature', headRefOid: HEAD,
  updatedAt: '2026-11-17T11:59:00.000Z',
  url: `https://code.example/${REPO}/pull/${number}`, reviews,
});
const review = (id, state = 'CHANGES_REQUESTED') => ({
  id, state, submittedAt: '2026-11-17T11:57:00.000Z', author: { login: 'reviewer' }, body: 'fix it',
});

function fakeRun({ runs = [], pulls = [], mismatch = false, failRuns = false }) {
  return args => {
    if (args[0] === 'repo') return { nameWithOwner: mismatch ? 'other/repo' : REPO };
    if (args[0] === 'run') {
      if (failRuns) throw new Error('rate limited');
      return runs;
    }
    if (args[0] === 'pr') return pulls;
    throw new Error(`unexpected gh args ${args.join(' ')}`);
  };
}

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'task-events-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('task-events: CI 与 review 归一为稳定身份和行动语义', () => {
  const runs = normalizeRuns([
    run(1),
    run(2, { conclusion: 'success' }),
    run(3, { status: 'in_progress', conclusion: null }),
  ], REPO, SINCE);
  assert.deepEqual(runs.map(item => [item.id, item.action, item.actionable]), [
    [`gh:${REPO}:ci:1:1:failure`, 'ci_failed', true],
    [`gh:${REPO}:ci:2:1:success`, 'ci_succeeded', false],
  ]);
  const reviews = normalizeReviews([pull(7, [review(11), review(12, 'APPROVED'), review(13, 'COMMENTED')])], REPO, SINCE);
  assert.deepEqual(reviews.map(item => [item.id, item.action, item.actionable]), [
    [`gh:${REPO}:review:7:11:CHANGES_REQUESTED`, 'changes_requested', true],
    [`gh:${REPO}:review:7:12:APPROVED`, 'approved', false],
    [`gh:${REPO}:review:7:13:COMMENTED`, 'review_commented', false],
  ]);
});

test('task-events: 同一 workflow run 的重试使用不同事件身份', () => {
  const [first] = normalizeRuns([run(9, { attempt: 1 })], REPO, SINCE);
  const [retry] = normalizeRuns([run(9, { attempt: 2 })], REPO, SINCE);
  assert.notEqual(first.id, retry.id);
  assert.deepEqual([first.subject.attempt, retry.subject.attempt], [1, 2]);
  assert.match(first.id, /:9:1:failure$/);
  assert.match(retry.id, /:9:2:failure$/);
});

test('task-events: 新状态中的 workflow 重试会真实进入待处理队列', t => {
  const root = fixture(t);
  const options = { root, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24 };
  poll(options, { run: fakeRun({ runs: [run(9, { attempt: 1 })] }), now: NOW });
  const retry = poll(options, {
    run: fakeRun({ runs: [run(9, { attempt: 2, createdAt: '2026-10-01T00:00:00.000Z' })] }),
    now: NOW,
  });
  assert.equal(retry.newCount, 1);
  assert.equal(retry.pendingCount, 1);
  assert.match(retry.events[0].id, /:9:2:failure$/);
});

test('task-events: 精确任务引用走 host，未绑定行动事件才走 model', t => {
  const root = fixture(t);
  const taskDir = join(root, '.scratch/tasks/change');
  mkdirSync(taskDir, { recursive: true });
  writeFileSync(join(taskDir, 'manifest.json'), JSON.stringify({
    sourceRef: `https://code.example/${REPO}/actions/runs/1`, relatedRefs: [`https://code.example/${REPO}/pull/7`],
  }));
  const [ci] = normalizeRuns([run(1)], REPO, SINCE);
  const [reviewed] = normalizeReviews([pull(7, [review(11)])], REPO, SINCE);
  const [unbound] = normalizeRuns([run(2)], REPO, SINCE);
  const bindings = [{ task: '.scratch/tasks/change', refs: [`https://code.example/${REPO}/actions/runs/1`, `https://code.example/${REPO}/pull/7`] }];
  assert.deepEqual(routeEvents([ci, reviewed, unbound], bindings).map(item => [item.id, item.route, item.task]), [
    [ci.id, 'host', '.scratch/tasks/change'],
    [reviewed.id, 'host', '.scratch/tasks/change'],
    [unbound.id, 'model', null],
  ]);
});

test('task-events: 损坏任务清单与重复引用显式失败', t => {
  const root = fixture(t);
  const tasks = '.scratch/tasks';
  mkdirSync(join(root, tasks, 'one'), { recursive: true });
  mkdirSync(join(root, tasks, 'two'), { recursive: true });
  writeFileSync(join(root, tasks, 'one/manifest.json'), '{bad');
  assert.throws(() => loadTaskBindings(root, tasks), /任务清单损坏/);
  writeFileSync(join(root, tasks, 'one/manifest.json'), JSON.stringify({ sourceRef: 'shared' }));
  writeFileSync(join(root, tasks, 'two/manifest.json'), JSON.stringify({ sourceRef: 'other', relatedRefs: ['shared'] }));
  assert.throws(() => loadTaskBindings(root, tasks), /绑定冲突/);
  writeFileSync(join(root, tasks, 'two/manifest.json'), JSON.stringify({ sourceRef: 'other', relatedRefs: [] }));
  assert.throws(() => loadTaskBindings(root, tasks), /relatedRefs 非法/);
});

test('task-events: 首轮只建基线，行动事件待确认且确认幂等', t => {
  const root = fixture(t);
  let runs = [run(1)];
  const options = { root, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24 };
  const first = poll(options, { run: fakeRun({ runs }), now: NOW });
  assert.equal(first.bootstrap, true);
  assert.equal(first.events.length, 0);
  assert.equal(first.observed, 1);
  const second = poll(options, { run: fakeRun({ runs }), now: NOW });
  assert.equal(second.bootstrap, false);
  assert.equal(second.newCount, 0);
  runs = [...runs, run(2)];
  const third = poll(options, { run: fakeRun({ runs }), now: NOW });
  assert.equal(third.newCount, 1);
  assert.equal(third.actionableCount, 1);
  assert.equal(third.events[0].route, 'model');
  const fourth = poll(options, { run: fakeRun({ runs }), now: NOW });
  assert.equal(fourth.newCount, 0);
  assert.equal(fourth.pendingCount, 1);
  assert.equal(fourth.actionableCount, 1);
  const eventId = fourth.events[0].id;
  assert.throws(() => acknowledge({
    root, repo: REPO, stateDir: '.agents/task-events', eventId, outcome: '未抢占不应确认',
  }, { now: NOW }), /必须先 claim/);
  const claimed = claim({
    root, repo: REPO, stateDir: '.agents/task-events', eventId, leaseMinutes: 60,
  }, { now: NOW });
  assert.equal(claimed.claimed, true);
  const occupied = poll(options, { run: fakeRun({ runs }), now: NOW });
  assert.equal(occupied.pendingCount, 1);
  assert.equal(occupied.actionableCount, 0);
  assert.equal(occupied.events.length, 0);
  assert.throws(() => acknowledge({
    root, repo: REPO, stateDir: '.agents/task-events', eventId,
    claimToken: 'wrong', outcome: '不应写入',
  }, { now: NOW }), /claim token/);
  const acked = acknowledge({
    root, repo: REPO, stateDir: '.agents/task-events', eventId,
    claimToken: claimed.claimToken, outcome: '已核对失败原因',
  }, { now: NOW });
  assert.equal(acked.acknowledged, true);
  const duplicateAck = acknowledge({
    root, repo: REPO, stateDir: '.agents/task-events', eventId, outcome: '不应覆盖',
  }, { now: NOW });
  assert.equal(duplicateAck.alreadyHandled, true);
  const settled = poll(options, { run: fakeRun({ runs }), now: NOW });
  assert.equal(settled.newCount, 0);
  assert.equal(settled.pendingCount, 0);
  assert.equal(settled.actionableCount, 0);
  const nonActionable = poll(options, { run: fakeRun({ runs: [...runs, run(3, { conclusion: 'success' })] }), now: NOW });
  assert.equal(nonActionable.newCount, 1);
  assert.equal(nonActionable.pendingCount, 0);
  const ledger = readFileSync(join(root, '.agents/task-events/events.jsonl'), 'utf8').trim().split('\n');
  assert.equal(ledger.length, 2);
  assert.equal(JSON.parse(ledger[0]).id, `gh:${REPO}:ci:2:1:failure`);
  assert.equal(JSON.parse(ledger[1]).actionable, false);
  const outcomes = readFileSync(join(root, '.agents/task-events/outcomes.jsonl'), 'utf8').trim().split('\n');
  assert.equal(outcomes.length, 1);
  assert.equal(JSON.parse(outcomes[0]).outcome, '已核对失败原因');
});

test('task-events: 活动 claim 阻止重复派发，过期后允许新 claim', t => {
  const root = fixture(t);
  const options = { root, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24 };
  poll(options, { run: fakeRun({ runs: [run(1)] }), now: NOW });
  const pending = poll(options, { run: fakeRun({ runs: [run(1), run(2)] }), now: NOW });
  const eventId = pending.events[0].id;
  const first = claim({
    root, repo: REPO, stateDir: '.agents/task-events', eventId, leaseMinutes: 60,
  }, { now: NOW });
  assert.equal(first.claimed, true);
  const duplicate = claim({
    root, repo: REPO, stateDir: '.agents/task-events', eventId, leaseMinutes: 60,
  }, { now: NOW });
  assert.equal(duplicate.claimed, false);
  assert.equal(duplicate.claimActive, true);
  const blocked = poll(options, { run: fakeRun({ runs: [run(1), run(2)] }), now: NOW });
  assert.equal(blocked.actionableCount, 0);
  assert.equal(blocked.pendingCount, 1);
  const later = new Date(NOW.getTime() + 61 * 60 * 1000);
  const redispatched = poll(options, { run: fakeRun({ runs: [run(1), run(2)] }), now: later });
  assert.equal(redispatched.actionableCount, 1);
  const second = claim({
    root, repo: REPO, stateDir: '.agents/task-events', eventId, leaseMinutes: 60,
  }, { now: later });
  assert.equal(second.claimed, true);
  assert.notEqual(second.claimToken, first.claimToken);
  assert.throws(() => acknowledge({
    root, repo: REPO, stateDir: '.agents/task-events', eventId,
    claimToken: first.claimToken, outcome: '旧 token 不应确认',
  }, { now: later }), /claim token/);
});

test('task-events: 确认一个事件后 latest 不把其他活动租约重新列为可派发', t => {
  const root = fixture(t);
  const options = { root, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24 };
  poll(options, { run: fakeRun({ runs: [run(1)] }), now: NOW });
  const pending = poll(options, { run: fakeRun({ runs: [run(1), run(2), run(3)] }), now: NOW });
  const [firstEvent, secondEvent] = pending.events;
  const firstClaim = claim({
    root, repo: REPO, stateDir: '.agents/task-events', eventId: firstEvent.id, leaseMinutes: 60,
  }, { now: NOW });
  claim({
    root, repo: REPO, stateDir: '.agents/task-events', eventId: secondEvent.id, leaseMinutes: 60,
  }, { now: NOW });
  acknowledge({
    root, repo: REPO, stateDir: '.agents/task-events', eventId: firstEvent.id,
    claimToken: firstClaim.claimToken, outcome: '第一条完成',
  }, { now: NOW });
  const latest = JSON.parse(readFileSync(join(root, '.agents/task-events/latest.json'), 'utf8'));
  assert.equal(latest.pendingCount, 1);
  assert.equal(latest.actionableCount, 0);
  assert.deepEqual(latest.events, []);
});

test('task-events: dry-run 查询真实结构但零写状态', t => {
  const root = fixture(t);
  const result = poll({
    root, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks',
    limit: 20, sinceHours: 24, dryRun: true,
  }, { run: fakeRun({ runs: [run(1)] }), now: NOW });
  assert.equal(result.bootstrap, true);
  assert.equal(result.observed, 1);
  assert.equal(existsSync(join(root, '.agents')), false);
});

test('task-events: 超过单页观察量失败关闭，已见身份不被上限截断', t => {
  const root = fixture(t);
  const options = { root, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24 };
  const overflow = Array.from({ length: 21 }, (_, index) => run(index + 1));
  assert.throws(() => poll(options, { run: fakeRun({ runs: overflow }), now: NOW }), /超过观察上限/);
  assert.equal(existsSync(join(root, '.agents/task-events/state.json')), false);

  const many = Array.from({ length: 501 }, (_, index) => run(index + 1));
  const large = { ...options, limit: 1000 };
  const first = poll(large, { run: fakeRun({ runs: many }), now: NOW });
  assert.equal(first.bootstrap, true);
  const state = JSON.parse(readFileSync(join(root, '.agents/task-events/state.json'), 'utf8'));
  assert.equal(state.seenIds.length, 501);
  const second = poll(large, { run: fakeRun({ runs: many }), now: NOW });
  assert.equal(second.newCount, 0);
  assert.equal(second.pendingCount, 0);
});

test('task-events: 查询失败不改状态，仓库越权与路径边界显式失败', t => {
  const root = fixture(t);
  const options = { root, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24 };
  poll(options, { run: fakeRun({ runs: [run(1)] }), now: NOW });
  const statePath = join(root, '.agents/task-events/state.json');
  const before = readFileSync(statePath, 'utf8');
  assert.throws(() => poll(options, { run: fakeRun({ failRuns: true }), now: NOW }), /rate limited/);
  assert.equal(readFileSync(statePath, 'utf8'), before);
  assert.throws(() => poll({ ...options, repo: 'other/repo' }, { run: fakeRun({ mismatch: true }), now: NOW }), /不匹配/);
  assert.throws(() => poll({ ...options, stateDir: '.outside/events' }, { run: fakeRun({ runs: [run(1)] }), now: NOW }), /\.agents/);
  assert.throws(() => poll({ ...options, stateDir: '.agents' }, { run: fakeRun({ runs: [run(1)] }), now: NOW }), /子目录/);
});

test('task-events: 活动锁失败关闭，死进程锁可回收，损坏锁不清理', t => {
  const root = fixture(t);
  const options = { root, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24 };
  poll(options, { run: fakeRun({ runs: [run(1)] }), now: NOW });
  const lock = join(root, '.agents/task-events/poll.lock');
  writeFileSync(lock, JSON.stringify({ pid: process.pid, token: 'active', createdAt: NOW.toISOString() }));
  assert.throws(() => poll(options, { run: fakeRun({ runs: [run(1)] }), now: NOW }), /活动进程/);
  assert.equal(existsSync(lock), true);
  writeFileSync(lock, JSON.stringify({ pid: 99999999, token: 'stale', createdAt: NOW.toISOString() }));
  const recovered = poll(options, { run: fakeRun({ runs: [run(1)] }), now: NOW });
  assert.equal(recovered.bootstrap, false);
  assert.equal(existsSync(lock), false);
  writeFileSync(lock, 'not json');
  assert.throws(() => poll(options, { run: fakeRun({ runs: [run(1)] }), now: NOW }), /锁损坏/);
  assert.equal(readFileSync(lock, 'utf8'), 'not json');
});

test('task-events: 释放锁前校验所有权，不删除替换后的锁', t => {
  const root = fixture(t);
  const options = { root, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24 };
  poll(options, { run: fakeRun({ runs: [run(1)] }), now: NOW });
  const lock = join(root, '.agents/task-events/poll.lock');
  let replaced = false;
  const replaceDuringPoll = args => {
    if (args[0] === 'run' && !replaced) {
      const owner = JSON.parse(readFileSync(lock, 'utf8'));
      writeFileSync(lock, JSON.stringify({ ...owner, token: 'replacement' }));
      replaced = true;
    }
    return fakeRun({ runs: [run(1)] })(args);
  };
  assert.throws(() => poll(options, { run: replaceDuringPoll, now: NOW }), /所有权已变化/);
  assert.equal(JSON.parse(readFileSync(lock, 'utf8')).token, 'replacement');
});

test('task-events: 旧状态缺少待处理字段时继续读取并初始化队列', t => {
  const root = fixture(t);
  const stateDir = join(root, '.agents/task-events');
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, 'state.json'), JSON.stringify({
    version: 1, repo: REPO, initializedAt: NOW.toISOString(), lastPollAt: NOW.toISOString(), seenIds: [],
  }));
  const result = poll({
    root, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24,
  }, { run: fakeRun({ runs: [run(1)] }), now: NOW });
  assert.equal(result.bootstrap, false);
  assert.equal(result.pendingCount, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(stateDir, 'state.json'), 'utf8')).handled, []);
});

test('task-events: 旧版 run 事件 ID 在迁移后不会重新派发', t => {
  const root = fixture(t);
  const stateDir = join(root, '.agents/task-events');
  mkdirSync(stateDir, { recursive: true });
  const legacyId = `gh:${REPO}:ci:1:failure`;
  writeFileSync(join(stateDir, 'state.json'), JSON.stringify({
    version: 1, repo: REPO, initializedAt: NOW.toISOString(), lastPollAt: NOW.toISOString(),
    seenIds: [legacyId], pendingEvents: [], handled: [],
  }));
  const result = poll({
    root, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24,
  }, { run: fakeRun({ runs: [run(1)] }), now: NOW });
  assert.equal(result.newCount, 0);
  assert.equal(result.pendingCount, 0);
  const retry = poll({
    root, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24,
  }, { run: fakeRun({ runs: [run(1, { attempt: 2 })] }), now: NOW });
  assert.equal(retry.newCount, 1);
  assert.equal(retry.pendingCount, 1);
});

test('task-events: 旧版 pending 无 claimRequired 时保留 tokenless 确认兼容', t => {
  const root = fixture(t);
  const stateDir = join(root, '.agents/task-events');
  mkdirSync(stateDir, { recursive: true });
  const [event] = normalizeRuns([run(1)], REPO, SINCE);
  writeFileSync(join(stateDir, 'state.json'), JSON.stringify({
    version: 1, repo: REPO, initializedAt: NOW.toISOString(), lastPollAt: NOW.toISOString(),
    seenIds: [event.id], pendingEvents: [{
      ...event, route: 'model', task: null, taskAction: 'triage-unbound-event',
    }], handled: [],
  }));
  const result = acknowledge({
    root, repo: REPO, stateDir: '.agents/task-events', eventId: event.id, outcome: '旧状态兼容',
  }, { now: NOW });
  assert.equal(result.acknowledged, true);
});

test('task-events: 状态文件与目录符号链接被拒绝', t => {
  const root = fixture(t);
  const outside = mkdtempSync(join(tmpdir(), 'task-events-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  mkdirSync(join(root, '.agents'), { recursive: true });
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  symlinkSync(outside, join(root, '.agents', 'linked'), linkType);
  const options = { root, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24 };
  assert.throws(() => poll({ ...options, stateDir: '.agents/linked' }, { run: fakeRun({ runs: [run(1)] }), now: NOW }), /符号链接/);
  mkdirSync(join(root, '.agents/task-events'), { recursive: true });
  const state = join(root, '.agents/task-events/state.json');
  const outsideState = join(outside, 'state.json');
  writeFileSync(outsideState, JSON.stringify({ version: 1, repo: REPO, seenIds: [] }));
  symlinkSync(outsideState, state, 'file');
  assert.throws(() => poll(options, { run: fakeRun({ runs: [run(1)] }), now: NOW }), /符号链接/);

  const ledgerRoot = fixture(t);
  poll({
    root: ledgerRoot, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24,
  }, { run: fakeRun({ runs: [run(1)] }), now: NOW });
  const ledger = join(ledgerRoot, '.agents/task-events/events.jsonl');
  rmSync(ledger, { force: true });
  const outsideLedger = join(outside, 'events.jsonl');
  writeFileSync(outsideLedger, 'outside\n');
  symlinkSync(outsideLedger, ledger, 'file');
  assert.throws(() => poll({
    root: ledgerRoot, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24,
  }, { run: fakeRun({ runs: [run(1), run(2)] }), now: NOW }), /符号链接/);
  assert.equal(readFileSync(outsideLedger, 'utf8'), 'outside\n');

  const outcomeRoot = fixture(t);
  const outcomeOptions = {
    root: outcomeRoot, repo: REPO, stateDir: '.agents/task-events', tasks: '.scratch/tasks', limit: 20, sinceHours: 24,
  };
  poll(outcomeOptions, { run: fakeRun({ runs: [run(1)] }), now: NOW });
  const pending = poll(outcomeOptions, { run: fakeRun({ runs: [run(1), run(2)] }), now: NOW });
  const outcomes = join(outcomeRoot, '.agents/task-events/outcomes.jsonl');
  rmSync(outcomes);
  const outsideOutcomes = join(outside, 'outcomes.jsonl');
  writeFileSync(outsideOutcomes, 'outside\n');
  symlinkSync(outsideOutcomes, outcomes, 'file');
  const stateBefore = readFileSync(join(outcomeRoot, '.agents/task-events/state.json'), 'utf8');
  assert.throws(() => acknowledge({
    root: outcomeRoot, repo: REPO, stateDir: '.agents/task-events',
    eventId: pending.events[0].id, outcome: '不应越界',
  }, { now: NOW }), /符号链接/);
  assert.equal(readFileSync(join(outcomeRoot, '.agents/task-events/state.json'), 'utf8'), stateBefore);
  assert.equal(readFileSync(outsideOutcomes, 'utf8'), 'outside\n');
});

test('task-events: 真实 CLI 的 exit-new 保持待处理直到显式确认', t => {
  const root = fixture(t);
  const cliNow = Date.now();
  const recent = offsetMs => new Date(cliNow - offsetMs).toISOString();
  const fixtureFile = join(root, 'gh.json');
  const stub = join(root, 'gh-stub.mjs');
  writeFileSync(stub, `
import { readFileSync } from 'node:fs';
const data = JSON.parse(readFileSync(process.env.TASK_EVENTS_FIXTURE, 'utf8'));
const args = process.argv.slice(2);
process.stdout.write(JSON.stringify(args[0] === 'repo' ? { nameWithOwner: data.repo } : args[0] === 'run' ? data.runs : data.pulls));
`);
  const common = {
    ...process.env, TASK_EVENTS_GH: stub, TASK_EVENTS_FIXTURE: fixtureFile,
  };
  const invoke = (...args) => spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8', timeout: 15_000, env: common,
  });
  writeFileSync(fixtureFile, JSON.stringify({
    repo: REPO,
    runs: [run(1, { createdAt: recent(180_000), updatedAt: recent(120_000) })],
    pulls: [],
  }));
  const pollArgs = ['poll', '--root', root, '--repo', REPO, '--since-hours', '24', '--exit-new'];
  assert.equal(invoke(...pollArgs).status, 1);
  assert.equal(invoke(...pollArgs).status, 1);
  writeFileSync(fixtureFile, JSON.stringify({
    repo: REPO,
    runs: [
      run(1, { createdAt: recent(180_000), updatedAt: recent(120_000) }),
      run(2, { createdAt: recent(90_000), updatedAt: recent(60_000) }),
    ],
    pulls: [{
      ...pull(7, [{ ...review(11), submittedAt: recent(30_000) }]),
      updatedAt: recent(20_000),
    }],
  }));
  const actionable = invoke(...pollArgs);
  assert.equal(actionable.status, 0, actionable.stderr);
  assert.equal(JSON.parse(actionable.stdout).actionableCount, 2);
  const retry = invoke(...pollArgs);
  assert.equal(retry.status, 0);
  assert.equal(JSON.parse(retry.stdout).newCount, 0);
  assert.equal(JSON.parse(retry.stdout).pendingCount, 2);
  const eventIds = JSON.parse(retry.stdout).events.map(event => event.id);
  for (const eventId of eventIds) {
    const claimed = invoke('claim', '--root', root, '--repo', REPO, '--event', eventId);
    assert.equal(claimed.status, 0, claimed.stderr);
    const claimToken = JSON.parse(claimed.stdout).claimToken;
    const duplicateClaim = invoke('claim', '--root', root, '--repo', REPO, '--event', eventId);
    assert.equal(duplicateClaim.status, 1);
    assert.equal(JSON.parse(duplicateClaim.stdout).claimActive, true);
    const acked = invoke('ack', '--root', root, '--repo', REPO, '--event', eventId, '--claim', claimToken, '--outcome', '已核对');
    assert.equal(acked.status, 0, acked.stderr);
    assert.equal(JSON.parse(acked.stdout).acknowledged, true);
  }
  assert.equal(invoke(...pollArgs).status, 1);
  const duplicate = invoke('ack', '--root', root, '--repo', REPO, '--event', eventIds[0], '--outcome', '重复');
  assert.equal(duplicate.status, 0, duplicate.stderr);
  assert.equal(JSON.parse(duplicate.stdout).alreadyHandled, true);
  const unknown = invoke('ack', '--root', root, '--repo', REPO, '--event', 'unknown', '--outcome', '未知');
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /不在待处理队列/);
});
