#!/usr/bin/env node
// 本仓自加：把宿主已认证 CI/审查数据归一为可去重、可绑定任务的本地事件。

import * as fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const VERSION = 1;
const DEFAULT_STATE_DIR = '.agents/task-events';
const DEFAULT_TASKS = '.scratch/tasks';
const DEFAULT_LIMIT = 100;
const DEFAULT_SINCE_HOURS = 72;
const DEFAULT_CLAIM_MINUTES = 360;
const ACTIONABLE_CI = new Set(['action_required', 'cancelled', 'failure', 'startup_failure', 'timed_out']);
const ACTIONABLE_REVIEW = new Set(['CHANGES_REQUESTED']);
const REVIEW_STATES = new Set(['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED']);

const text = value => typeof value === 'string' && value.length > 0 && value.length <= 2048 && value === value.trim();
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const inside = (parent, child) => {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function assertRegularStateFile(file) {
  if (!fs.existsSync(file)) return;
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink()) throw new Error(`事件状态文件不能是符号链接: ${path.basename(file)}`);
  if (!stat.isFile()) throw new Error(`事件状态路径不是文件: ${path.basename(file)}`);
}

function writeExclusive(file, content) {
  const descriptor = fs.openSync(file, 'wx');
  try {
    fs.writeFileSync(descriptor, content);
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
}

function replaceFile(file, content) {
  assertRegularStateFile(file);
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeExclusive(temporary, content);
    fs.renameSync(temporary, file);
    assertRegularStateFile(file);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

function writeJson(file, value) {
  replaceFile(file, `${JSON.stringify(value, null, 2)}\n`);
}

function writeJsonLines(file, values) {
  replaceFile(file, values.length ? `${values.map(value => JSON.stringify(value)).join('\n')}\n` : '');
}

function readJsonLines(file) {
  if (!fs.existsSync(file)) return [];
  assertRegularStateFile(file);
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}

function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    if (error.code === 'EPERM') return true;
    throw error;
  }
}

function acquireLock(lock, now) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const owner = { pid: process.pid, token: randomUUID(), createdAt: now.toISOString() };
    try {
      const handle = fs.openSync(lock, 'wx');
      try {
        fs.writeFileSync(handle, `${JSON.stringify(owner)}\n`);
      } catch (error) {
        fs.closeSync(handle);
        fs.unlinkSync(lock);
        throw error;
      }
      return { handle, token: owner.token };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let existing;
      let ownerText;
      try {
        ownerText = fs.readFileSync(lock, 'utf8');
        existing = JSON.parse(ownerText.replace(/^\uFEFF/, ''));
      } catch {
        throw new Error('事件锁损坏，需人工核对');
      }
      if (!Number.isSafeInteger(existing.pid) || existing.pid < 1 || !text(existing.token) || !timestamp(existing.createdAt)) {
        throw new Error('事件锁损坏，需人工核对');
      }
      if (processAlive(existing.pid)) throw new Error(`事件锁被活动进程占用: ${existing.pid}`);
      if (fs.readFileSync(lock, 'utf8') !== ownerText) throw new Error('事件锁竞争发生变化，稍后重试');
      fs.unlinkSync(lock);
    }
  }
  throw new Error('无法取得事件锁');
}

function releaseLock(lock, acquired) {
  fs.closeSync(acquired.handle);
  if (!fs.existsSync(lock)) throw new Error('事件锁在释放前丢失');
  const current = JSON.parse(fs.readFileSync(lock, 'utf8').replace(/^\uFEFF/, ''));
  if (current.token !== acquired.token) throw new Error('事件锁所有权已变化，拒绝删除');
  fs.unlinkSync(lock);
}

export function runGh(args, { cli = process.env.TASK_EVENTS_GH || 'gh', timeoutMs = 20_000 } = {}) {
  const script = /\.(?:cjs|js|mjs)$/i.test(cli);
  const result = spawnSync(script ? process.execPath : cli, script ? [cli, ...args] : args, {
    encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`宿主 CLI 失败: ${result.error?.message ?? result.stderr?.trim() ?? result.status}`);
  }
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error('宿主 CLI 返回非 JSON');
  }
}

export function normalizeRuns(runs, repo, since) {
  if (!Array.isArray(runs)) throw new Error('workflow run 数据不是数组');
  const out = [];
  for (const run of runs) {
    if (!run || run.status !== 'completed' || !text(run.conclusion)) continue;
    const occurredAt = timestamp(run.updatedAt);
    if (
      !occurredAt || occurredAt < since || !Number.isSafeInteger(run.databaseId)
      || !Number.isSafeInteger(run.attempt) || run.attempt < 1 || !text(run.headSha)
    ) continue;
    const action = run.conclusion === 'success' ? 'ci_succeeded' : ACTIONABLE_CI.has(run.conclusion) ? 'ci_failed' : 'ci_completed';
    if (!text(run.url)) continue;
    const url = run.url;
    out.push({
      id: `gh:${repo}:ci:${run.databaseId}:${run.attempt}:${run.conclusion}`,
      legacyId: `gh:${repo}:ci:${run.databaseId}:${run.conclusion}`,
      type: 'ci', action, actionable: ACTIONABLE_CI.has(run.conclusion), occurredAt, url,
      subject: {
        runId: run.databaseId, attempt: run.attempt, workflow: text(run.workflowName) ? run.workflowName : null,
        conclusion: run.conclusion, event: text(run.event) ? run.event : null,
        branch: text(run.headBranch) ? run.headBranch : null, headSha: run.headSha,
      },
      refs: [url, `sha:${repo}@${run.headSha}`],
    });
  }
  return out;
}

export function normalizeReviews(pulls, repo, since) {
  if (!Array.isArray(pulls)) throw new Error('PR 数据不是数组');
  const out = [];
  for (const pull of pulls) {
    if (!pull || !Number.isSafeInteger(pull.number) || !Array.isArray(pull.reviews) || !text(pull.url)) continue;
    for (const review of pull.reviews) {
      if (!review || !REVIEW_STATES.has(review.state)) continue;
      const occurredAt = timestamp(review.submittedAt);
      const reviewId = typeof review.id === 'number' || typeof review.id === 'string' ? String(review.id) : null;
      if (!occurredAt || occurredAt < since || !reviewId) continue;
      const action = ACTIONABLE_REVIEW.has(review.state) ? 'changes_requested'
        : review.state === 'APPROVED' ? 'approved' : 'review_commented';
      const url = `${pull.url}#pullrequestreview-${reviewId}`;
      out.push({
        id: `gh:${repo}:review:${pull.number}:${reviewId}:${review.state}`,
        type: 'review', action, actionable: ACTIONABLE_REVIEW.has(review.state), occurredAt, url,
        subject: {
          pr: pull.number, reviewId, state: review.state,
          headSha: text(pull.headRefOid) ? pull.headRefOid : null,
          branch: text(pull.headRefName) ? pull.headRefName : null,
          author: text(review.author?.login) ? review.author.login : null,
        },
        refs: [url, pull.url, ...(text(pull.headRefOid) ? [`sha:${repo}@${pull.headRefOid}`] : [])],
      });
    }
  }
  return out;
}

export function loadTaskBindings(root, tasks = DEFAULT_TASKS) {
  if (!text(tasks) || path.isAbsolute(tasks) || tasks.includes('\\') || tasks.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error(`非法任务目录: ${tasks}`);
  }
  const directory = path.resolve(root, tasks);
  if (!inside(root, directory)) throw new Error(`任务目录越出仓库: ${tasks}`);
  if (!fs.existsSync(directory)) return [];
  if (!fs.lstatSync(directory).isDirectory()) throw new Error(`任务目录不是目录: ${tasks}`);
  const out = [];
  const owners = new Map();
  for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    if (!entry.isDirectory()) continue;
    const task = `${tasks}/${entry.name}`;
    const manifestFile = path.join(directory, entry.name, 'manifest.json');
    if (!fs.existsSync(manifestFile)) continue;
    let manifest;
    try {
      manifest = readJson(manifestFile);
    } catch (error) {
      throw new Error(`任务清单损坏: ${task}: ${error.message}`);
    }
    if (!manifest || typeof manifest !== 'object') throw new Error(`任务清单损坏: ${task}`);
    if (!text(manifest.sourceRef)) throw new Error(`任务清单缺少 sourceRef: ${task}`);
    if (
      manifest.relatedRefs !== undefined
      && (
        !Array.isArray(manifest.relatedRefs) || manifest.relatedRefs.length === 0
        || !manifest.relatedRefs.every(text)
        || new Set(manifest.relatedRefs).size !== manifest.relatedRefs.length
      )
    ) {
      throw new Error(`任务清单 relatedRefs 非法: ${task}`);
    }
    const refs = [manifest.sourceRef, ...(manifest.relatedRefs ?? [])];
    const binding = { task, refs: [...new Set(refs)] };
    for (const ref of binding.refs) {
      const existing = owners.get(ref);
      if (existing && existing !== task) throw new Error(`任务引用绑定冲突: ${ref}: ${existing}, ${task}`);
      owners.set(ref, task);
    }
    out.push(binding);
  }
  return out;
}

export function routeEvents(events, bindings) {
  return events.map(event => {
    const bound = bindings.find(binding => event.refs.some(ref => binding.refs.includes(ref)));
    if (!event.actionable) {
      return { ...event, route: 'record', task: bound?.task ?? null, taskAction: null };
    }
    if (bound) {
      return {
        ...event, route: 'host', task: bound.task,
        taskAction: event.type === 'ci' ? 'inspect-ci-failure' : 'inspect-review-change',
      };
    }
    return { ...event, route: 'model', task: null, taskAction: 'triage-unbound-event' };
  });
}

function eventsDueForDispatch(events, now) {
  return events.filter(event => (
    event.claim === undefined || timestamp(event.claim.expiresAt) <= now.toISOString()
  ));
}

function readState(file, repo) {
  if (!fs.existsSync(file)) return null;
  if (fs.lstatSync(file).isSymbolicLink()) throw new Error('事件状态不能是符号链接');
  const state = readJson(file);
  const pendingEvents = state?.pendingEvents ?? [];
  const handled = state?.handled ?? [];
  if (
    state?.version !== VERSION || state.repo !== repo
    || !Array.isArray(state.seenIds) || !state.seenIds.every(text)
    || !Array.isArray(pendingEvents)
    || !pendingEvents.every(event => (
      event && text(event.id) && event.actionable === true && ['host', 'model'].includes(event.route)
      && (event.claimRequired === undefined || typeof event.claimRequired === 'boolean')
      && (
        event.claim === undefined
        || (
          text(event.claim.token) && timestamp(event.claim.claimedAt)
          && timestamp(event.claim.expiresAt)
          && Date.parse(event.claim.expiresAt) > Date.parse(event.claim.claimedAt)
        )
      )
    ))
    || new Set(pendingEvents.map(event => event.id)).size !== pendingEvents.length
    || !Array.isArray(handled)
    || !handled.every(item => item && text(item.eventId) && text(item.outcome) && timestamp(item.ackedAt))
    || new Set(handled.map(item => item.eventId)).size !== handled.length
  ) {
    throw new Error('事件状态损坏或仓库不匹配');
  }
  return { ...state, pendingEvents, handled };
}

function assertStateDirectory(root, relative) {
  const normalized = String(relative).replaceAll('\\', '/');
  if (path.posix.isAbsolute(normalized) || normalized.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error(`非法状态目录: ${relative}`);
  }
  if (!normalized.startsWith('.agents/')) throw new Error('状态目录必须位于 .agents/ 子目录');
  const absolute = path.resolve(root, normalized);
  if (!inside(root, absolute)) throw new Error('状态目录越出仓库');
  let ancestor = absolute;
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  for (let current = ancestor; current !== root; current = path.dirname(current)) {
    if (fs.lstatSync(current).isSymbolicLink()) throw new Error(`不支持状态目录符号链接: ${relative}`);
  }
  const real = fs.realpathSync(ancestor);
  if (!inside(root, real)) throw new Error('状态目录祖先越出仓库');
  return { relative: normalized, absolute };
}

function readRepository(repo, run) {
  const requested = text(repo) ? repo : null;
  const result = run(requested ? ['repo', 'view', requested, '--json', 'nameWithOwner'] : ['repo', 'view', '--json', 'nameWithOwner']);
  const resolved = result?.nameWithOwner;
  if (!text(resolved) || (requested && resolved !== requested)) throw new Error('仓库与宿主认证范围不匹配');
  return resolved;
}

function observe(repo, limit, since, run) {
  const runs = run(['run', 'list', '--repo', repo, '--limit', String(limit + 1), '--json', 'databaseId,attempt,workflowName,status,conclusion,event,headBranch,headSha,updatedAt,url']);
  const pulls = run(['pr', 'list', '--repo', repo, '--state', 'all', '--limit', String(limit + 1), '--json', 'number,state,headRefName,headRefOid,updatedAt,url,reviews']);
  if (Array.isArray(runs) && runs.length > limit) throw new Error(`workflow run 超过观察上限 ${limit}，未推进状态`);
  if (Array.isArray(pulls) && pulls.length > limit) throw new Error(`审查事件超过观察上限 ${limit}，未推进状态`);
  return [...normalizeRuns(runs, repo, since), ...normalizeReviews(pulls, repo, since)]
    .sort((a, b) => a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function poll(options, { run = runGh, now = new Date() } = {}) {
  const root = fs.realpathSync(path.resolve(options.root));
  const stateDir = assertStateDirectory(root, options.stateDir ?? DEFAULT_STATE_DIR);
  const repo = readRepository(options.repo, run);
  const since = new Date(now.getTime() - options.sinceHours * 60 * 60 * 1000).toISOString();
  const dryRun = options.dryRun === true;
  if (!dryRun) fs.mkdirSync(stateDir.absolute, { recursive: true });
  const lock = path.join(stateDir.absolute, 'poll.lock');
  let handle;
  const stateFile = path.join(stateDir.absolute, 'state.json');
  const latestFile = path.join(stateDir.absolute, 'latest.json');
  const ledgerFile = path.join(stateDir.absolute, 'events.jsonl');
  const outcomesFile = path.join(stateDir.absolute, 'outcomes.jsonl');
  try {
    if (!dryRun) handle = acquireLock(lock, now);
    if (!dryRun) {
      assertRegularStateFile(latestFile);
      assertRegularStateFile(ledgerFile);
      assertRegularStateFile(outcomesFile);
    }
    const previous = readState(stateFile, repo);
    const observed = observe(repo, options.limit, since, run);
    const bindings = loadTaskBindings(root, options.tasks);
    const routed = routeEvents(observed, bindings);
    const seen = new Set(previous?.seenIds ?? []);
    const known = new Set([
      ...seen,
      ...(previous?.pendingEvents ?? []).map(event => event.id),
      ...(previous?.handled ?? []).map(item => item.eventId),
    ]);
    const candidates = previous
      ? routed.filter(event => {
        if (known.has(event.id)) return false;
        return !(event.type === 'ci' && event.subject.attempt === 1 && known.has(event.legacyId));
      })
      : [];
    const bootstrap = previous === null;
    const pendingEvents = previous ? [...previous.pendingEvents] : [];
    for (const event of candidates.filter(item => item.actionable)) {
      if (!pendingEvents.some(item => item.id === event.id)) {
        pendingEvents.push({ ...event, claimRequired: true });
      }
    }
    const dispatchEvents = eventsDueForDispatch(pendingEvents, now);
    const output = {
      version: VERSION, generatedAt: now.toISOString(), repo, bootstrap,
      window: { since, hours: options.sinceHours },
      observed: observed.length,
      newCount: candidates.length,
      pendingCount: pendingEvents.length,
      actionableCount: dispatchEvents.length,
      events: dispatchEvents,
      newEvents: candidates,
    };
    if (!dryRun) {
      const nextSeen = [...new Set([...seen, ...observed.map(event => event.id)])];
      const ledgerIds = new Set(readJsonLines(ledgerFile).map(item => item.id));
      const ledgerCandidates = candidates.filter(event => !ledgerIds.has(event.id));
      if (ledgerCandidates.length) {
        assertRegularStateFile(ledgerFile);
        fs.appendFileSync(ledgerFile, ledgerCandidates.map(event => JSON.stringify(event)).join('\n') + '\n');
      }
      const nextState = {
        version: VERSION, repo, initializedAt: previous?.initializedAt ?? now.toISOString(),
        lastPollAt: now.toISOString(), seenIds: nextSeen, pendingEvents,
        handled: previous?.handled ?? [],
      };
      writeJson(stateFile, nextState);
      writeJsonLines(outcomesFile, nextState.handled);
      writeJson(latestFile, output);
    }
    return output;
  } finally {
    if (handle !== undefined) releaseLock(lock, handle);
  }
}

export function claim(options, { now = new Date() } = {}) {
  const root = fs.realpathSync(path.resolve(options.root));
  const stateDir = assertStateDirectory(root, options.stateDir ?? DEFAULT_STATE_DIR);
  if (!text(options.eventId)) throw new Error('事件 ID 非法');
  const leaseMinutes = options.leaseMinutes ?? DEFAULT_CLAIM_MINUTES;
  if (!Number.isSafeInteger(leaseMinutes) || leaseMinutes < 1 || leaseMinutes > 1440) {
    throw new Error('--lease-minutes 必须为 1..1440');
  }
  fs.mkdirSync(stateDir.absolute, { recursive: true });
  const lock = path.join(stateDir.absolute, 'poll.lock');
  const stateFile = path.join(stateDir.absolute, 'state.json');
  let handle;
  try {
    handle = acquireLock(lock, now);
    const previous = readState(stateFile, options.repo);
    if (previous === null) throw new Error('事件状态尚未初始化');
    if (previous.handled.some(item => item.eventId === options.eventId)) {
      return {
        version: VERSION, eventId: options.eventId, claimed: false,
        alreadyHandled: true, pendingCount: previous.pendingEvents.length,
      };
    }
    const event = previous.pendingEvents.find(item => item.id === options.eventId);
    if (!event) throw new Error(`事件不在待处理队列: ${options.eventId}`);
    if (event.claim && timestamp(event.claim.expiresAt) > now.toISOString()) {
      return {
        version: VERSION, eventId: options.eventId, claimed: false,
        claimActive: true, expiresAt: event.claim.expiresAt,
        pendingCount: previous.pendingEvents.length,
      };
    }
    const current = {
      token: randomUUID(),
      claimedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + leaseMinutes * 60 * 1000).toISOString(),
    };
    const pendingEvents = previous.pendingEvents.map(item => item.id === options.eventId
      ? { ...item, claim: current }
      : item);
    writeJson(stateFile, {
      ...previous, lastClaimAt: now.toISOString(), pendingEvents,
    });
    return {
      version: VERSION, eventId: options.eventId, claimed: true,
      alreadyHandled: false, claimToken: current.token,
      claimedAt: current.claimedAt, expiresAt: current.expiresAt,
      pendingCount: pendingEvents.length,
    };
  } finally {
    if (handle !== undefined) releaseLock(lock, handle);
  }
}

export function acknowledge(options, { now = new Date() } = {}) {
  const root = fs.realpathSync(path.resolve(options.root));
  const stateDir = assertStateDirectory(root, options.stateDir ?? DEFAULT_STATE_DIR);
  if (!text(options.eventId)) throw new Error('事件 ID 非法');
  if (!text(options.outcome)) throw new Error('确认结果非法');
  fs.mkdirSync(stateDir.absolute, { recursive: true });
  const lock = path.join(stateDir.absolute, 'poll.lock');
  const stateFile = path.join(stateDir.absolute, 'state.json');
  const latestFile = path.join(stateDir.absolute, 'latest.json');
  const outcomesFile = path.join(stateDir.absolute, 'outcomes.jsonl');
  let handle;
  try {
    handle = acquireLock(lock, now);
    assertRegularStateFile(latestFile);
    assertRegularStateFile(outcomesFile);
    const previous = readState(stateFile, options.repo);
    if (previous === null) throw new Error('事件状态尚未初始化');
    const latest = fs.existsSync(latestFile) ? readJson(latestFile) : null;
    const alreadyHandled = previous.handled.find(item => item.eventId === options.eventId);
    if (alreadyHandled) {
      writeJsonLines(outcomesFile, previous.handled);
      if (latest) {
        const dispatchEvents = eventsDueForDispatch(previous.pendingEvents, now);
        writeJson(latestFile, {
          ...latest, pendingCount: previous.pendingEvents.length,
          actionableCount: dispatchEvents.length, events: dispatchEvents,
        });
      }
      return {
        version: VERSION, eventId: options.eventId, acknowledged: false,
        alreadyHandled: true, pendingCount: previous.pendingEvents.length,
      };
    }
    const pendingEvent = previous.pendingEvents.find(event => event.id === options.eventId);
    if (!pendingEvent) {
      throw new Error(`事件不在待处理队列: ${options.eventId}`);
    }
    if (pendingEvent.claimRequired && !pendingEvent.claim) {
      throw new Error('事件必须先 claim');
    }
    if (pendingEvent.claim && pendingEvent.claim.token !== options.claimToken) {
      throw new Error('事件 claim token 不匹配');
    }
    const pendingEvents = previous.pendingEvents.filter(event => event.id !== options.eventId);
    const handled = [...previous.handled, {
      eventId: options.eventId, outcome: options.outcome, ackedAt: now.toISOString(),
    }];
    const nextState = {
      ...previous, lastAckAt: now.toISOString(), pendingEvents, handled,
    };
    writeJson(stateFile, nextState);
    writeJsonLines(outcomesFile, handled);
    if (latest) {
      const dispatchEvents = eventsDueForDispatch(pendingEvents, now);
      writeJson(latestFile, {
        ...latest, pendingCount: pendingEvents.length,
        actionableCount: dispatchEvents.length, events: dispatchEvents,
      });
    }
    return {
      version: VERSION, eventId: options.eventId, acknowledged: true,
      alreadyHandled: false, pendingCount: pendingEvents.length,
    };
  } finally {
    if (handle !== undefined) releaseLock(lock, handle);
  }
}

function parse(argv) {
  if (argv[0] === '--help' || argv[0] === '-h') return { help: true };
  const command = argv[0];
  if (!['poll', 'claim', 'ack'].includes(command)) throw new Error('命令须为 poll、claim 或 ack');
  const valued = command === 'poll'
    ? new Set(['--root', '--repo', '--state-dir', '--tasks', '--limit', '--since-hours'])
    : command === 'claim'
      ? new Set(['--root', '--repo', '--state-dir', '--event', '--lease-minutes'])
      : new Set(['--root', '--repo', '--state-dir', '--event', '--outcome', '--claim']);
  const flags = command === 'poll' ? new Set(['--dry-run', '--exit-new']) : new Set();
  const values = {};
  let dryRun = false;
  let exitNew = false;
  for (let index = 1; index < argv.length; index++) {
    const key = argv[index];
    if (flags.has(key)) {
      if (key === '--dry-run') dryRun = true;
      else exitNew = true;
      continue;
    }
    if (!valued.has(key) || values[key] !== undefined || argv[index + 1] === undefined) throw new Error(`参数未知、重复或缺值: ${key}`);
    values[key] = argv[++index];
  }
  if (command === 'ack') {
    for (const required of ['--repo', '--event', '--outcome']) {
      if (values[required] === undefined) throw new Error(`缺少参数: ${required}`);
    }
    return {
      help: false, command, exitNew: false,
      options: {
        root: values['--root'] ?? process.cwd(),
        repo: values['--repo'],
        stateDir: values['--state-dir'] ?? DEFAULT_STATE_DIR,
        eventId: values['--event'],
        outcome: values['--outcome'],
        claimToken: values['--claim'],
      },
    };
  }
  if (command === 'claim') {
    for (const required of ['--repo', '--event']) {
      if (values[required] === undefined) throw new Error(`缺少参数: ${required}`);
    }
    const leaseMinutes = values['--lease-minutes'] === undefined ? DEFAULT_CLAIM_MINUTES : Number(values['--lease-minutes']);
    if (!Number.isSafeInteger(leaseMinutes) || leaseMinutes < 1 || leaseMinutes > 1440) {
      throw new Error('--lease-minutes 必须为 1..1440');
    }
    return {
      help: false, command, exitNew: false,
      options: {
        root: values['--root'] ?? process.cwd(),
        repo: values['--repo'],
        stateDir: values['--state-dir'] ?? DEFAULT_STATE_DIR,
        eventId: values['--event'],
        leaseMinutes,
      },
    };
  }
  const limit = values['--limit'] === undefined ? DEFAULT_LIMIT : Number(values['--limit']);
  const sinceHours = values['--since-hours'] === undefined ? DEFAULT_SINCE_HOURS : Number(values['--since-hours']);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new Error('--limit 必须为 1..1000');
  if (!Number.isSafeInteger(sinceHours) || sinceHours < 1 || sinceHours > 8760) throw new Error('--since-hours 必须为 1..8760');
  return {
    help: false, command, dryRun, exitNew,
    options: {
      root: values['--root'] ?? process.cwd(),
      repo: values['--repo'],
      stateDir: values['--state-dir'] ?? DEFAULT_STATE_DIR,
      tasks: values['--tasks'] ?? DEFAULT_TASKS,
      limit, sinceHours, dryRun,
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const parsed = parse(process.argv.slice(2));
    if (parsed.help) {
      process.stdout.write([
        '用法:',
        '  node scripts/task-events.mjs poll --root <repo> --repo <owner/name> [--state-dir .agents/task-events] [--tasks .scratch/tasks] [--limit 100] [--since-hours 72] [--dry-run] [--exit-new]',
        '  node scripts/task-events.mjs claim --root <repo> --repo <owner/name> --event <id> [--lease-minutes 360] [--state-dir .agents/task-events]',
        '  node scripts/task-events.mjs ack --root <repo> --repo <owner/name> --event <id> --outcome <text> [--claim <token>] [--state-dir .agents/task-events]',
        '',
      ].join('\n'));
    } else if (parsed.command === 'poll') {
      const result = poll(parsed.options);
      process.stdout.write(`${JSON.stringify(result)}\n`);
      if (parsed.exitNew) process.exitCode = result.actionableCount > 0 ? 0 : 1;
    } else if (parsed.command === 'claim') {
      const result = claim(parsed.options);
      process.stdout.write(`${JSON.stringify(result)}\n`);
      process.exitCode = result.claimed ? 0 : 1;
    } else {
      const result = acknowledge(parsed.options);
      process.stdout.write(`${JSON.stringify(result)}\n`);
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  }
}
