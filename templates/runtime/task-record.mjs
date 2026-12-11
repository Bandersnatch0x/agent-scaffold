#!/usr/bin/env node
// scaffold-stamp: agent-scaffold/templates/runtime/task-record.mjs@041f11c+dirty
// 本仓自加：普通任务的内容记录与同步执行，不授予权限或认证宿主。
import * as fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';

const hash = (value) => createHash('sha256').update(value).digest('hex');
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
const digest = value => hash(JSON.stringify(canonical(value)));
const same = (a, b) => digest(a) === digest(b);
const text = value => typeof value === 'string' && value.trim().length > 0;
function requireThat(condition, message) { if (!condition) throw new Error(message); }
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
function exists(file) { try { fs.lstatSync(file); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } }
function writeOnce(file, value) {
  let fd;
  try {
    fd = fs.openSync(file, 'wx');
    fs.writeFileSync(fd, typeof value === 'string' || Buffer.isBuffer(value) ? value : `${JSON.stringify(value, null, 2)}\n`);
    fs.fsyncSync(fd);
  } catch (error) {
    throw Object.assign(new Error(`reconcile: 无法发布 ${file}: ${error.message}`), { reconcile: true });
  } finally { if (fd !== undefined) fs.closeSync(fd); }
}
function git(root, args, allowed = [0], input) {
  const result = spawnSync('git', ['-C', root, ...args], { input, encoding: 'utf8', timeout: 10000, maxBuffer: 32 * 1024 * 1024 });
  requireThat(!result.error && allowed.includes(result.status), `git 失败: ${result.error?.message ?? result.stderr}`);
  return result;
}
function validateRecordDirectory(ctx) {
  const paths = [`${ctx.task}/`, `${ctx.task}/manifest.json`, `${ctx.task}/lock`, ...['started.json', 'packet.json', 'stdout.log', 'stderr.log', 'receipt.raw', 'receipt.json', 'execution.json', 'finished.json'].map(name => `${ctx.task}/attempts/00000001-00000000-0000-0000-0000-000000000000/${name}`)];
  const ignored = git(ctx.root, ['check-ignore', '--no-index', '-z', '--stdin'], [0, 1], `${paths.join('\0')}\0`).stdout.split('\0');
  requireThat(paths.every(name => ignored.includes(name)), '整个任务目录及内部记录必须被忽略');
  requireThat(!git(ctx.root, ['ls-files', '-z', '--', ctx.task]).stdout, '任务记录目录不得包含已跟踪文件');
}
const beneath = (parent, child) => {
  if (process.platform === 'win32') { parent = parent.toLowerCase(); child = child.toLowerCase(); }
  return child === parent || child.startsWith(`${parent}/`);
};
function checkedPath(ctx, relative, { directory = false, record = false } = {}) {
  requireThat(text(relative) && !relative.includes('\\') && !relative.includes('\0') && !path.posix.isAbsolute(relative) && !path.win32.isAbsolute(relative), `非法相对路径: ${relative}`);
  requireThat(relative.split('/').every(part => part && part !== '.' && part !== '..' && !/[:*?]/.test(part) && (process.platform !== 'win32' || !/[. ]$/.test(part))), `非法路径片段: ${relative}`);
  requireThat(relative.split('/')[0].toLowerCase() !== '.git', '不能读取或写入仓库元数据');
  if (!record) requireThat(!beneath(ctx.task, relative) && !(directory && beneath(relative, ctx.task)), `记录目录不能充当输入、输出或写集: ${relative}`);
  const absolute = path.resolve(ctx.root, relative);
  let ancestor = absolute;
  while (!exists(ancestor)) ancestor = path.dirname(ancestor);
  const real = fs.realpathSync(ancestor);
  const suffix = path.relative(ctx.root, real);
  requireThat(suffix !== '..' && !suffix.startsWith(`..${path.sep}`) && !path.isAbsolute(suffix), `路径越出仓库: ${relative}`);
  for (let current = ancestor; current !== ctx.root; current = path.dirname(current)) {
    requireThat(!fs.lstatSync(current).isSymbolicLink(), `不支持符号链接祖先: ${relative}`);
  }
  if (exists(absolute)) {
    const stat = fs.lstatSync(absolute);
    requireThat(!stat.isSymbolicLink(), `不支持符号链接文件: ${relative}`);
    requireThat(directory ? stat.isDirectory() || stat.isFile() : stat.isFile(), `需要普通文件: ${relative}`);
  }
  return absolute;
}
function fileState(ctx, relative, record = false) {
  const absolute = checkedPath(ctx, relative, { record });
  if (!exists(absolute)) return { path: relative, missing: true };
  const content = fs.readFileSync(absolute);
  return { path: relative, bytes: content.length, digest: hash(content) };
}
const CAPABILITY_STATES = ['failed', 'unknown', 'blocked', 'not-run', 'passed'];
const sha256Text = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
function exactKeys(value, keys, label) {
  requireThat(value && typeof value === 'object' && !Array.isArray(value) && same(Object.keys(value).sort(), [...keys].sort()), `${label} 字段无效`);
}
function validateScope(host, target) {
  exactKeys(host, ['id', 'version'], 'host');
  exactKeys(target, ['id', 'revision'], 'target');
  requireThat([host.id, host.version, target.id, target.revision].every(text), 'host 与 target 必须非空');
}
function validateCapability(ctx, step) {
  const c = step.capability;
  exactKeys(c, ['id', 'host', 'target', 'recipe', 'observation'], 'capability');
  validateScope(c.host, c.target);
  requireThat(text(c.id) && ['verify', 'investigate'].includes(step.kind), '能力绑定只允许 verify 或 investigate');
  requireThat(step.inputs.includes(c.recipe) && step.outputs.includes(c.observation), 'recipe 必须属于 inputs，observation 必须属于 outputs');
  requireThat(!step.command || step.command.argv.includes(c.recipe), 'command.argv 必须包含 recipe');
  checkedPath(ctx, c.recipe); checkedPath(ctx, c.observation);
}
function validateExpected(value) {
  exactKeys(value, ['version', 'capabilityId', 'sourceRef', 'sourceDigest', 'host', 'target', 'recipeDigest'], 'expected');
  validateScope(value.host, value.target);
  requireThat(value.version === 1 && text(value.capabilityId) && text(value.sourceRef) && sha256Text(value.sourceDigest) && sha256Text(value.recipeDigest), 'expected 内容无效');
  return value;
}
function readObservation(ctx, step, attemptId) {
  const observation = readJson(checkedPath(ctx, step.capability.observation));
  exactKeys(observation, ['version', 'attemptId', 'capabilityId', 'host', 'target', 'checks'], 'observation');
  validateScope(observation.host, observation.target);
  requireThat(observation.version === 1 && observation.attemptId === attemptId && observation.capabilityId === step.capability.id
    && same(observation.host, step.capability.host) && same(observation.target, step.capability.target), '观测与本次 attempt 或能力作用域不匹配');
  const report = { outcome: observation.checks?.every(check => check.status === 'passed') ? 'passed' : 'failed', checks: observation.checks };
  const evidence = validateReport(ctx, step, report, true);
  return { report, evidence: [fileState(ctx, step.capability.observation), ...evidence] };
}

function validateManifest(ctx, manifest) {
  requireThat(manifest?.version === 1 && ['explore', 'workflow'].includes(manifest.mode), '清单 version 或 mode 无效');
  for (const key of ['id', 'goal', 'sourceRef']) requireThat(text(manifest[key]), `清单缺少 ${key}`);
  if (manifest.relatedRefs !== undefined) requireThat(Array.isArray(manifest.relatedRefs) && manifest.relatedRefs.length > 0 && manifest.relatedRefs.every(text) && new Set(manifest.relatedRefs).size === manifest.relatedRefs.length, 'relatedRefs 必须是非空且唯一的字符串数组');
  requireThat(Array.isArray(manifest.steps) && manifest.steps.length > 0, '清单至少需要一步');
  const previous = new Set();
  for (const step of manifest.steps) {
    requireThat(text(step.id) && !previous.has(step.id) && text(step.role), '步骤 id 重复或 role 无效');
    requireThat(['implement', 'verify', 'investigate'].includes(step.kind), '步骤 kind 无效');
    for (const key of ['dependsOn', 'inputs', 'outputs', 'writePaths']) {
      requireThat(Array.isArray(step[key]) && step[key].every(text) && new Set(step[key]).size === step[key].length, `步骤 ${key} 无效或重复`);
    }
    requireThat(step.dependsOn.every(id => previous.has(id)), '依赖只能指向前序步骤');
    for (const name of [...step.inputs, ...step.outputs]) checkedPath(ctx, name);
    for (const name of step.writePaths) checkedPath(ctx, name, { directory: true });
    requireThat(!step.inputs.some(name => step.outputs.includes(name)), '输入不能同时为输出');
    requireThat(step.kind === 'implement' || step.writePaths.every(name => step.outputs.includes(name)), '只读步骤写集只能包含明确输出');
    requireThat(Array.isArray(step.requirements) && step.requirements.length > 0 && step.requirements.every(item => text(item.id) && text(item.description)), 'requirements 必须非空有效');
    requireThat(new Set(step.requirements.map(item => item.id)).size === step.requirements.length, 'requirement id 重复');
    if (step.command !== undefined) {
      const command = step.command;
      requireThat(Array.isArray(command.argv) && command.argv.length > 0 && text(command.argv[0]) && command.argv.every(arg => typeof arg === 'string' && !arg.includes('\0')), 'command.argv 无效');
      requireThat(Number.isSafeInteger(command.timeoutMs) && command.timeoutMs > 0 && command.timeoutMs <= 2147483647, 'command.timeoutMs 无效');
      requireThat(command.env && typeof command.env === 'object' && !Array.isArray(command.env) && Object.entries(command.env).every(([key, value]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && typeof value === 'string' && !value.includes('\0')), 'command.env 无效');
    }
    if (step.capability !== undefined) validateCapability(ctx, step);
    previous.add(step.id);
  }
  return manifest;
}
function snapshot(ctx) {
  const names = new Set(git(ctx.root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).stdout.split('\0').filter(Boolean));
  for (const step of ctx.manifest.steps) for (const name of [...step.inputs, ...step.outputs]) names.add(name);
  const files = [...names].filter(name => !beneath(ctx.task, name)).sort().map(name => fileState(ctx, name));
  return { digest: digest(files), files };
}
const runtime = () => ({ node: process.version, platform: process.platform, arch: process.arch });
const environmentExcludedKeys = ['CODEX_TOOL_CALL_ID'];
const environmentDigest = () => digest(Object.fromEntries(Object.entries(process.env).filter(([key]) => !environmentExcludedKeys.includes(key))));
function withLock(ctx, fn) {
  const lock = checkedPath(ctx, `${ctx.task}/lock`, { record: true });
  requireThat(!exists(lock), 'reconcile: 存在遗留锁，确认旧写入已停止后人工处理');
  writeOnce(lock, { pid: process.pid, createdAt: new Date().toISOString() });
  let retain = false;
  try { return fn(); } catch (error) { retain = Boolean(error.reconcile); throw error; }
  finally { if (!retain) fs.unlinkSync(lock); }
}
function loadAttempts(ctx) {
  const base = checkedPath(ctx, `${ctx.task}/attempts`, { record: true, directory: true });
  if (!exists(base)) return [];
  return fs.readdirSync(base).sort().map(id => {
    requireThat(/^\d{8}-[0-9a-f-]{36}$/.test(id), `reconcile: 非法 attempt 目录 ${id}`);
    const read = name => {
      const file = checkedPath(ctx, `${ctx.task}/attempts/${id}/${name}.json`, { record: true });
      return exists(file) ? readJson(file) : null;
    };
    const started = read('started');
    const packet = read('packet');
    requireThat(started?.attemptId === id && packet?.attemptId === id, `reconcile: attempt 记录不完整 ${id}`);
    requireThat(text(started.stepId) && ['command', 'imported'].includes(started.source) && text(started.createdAt), `reconcile: started 记录损坏 ${id}`);
    requireThat(Array.isArray(started.before?.files) && digest(started.before.files) === started.before.digest && Array.isArray(started.inputs), `reconcile: 前像损坏 ${id}`);
    const { packetDigest, ...body } = packet;
    requireThat(digest(body) === packetDigest && started.packetDigest === packetDigest, `reconcile: packet 已变更 ${id}`);
    const finished = read('finished');
    requireThat(!finished || (finished.attemptId === id && finished.startedDigest === digest(started) && finished.packetDigest === packetDigest), `reconcile: finished 绑定损坏 ${id}`);
    requireThat(!finished || (['passed', 'failed', 'abandoned'].includes(finished.outcome)
      && (finished.outcome === 'abandoned' ? text(finished.reason) : Array.isArray(finished.reasons) && finished.reasons.every(text))
      && text(finished.finishedAt)
      && Array.isArray(finished.after?.files) && digest(finished.after.files) === finished.after.digest
      && Array.isArray(finished.outputs) && Array.isArray(finished.evidence)), `reconcile: 完成记录损坏 ${id}`);
    return { id, started, packet, finished, execution: read('execution'), receipt: read('receipt') };
  });
}
function currentFilesMatch(ctx, files) {
  return files.filter(file => !same(file, fileState(ctx, file.path, beneath(ctx.task, file.path)))).map(file => file.path);
}
function derive(ctx, attempts, compareCurrent = true) {
  const unfinished = attempts.filter(attempt => !attempt.finished);
  const latest = new Map();
  for (const attempt of attempts) latest.set(attempt.started.stepId, attempt);
  let previous = null;
  let prefixValid = true;
  const steps = ctx.manifest.steps.map(step => {
    const attempt = latest.get(step.id);
    const result = { id: step.id, status: 'pending' };
    if (!attempt) { prefixValid = false; return result; }
    result.attemptId = attempt.id;
    result.source = attempt.started.source;
    const { started, finished } = attempt;
    const reasons = [];
    if (!finished) result.status = 'unfinished';
    else if (finished.outcome !== 'passed') result.status = finished.outcome;
    else {
      if (!prefixValid) reasons.push('前序尚未有效完成');
      if (started.manifestDigest !== digest(ctx.manifest) || !same(started.runtime, runtime()) || started.environmentDigest !== environmentDigest()) reasons.push('清单、运行环境或配置已变化');
      if (previous && (started.previousAttemptId !== previous.id || started.before.digest !== previous.finished.after.digest)) reasons.push('前后像或前序 attempt 不连续');
      for (const id of step.dependsOn) if (started.dependencies[id] !== latest.get(id)?.id) reasons.push(`依赖 attempt 已变化: ${id}`);
      const changed = currentFilesMatch(ctx, [...started.inputs, ...finished.outputs, ...finished.evidence]);
      if (changed.length) reasons.push(`输入、输出或证据变化: ${changed.join(', ')}`);
      if (attempt.receipt) {
        const raw = fileState(ctx, `${ctx.task}/attempts/${attempt.id}/receipt.raw`, true);
        if (raw.digest !== attempt.receipt.rawDigest) reasons.push('回执副本已变化');
      }
      result.status = reasons.length ? 'stale' : 'passed';
      if (reasons.length) result.reasons = reasons;
    }
    prefixValid = prefixValid && result.status === 'passed';
    previous = attempt;
    return result;
  });
  const lastFinished = attempts.filter(attempt => attempt.finished?.outcome === 'passed').at(-1);
  if (compareCurrent && !unfinished.length && lastFinished && snapshot(ctx).digest !== lastFinished.finished.after.digest) {
    for (const result of steps) if (result.status === 'passed') { result.status = 'stale'; result.reasons = ['当前仓库与最新后像不一致，须从首步重做']; }
  }
  const locked = exists(checkedPath(ctx, `${ctx.task}/lock`, { record: true }));
  const reconcile = locked || unfinished.length > 0;
  const done = !reconcile && steps.every(step => step.status === 'passed');
  const nextStep = steps.find(step => step.status !== 'passed');
  return { done, reconcile, steps, next: reconcile ? { action: 'reconcile', reason: locked ? '存在记录锁' : '存在未闭合执行，核对后 finish 或 abandon' } : done ? { action: 'done' } : { action: ctx.manifest.steps.find(step => step.id === nextStep.id).command ? 'run' : 'start', stepId: nextStep.id } };
}
function start(ctx, stepId, source) {
  return withLock(ctx, () => {
    const attempts = loadAttempts(ctx);
    requireThat(attempts.every(attempt => attempt.finished), 'reconcile: 已有未闭合 attempt，禁止重放');
    const index = ctx.manifest.steps.findIndex(step => step.id === stepId);
    requireThat(index >= 0, '未知步骤');
    const step = ctx.manifest.steps[index];
    requireThat(source === 'command' ? Boolean(step.command) : !step.command, 'run 只执行声明命令，start 只用于无 command 步骤');
    if (source === 'command' && step.capability) requireThat(!exists(checkedPath(ctx, step.capability.observation)), 'observation 已存在，确认旧执行已停止后清理或选择新路径');
    const state = derive(ctx, attempts);
    requireThat(state.steps.slice(0, index).every(step => step.status === 'passed'), '所有前序必须当前有效');
    const before = snapshot(ctx);
    if (index) {
      const previous = attempts.find(attempt => attempt.id === state.steps[index - 1].attemptId);
      requireThat(before.digest === previous.finished.after.digest, '前像与前序后像不连续，须从首步重做');
    }
    const inputs = step.inputs.map(name => fileState(ctx, name));
    requireThat(inputs.every(file => !file.missing), '输入文件缺失');
    const previousFailure = attempts.filter(attempt => attempt.started.stepId === step.id && attempt.finished?.outcome === 'failed').at(-1);
    const sequence = attempts.length ? Number(attempts.at(-1).id.slice(0, 8)) + 1 : 1;
    requireThat(sequence <= 99999999, 'attempt 序号耗尽');
    const attemptId = `${String(sequence).padStart(8, '0')}-${randomUUID()}`;
    const dependencies = Object.fromEntries(step.dependsOn.map(id => [id, state.steps.find(item => item.id === id).attemptId]));
    const body = {
      goal: ctx.manifest.goal, sourceRef: ctx.manifest.sourceRef, attemptId,
      relatedRefs: ctx.manifest.relatedRefs ?? [],
      step: { id: step.id, role: step.role, kind: step.kind }, inputs,
      dependencies: step.dependsOn.map(id => {
        const attempt = attempts.find(item => item.id === dependencies[id]);
        return { stepId: id, attemptId: attempt.id, outputs: attempt.finished.outputs, evidence: attempt.finished.evidence };
      }),
      previousFailure: previousFailure ? { attemptId: previousFailure.id, outcome: previousFailure.finished.outcome, reasons: previousFailure.finished.reasons } : null,
      outputs: step.outputs, writePaths: step.writePaths, requirements: step.requirements,
      ...(step.capability ? { capability: step.capability } : {}),
    };
    const packetDigest = digest(body);
    const packet = { ...body, packetDigest };
    const started = { attemptId, stepId, source, ...(step.capability ? { capability: step.capability } : {}), packetDigest, manifestDigest: digest(ctx.manifest), runtime: runtime(), environmentDigest: environmentDigest(), environmentExcludedKeys, command: step.command ?? null, dependencies, previousAttemptId: index ? state.steps[index - 1].attemptId : null, inputs, before, createdAt: new Date().toISOString() };
    const folder = checkedPath(ctx, `${ctx.task}/attempts/${attemptId}`, { directory: true, record: true });
    fs.mkdirSync(folder, { recursive: true });
    writeOnce(path.join(folder, 'started.json'), started);
    writeOnce(path.join(folder, 'packet.json'), packet);
    return { attemptId, packetDigest, packet };
  });
}
function attemptFor(ctx, id) {
  const attempts = loadAttempts(ctx);
  const attempt = attempts.find(item => item.id === id);
  requireThat(attempt, '未知 attempt');
  requireThat(!attempt.finished, 'attempt 已闭合，不覆盖既有结果');
  return { attempts, attempt, step: ctx.manifest.steps.find(step => step.id === attempt.started.stepId) };
}
function validateReport(ctx, step, report, observation = false) {
  requireThat(report && ['passed', 'failed'].includes(report.outcome) && Array.isArray(report.checks), '完成报告无效');
  requireThat(report.checks.length === step.requirements.length && new Set(report.checks.map(check => check.id)).size === report.checks.length, 'checks 必须恰好覆盖 requirements');
  const evidence = new Map();
  for (const check of report.checks) {
    if (observation) exactKeys(check, ['id', 'status', 'evidence'], 'check');
    requireThat(step.requirements.some(item => item.id === check.id) && (observation ? CAPABILITY_STATES : ['passed', 'failed', 'unknown', 'not-run']).includes(check.status) && Array.isArray(check.evidence), 'check 无效或未知');
    requireThat(check.status !== 'passed' || check.evidence.length > 0, 'passed check 必须提供证据');
    for (const name of check.evidence) {
      const file = fileState(ctx, name);
      requireThat(!file.missing, `证据缺失: ${name}`);
      evidence.set(name, file);
    }
  }
  return [...evidence.values()];
}
function publishFinish(ctx, attemptId, report, commandEvidence = null) {
  return withLock(ctx, () => {
    const { attempts, attempt, step } = attemptFor(ctx, attemptId);
    requireThat(step, '原步骤已从清单移除');
    requireThat(commandEvidence ? attempt.started.source === 'command' : attempt.started.source === 'imported', '命令执行不能用外部报告替代');
    const evidence = commandEvidence ?? validateReport(ctx, step, report);
    if (attempt.receipt) for (const name of ['receipt.json', 'receipt.raw']) evidence.push(fileState(ctx, `${ctx.task}/attempts/${attemptId}/${name}`, true));
    const after = snapshot(ctx);
    const reasons = [];
    if (attempt.started.manifestDigest !== digest(ctx.manifest) || !same(attempt.started.runtime, runtime()) || attempt.started.environmentDigest !== environmentDigest()) reasons.push('清单或执行环境变化');
    const preceding = derive(ctx, attempts.filter(item => item.id !== attemptId), false);
    const index = ctx.manifest.steps.findIndex(item => item.id === step.id);
    if (!preceding.steps.slice(0, index).every(item => item.status === 'passed')) reasons.push('前序已失效');
    if (index && attempt.started.previousAttemptId !== preceding.steps[index - 1].attemptId) reasons.push('前序 attempt 已变化');
    if (index) {
      const previous = attempts.find(item => item.id === attempt.started.previousAttemptId);
      if (attempt.started.before.digest !== previous?.finished?.after?.digest) reasons.push('前像与前序后像不连续');
    }
    const changedInputs = currentFilesMatch(ctx, attempt.started.inputs);
    if (changedInputs.length) reasons.push(`只读输入变化: ${changedInputs.join(', ')}`);
    const beforeMap = new Map(attempt.started.before.files.map(file => [file.path, file]));
    const afterMap = new Map(after.files.map(file => [file.path, file]));
    for (const name of new Set([...beforeMap.keys(), ...afterMap.keys()])) {
      if (same(beforeMap.get(name) ?? { path: name, missing: true }, afterMap.get(name) ?? { path: name, missing: true })) continue;
      const allowed = step.kind === 'implement' ? step.writePaths.some(prefix => beneath(prefix, name)) : step.outputs.includes(name);
      if (!allowed || step.inputs.includes(name)) reasons.push(`越出允许写集: ${name}`);
    }
    const outputs = step.outputs.map(name => fileState(ctx, name));
    if (outputs.some(file => file.missing)) reasons.push('声明输出缺失');
    if (report.outcome !== 'passed' || report.checks.some(check => check.status !== 'passed')) reasons.push('检查未全部通过');
    const outcome = reasons.length ? 'failed' : 'passed';
    const finished = { attemptId, outcome, source: attempt.started.source, reasons, packetDigest: attempt.packet.packetDigest, startedDigest: digest(attempt.started), after, outputs, evidence, report, finishedAt: new Date().toISOString() };
    writeOnce(checkedPath(ctx, `${ctx.task}/attempts/${attemptId}/finished.json`, { record: true }), finished);
    return finished;
  });
}
const windowsMonitorSource = String.raw`'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const [reportPath, token] = process.argv.slice(2);
if (process.platform !== 'win32' || !path.isAbsolute(reportPath) || !/^[a-f0-9]{32}$/.test(token || '')) process.exit(2);
const folder = path.dirname(reportPath);
const eventFd = fs.openSync(path.join(folder, 'monitor-events.jsonl'), 'wx');
const moment = () => ({ utc: new Date().toISOString(), monotonicNs: process.hrtime.bigint().toString() });
const mark = (stage, detail = {}) => fs.writeSync(eventFd, JSON.stringify({ ...moment(), stage, token, pid: process.pid, ppid: process.ppid, detail }) + '\n');
const shape = file => {
  const data = fs.readFileSync(file);
  return { path: path.basename(file), bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') };
};
let child = null;
let config = null;
let timer = null;
let settleTimer = null;
let ownerLost = false;
let rootClosed = false;
let finished = false;
let reason = null;
let executionError = null;
let rootIdentity = null;
let taskkill = null;
let exitCode = null;
let signal = null;
function finish() {
  if (finished) return;
  finished = true;
  clearTimeout(timer);
  clearTimeout(settleTimer);
  mark('finish', { rootClosed, reason });
  const row = { version: 1, mechanism: 'node-monitor-taskkill', token, monitor: { pid: process.pid, ppid: process.ppid }, rootIdentity, exitCode, signal, error: executionError, timedOut: reason === 'timeout', ownerLost, cancellationReason: reason, taskkill, rootClosed, descendantsVerified: false, reconcile: reason !== null || ownerLost || !rootClosed, recordedAt: new Date().toISOString() };
  const fd = fs.openSync(reportPath, 'wx');
  try { fs.writeFileSync(fd, JSON.stringify(row)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.closeSync(eventFd);
  child?.unref();
  process.stdin.destroy();
}
function cancel(cause) {
  if (finished || reason) return;
  reason = cause;
  clearTimeout(timer);
  mark('cancel-requested', { cause, targetPid: child?.pid ?? null });
  if (!child?.pid || rootClosed || child.exitCode !== null || child.signalCode !== null) { finish(); return; }
  const stdoutPath = path.join(folder, 'taskkill.stdout.bin');
  const stderrPath = path.join(folder, 'taskkill.stderr.bin');
  const stdoutFd = fs.openSync(stdoutPath, 'wx');
  const stderrFd = fs.openSync(stderrPath, 'wx');
  const argv = [config.taskkillPath, '/PID', String(child.pid), '/T', '/F'];
  const before = moment();
  mark('taskkill-before', { argv, targetIdentity: rootIdentity });
  let result;
  try {
    result = spawnSync(argv[0], argv.slice(1), { shell: false, windowsHide: true, stdio: ['ignore', stdoutFd, stderrFd], timeout: 15000 });
  } finally { fs.closeSync(stdoutFd); fs.closeSync(stderrFd); }
  taskkill = { argv, targetIdentity: rootIdentity, before, after: moment(), pid: result.pid ?? null, exitCode: result.status, signal: result.signal, error: result.error ? { code: result.error.code ?? null, message: result.error.message } : null, stdout: shape(stdoutPath), stderr: shape(stderrPath), synchronousStartupHardDeadline: false };
  mark('taskkill-after', taskkill);
  settleTimer = setTimeout(finish, 10000);
}
function launch(value) {
  if (config || finished || ownerLost) return;
  const keys = ['token', 'argv', 'cwd', 'timeoutMs', 'taskkillPath'];
  if (!value || Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key)) || value.token !== token || !Array.isArray(value.argv) || !value.argv.length || !value.argv.every(x => typeof x === 'string' && !x.includes('\0')) || !path.isAbsolute(value.cwd) || !Number.isSafeInteger(value.timeoutMs) || value.timeoutMs < 1 || value.timeoutMs > 2147483647 || !path.isAbsolute(value.taskkillPath)) throw new Error('监护配置无效');
  config = value;
  timer = setTimeout(() => cancel('timeout'), config.timeoutMs);
  const before = moment();
  mark('spawn-before', { argv: config.argv, cwd: config.cwd, timeoutMs: config.timeoutMs });
  try { child = spawn(config.argv[0], config.argv.slice(1), { cwd: config.cwd, env: process.env, shell: false, windowsHide: true, stdio: ['ignore', 1, 2] }); }
  catch (error) { executionError = { code: error.code ?? null, message: error.message }; rootClosed = true; finish(); return; }
  rootIdentity = child.pid ? { pid: child.pid, ppid: process.pid, argv: config.argv, token, origin: 'this-monitor-spawn-only', spawnBefore: before, spawnReturned: moment() } : null;
  mark('spawn-return', rootIdentity);
  child.on('error', error => { executionError = { code: error.code ?? null, message: error.message }; });
  child.on('close', (code, sig) => { if (finished) return; rootClosed = true; exitCode = code; signal = sig; mark('root-close', { exitCode, signal }); finish(); });
}
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  if (finished) return;
  input += chunk;
  if (Buffer.byteLength(input) > 1024 * 1024) { executionError = { code: null, message: '监护配置过大' }; cancel('protocol-error'); return; }
  if (!input.includes('\n')) return;
  try { const line = input.slice(0, input.indexOf('\n')); input = ''; launch(JSON.parse(line)); }
  catch (error) { executionError = { code: error.code ?? null, message: error.message }; cancel('protocol-error'); }
});
process.stdin.on('end', () => { if (finished) return; ownerLost = true; mark('owner-eof'); cancel('owner-lost'); });
process.stdin.on('error', error => { if (finished) return; ownerLost = true; executionError = { code: error.code ?? null, message: error.message }; mark('owner-pipe-error'); cancel('owner-lost'); });
mark('monitor-ready');
process.stdin.resume();
`;
function runWindowsCommand(command, cwd, env, fds, reportPath, scriptPath) {
  fs.writeFileSync(scriptPath, windowsMonitorSource, { flag: 'wx' });
  const token = randomUUID().replaceAll('-', '');
  const taskkillPath = path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'taskkill.exe');
  return new Promise(resolve => {
    let child;
    let timer;
    let settled = false;
    const unknown = message => ({ exitCode: null, signal: null, error: { code: null, message }, timedOut: false, reconcile: true });
    const finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child?.stdin?.destroy();
      child?.unref();
      resolve(result);
    };
    try {
      child = spawn(process.execPath, [scriptPath, reportPath, token], { cwd, env, shell: false, windowsHide: true, detached: true, stdio: ['pipe', ...fds] });
    } catch (error) { finish(unknown(`独立监护启动错误: ${error.message}`)); return; }
    child.stdin.on('error', error => { if (!settled) finish(unknown(`独立监护管道错误: ${error.message}`)); });
    child.on('error', error => finish(unknown(`独立监护错误: ${error.message}`)));
    child.on('close', () => {
      if (settled) return;
      try {
        const report = readJson(reportPath);
        requireThat(report.version === 1 && report.mechanism === 'node-monitor-taskkill' && report.token === token && report.monitor?.pid === child.pid && report.monitor?.ppid === process.pid && typeof report.reconcile === 'boolean' && report.descendantsVerified === false, '监护报告绑定不一致');
        requireThat(report.exitCode === null || Number.isInteger(report.exitCode), '监护退出码无效');
        requireThat([null, 'timeout', 'owner-lost', 'protocol-error'].includes(report.cancellationReason) && report.reconcile === (report.cancellationReason !== null || report.ownerLost || !report.rootClosed) && report.timedOut === (report.cancellationReason === 'timeout'), '监护结算语义不一致');
        requireThat(report.reconcile || (report.rootClosed && !report.taskkill && !report.ownerLost), '取消异常不得按正常结果结算');
        requireThat(typeof report.timedOut === 'boolean' && typeof report.ownerLost === 'boolean' && typeof report.rootClosed === 'boolean', '监护状态无效');
        if (report.rootIdentity) requireThat(Number.isSafeInteger(report.rootIdentity.pid) && report.rootIdentity.pid > 0 && report.rootIdentity.ppid === child.pid && report.rootIdentity.token === token && report.rootIdentity.origin === 'this-monitor-spawn-only' && same(report.rootIdentity.argv, command.argv), '命令归属不一致');
        if (report.taskkill) {
          requireThat(report.rootIdentity && same(report.taskkill.argv, [taskkillPath, '/PID', String(report.rootIdentity.pid), '/T', '/F']) && same(report.taskkill.targetIdentity, report.rootIdentity), '取消目标不一致');
          for (const name of ['stdout', 'stderr']) {
            const info = report.taskkill[name];
            const expected = `taskkill.${name}.bin`;
            requireThat(info?.path === expected, '取消日志路径无效');
            const data = fs.readFileSync(path.join(path.dirname(reportPath), expected));
            requireThat(info.bytes === data.length && info.sha256 === hash(data), '取消日志摘要不一致');
          }
        }
        finish({ exitCode: report.exitCode, signal: report.signal, error: report.error, timedOut: report.timedOut, reconcile: report.reconcile, cancellation: report });
      } catch (error) { finish(unknown(`监护结果须对账: ${error.message}`)); }
    });
    timer = setTimeout(() => finish({ ...unknown('监护未在观察预算内结算，已关闭 owner 管道，停止状态须对账'), timedOut: true }), Math.min(command.timeoutMs + 30000, 2147483647));
    child.stdin.write(JSON.stringify({ token, argv: command.argv, cwd, timeoutMs: command.timeoutMs, taskkillPath }) + '\n');
  });
}

async function run(ctx, stepId) {
  const { attemptId } = start(ctx, stepId, 'command');
  const step = ctx.manifest.steps.find(step => step.id === stepId);
  const command = step.command;
  const logPaths = ['stdout.log', 'stderr.log'].map(name => `${ctx.task}/attempts/${attemptId}/${name}`);
  const fds = [];
  let result;
  const began = Date.now();
  try {
    for (const name of logPaths) fds.push(fs.openSync(checkedPath(ctx, name, { record: true }), 'wx'));
    if (process.platform === 'win32') {
      const folder = checkedPath(ctx, `${ctx.task}/attempts/${attemptId}`, { record: true, directory: true });
      result = await runWindowsCommand(command, ctx.root, { ...process.env, ...command.env, ...(step.capability ? { TASK_RECORD_ATTEMPT_ID: attemptId } : {}) }, fds, path.join(folder, 'cancellation.json'), path.join(folder, 'monitor.cjs'));
    } else {
    result = await new Promise(resolve => {
      let timedOut = false;
      let executionError = null;
      let child;
      try { child = spawn(command.argv[0], command.argv.slice(1), { cwd: ctx.root, env: { ...process.env, ...command.env, ...(step.capability ? { TASK_RECORD_ATTEMPT_ID: attemptId } : {}) }, shell: false, windowsHide: true, stdio: ['ignore', ...fds] }); }
      catch (error) { resolve({ exitCode: null, signal: null, error: { code: error.code ?? null, message: error.message }, timedOut: false }); return; }
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
        child.unref();
        resolve({ exitCode: null, signal: null, error: executionError, timedOut });
      }, command.timeoutMs);
      child.on('error', error => { executionError = { code: error.code ?? null, message: error.message }; });
      child.on('close', (exitCode, signal) => { clearTimeout(timer); resolve({ exitCode, signal, error: executionError, timedOut }); });
    });
    }
  } finally { for (const fd of fds) fs.closeSync(fd); }
  const logs = logPaths.map(name => fileState(ctx, name, true));
  const execution = { attemptId, command, runtime: runtime(), environmentDigest: environmentDigest(), environmentExcludedKeys, ...result, durationMs: Date.now() - began, logs };
  withLock(ctx, () => writeOnce(checkedPath(ctx, `${ctx.task}/attempts/${attemptId}/execution.json`, { record: true }), execution));
  if (result.timedOut || result.reconcile) return { attemptId, outcome: 'unknown', reconcile: true, execution };
  const passed = result.exitCode === 0 && !result.signal && !result.error && logs.every(file => !file.missing);
  let report = { outcome: passed ? 'passed' : 'failed', checks: step.requirements.map(item => ({ id: item.id, status: passed ? 'passed' : 'failed', evidence: logPaths })) };
  let observedEvidence = [];
  if (step.capability) {
    try {
      const observed = readObservation(ctx, step, attemptId);
      report = { ...observed.report, outcome: passed ? observed.report.outcome : 'failed' };
      observedEvidence = observed.evidence;
    } catch (error) {
      report = { outcome: 'failed', checks: step.requirements.map(item => ({ id: item.id, status: 'unknown', evidence: [] })), observationError: error.message };
      const observation = fileState(ctx, step.capability.observation);
      if (!observation.missing) observedEvidence = [observation];
    }
  }
  ctx.manifest = validateManifest(ctx, readJson(checkedPath(ctx, `${ctx.task}/manifest.json`, { record: true })));
  return { ...publishFinish(ctx, attemptId, report, [...logs, fileState(ctx, `${ctx.task}/attempts/${attemptId}/execution.json`, true), ...observedEvidence]), execution };
}
function receipt(ctx, id, input) {
  return withLock(ctx, () => {
    const { attempt } = attemptFor(ctx, id);
    requireThat(Object.keys(input).every(key => ['host', 'instanceId', 'attemptId', 'packetDigest', 'receiptPath'].includes(key)), '回执不接受自报认证或未知字段');
    requireThat(text(input.host) && text(input.instanceId) && input.attemptId === id && input.packetDigest === attempt.packet.packetDigest, '回执与 attempt 或 packet 不匹配');
    const raw = fs.readFileSync(checkedPath(ctx, input.receiptPath));
    const record = { ...input, trust: 'local-reference', rawDigest: hash(raw) };
    const base = `${ctx.task}/attempts/${id}`;
    requireThat(!exists(checkedPath(ctx, `${base}/receipt.json`, { record: true })), '回执已存在');
    writeOnce(checkedPath(ctx, `${base}/receipt.raw`, { record: true }), raw);
    writeOnce(checkedPath(ctx, `${base}/receipt.json`, { record: true }), record);
    return record;
  });
}
function abandon(ctx, id, reason) {
  requireThat(text(reason), 'abandon 必须说明已核对执行停止的原因');
  return withLock(ctx, () => {
    const { attempt } = attemptFor(ctx, id);
    const finished = { attemptId: id, outcome: 'abandoned', reason, packetDigest: attempt.packet.packetDigest, startedDigest: digest(attempt.started), after: snapshot(ctx), outputs: [], evidence: [], finishedAt: new Date().toISOString() };
    writeOnce(checkedPath(ctx, `${ctx.task}/attempts/${id}/finished.json`, { record: true }), finished);
    return finished;
  });
}
const reconcileStatus = error => ({ done: false, reconcile: true, steps: [], next: { action: 'reconcile', reason: error.message } });
function readStatusDetailed(ctx) {
  checkedPath(ctx, ctx.task, { record: true, directory: true });
  try {
    validateRecordDirectory(ctx);
    const manifestPath = checkedPath(ctx, `${ctx.task}/manifest.json`, { record: true });
    ctx.manifest = validateManifest(ctx, readJson(manifestPath));
    const attempts = loadAttempts(ctx);
    return { status: derive(ctx, attempts), attempts };
  } catch (error) { return { status: reconcileStatus(error), attempts: null }; }
}
function readStatus(ctx) {
  return readStatusDetailed(ctx).status;
}
function capabilityReadMark(ctx) {
  const base = `${ctx.task}/attempts`;
  const directory = checkedPath(ctx, base, { record: true, directory: true });
  const ids = exists(directory) ? fs.readdirSync(directory).sort() : [];
  const names = [`${ctx.task}/manifest.json`, `${ctx.task}/lock`, ...ids.flatMap(id => ['started.json', 'packet.json', 'finished.json', 'execution.json', 'receipt.json', 'receipt.raw', 'stdout.log', 'stderr.log'].map(name => `${base}/${id}/${name}`))];
  return digest({ ids, files: names.map(name => fileState(ctx, name, true)) });
}
function capabilityView(ctx, stepId, expected, detail) {
  const step = ctx.manifest?.steps.find(item => item.id === stepId);
  const attempt = detail.attempts?.filter(item => item.started.stepId === stepId).at(-1);
  const { started, finished, execution } = attempt ?? {};
  const binding = started?.capability ?? null;
  const view = {
    runtime: 'unknown', reasons: [], task: ctx.task, stepId, capabilityId: binding?.id ?? step?.capability?.id ?? null,
    attemptId: attempt?.id ?? null, source: started?.source ?? null, binding,
    createdAt: started?.createdAt ?? null, finishedAt: finished?.finishedAt ?? null,
    sourceRef: attempt?.packet.sourceRef ?? null, sourceDigest: finished?.after.digest ?? null,
    recipeDigest: started?.inputs.find(file => file.path === binding?.recipe)?.digest ?? null,
    evidence: finished?.evidence ?? [], checks: [],
  };
  const result = (state, reason) => ({ ...view, runtime: state, reasons: reason ? [reason] : [] });
  if (detail.status.reconcile) return result('unknown', detail.status.next.reason);
  if (!attempt) return result('not-run', '尚无 attempt');
  const state = detail.status.steps.find(item => item.id === stepId);
  if (state?.status === 'stale') return result('unknown', '当前内容、输入、输出或证据已失效');
  if (!binding || !step?.capability || started.source !== 'command' || finished?.outcome === 'abandoned') return result('blocked', '缺少命令能力绑定、仅为 imported/local-reference 或已放弃');
  if (!finished) return result('unknown', 'attempt 未闭合');
  if (started.manifestDigest !== digest(ctx.manifest) || !same(started.runtime, runtime()) || started.environmentDigest !== environmentDigest()
    || !same(binding, step.capability)) return result('unknown', '清单、运行环境或能力绑定已变化');
  const changed = currentFilesMatch(ctx, [...started.inputs, ...finished.outputs, ...finished.evidence]);
  if (changed.length || snapshot(ctx).digest !== finished.after.digest) return result('unknown', '当前内容、输入、输出或证据已失效');
  if (!same({ version: 1, capabilityId: binding.id, sourceRef: view.sourceRef, sourceDigest: view.sourceDigest, host: binding.host, target: binding.target, recipeDigest: view.recipeDigest }, expected)) return result('blocked', '能力请求作用域不匹配');
  const base = `${ctx.task}/attempts/${attempt.id}`;
  const required = [`${base}/stdout.log`, `${base}/stderr.log`, `${base}/execution.json`];
  if (!execution || execution.attemptId !== attempt.id || !same(execution.command, started.command) || !same(execution.runtime, started.runtime)
    || execution.environmentDigest !== started.environmentDigest || required.some(name => !finished.evidence.some(file => file.path === name && sha256Text(file.digest)))) return result('unknown', '命令执行或受保护证据不完整');
  if (execution.timedOut || execution.signal || execution.error || !Number.isInteger(execution.exitCode)) return result('unknown', '命令执行无法确认');
  const boundaryReasons = finished.reasons.filter(reason => !['检查未全部通过', '声明输出缺失'].includes(reason));
  if (boundaryReasons.length) return result('unknown', '运行边界或连续链未通过');
  let observed;
  try { observed = readObservation(ctx, step, attempt.id); }
  catch (error) {
    if (execution.exitCode !== 0) return result('failed', '命令非零退出');
    return result('unknown', `能力观测无效: ${error.message}`);
  }
  if (!same(observed.report.checks, finished.report?.checks) || observed.evidence.some(file => !finished.evidence.some(saved => same(saved, file)))) return result('unknown', '观测或逐项证据未受完成记录保护');
  view.checks = observed.report.checks;
  if (execution.exitCode !== 0) return result('failed', '命令非零退出');
  const aggregate = CAPABILITY_STATES.find(value => observed.report.checks.some(check => check.status === value));
  if (aggregate !== 'passed') return result(aggregate, '按逐项观测保守汇总');
  return state?.status === 'passed' && finished.outcome === 'passed' ? result('passed') : result('unknown', '步骤当前未有效通过');
}
function capability(ctx, stepId, expected) {
  checkedPath(ctx, ctx.task, { record: true, directory: true });
  let view = { runtime: 'unknown', reasons: [], task: ctx.task, stepId, capabilityId: null, attemptId: null, source: null, binding: null, createdAt: null, finishedAt: null, sourceRef: null, sourceDigest: null, recipeDigest: null, evidence: [], checks: [] };
  try {
    const before = capabilityReadMark(ctx);
    const first = readStatusDetailed(ctx);
    if (first.attempts && !ctx.manifest.steps.some(step => step.id === stepId)) throw Object.assign(new Error('未知步骤'), { argument: true });
    view = capabilityView(ctx, stepId, expected, first);
    const second = readStatusDetailed(ctx);
    const verified = capabilityView(ctx, stepId, expected, second);
    if (before !== capabilityReadMark(ctx) || !same(view, verified)) return { ...view, runtime: 'unknown', reasons: ['查询期间记录、attempt 集合或当前内容发生变化'] };
    return view;
  } catch (error) {
    if (error.argument) throw error;
    return { ...view, runtime: 'unknown', reasons: [error.message] };
  }
}

function diagnoseAttempts(attempts, status) {
  const passed = attempts.filter(attempt => attempt.finished?.outcome === 'passed').at(-1);
  const passedStep = passed && status.steps.find(step => step.id === passed.started.stepId && step.attemptId === passed.id);
  const failed = attempts.filter(attempt => attempt.finished?.outcome === 'failed');
  const reasons = new Map();
  for (const attempt of failed) {
    for (const reason of new Set(Array.isArray(attempt.finished.reasons) ? attempt.finished.reasons : [])) {
      const item = reasons.get(reason) ?? { reason, count: 0, stepIds: [], attemptIds: [] };
      item.count++;
      if (!item.stepIds.includes(attempt.started.stepId)) item.stepIds.push(attempt.started.stepId);
      item.attemptIds.push(attempt.id);
      reasons.set(reason, item);
    }
  }
  const latest = failed.at(-1);
  return {
    lastValidEvidence: passed ? {
      stepId: passed.started.stepId, attemptId: passed.id, validNow: passedStep?.status === 'passed',
      outputs: passed.finished.outputs, evidence: passed.finished.evidence, finishedAt: passed.finished.finishedAt,
    } : null,
    failures: {
      count: failed.length,
      latest: latest ? {
        stepId: latest.started.stepId, attemptId: latest.id,
        reasons: Array.isArray(latest.finished.reasons) ? latest.finished.reasons : [], finishedAt: latest.finished.finishedAt,
      } : null,
      repeatedReasons: [...reasons.values()].filter(item => item.count >= 2)
        .sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : 0)),
    },
    unfinishedAttempts: attempts.filter(attempt => !attempt.finished).map(attempt => ({
      stepId: attempt.started.stepId, attemptId: attempt.id, source: attempt.started.source, createdAt: attempt.started.createdAt,
    })),
  };
}
function listTaskRows(root, tasks, read, onError) {
  const parent = { root, task: tasks };
  const directory = checkedPath(parent, tasks, { record: true, directory: true });
  requireThat(fs.lstatSync(directory).isDirectory(), `需要任务父目录: ${tasks}`);
  validateRecordDirectory(parent);
  return fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isDirectory() || entry.isSymbolicLink())
    .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    .map(entry => {
      const ctx = { root, task: `${tasks}/${entry.name}` };
      try {
        requireThat(!entry.isSymbolicLink(), `不支持符号链接任务: ${ctx.task}`);
        return read(ctx);
      } catch (error) { return onError(ctx, error); }
    });
}
function listTasks(root, tasks) {
  return { tasks: listTaskRows(root, tasks, ctx => ({ task: ctx.task, ...readStatus(ctx) }), (ctx, error) => ({ task: ctx.task, ...reconcileStatus(error) })) };
}
function inspectTasks(root, tasks) {
  const tasksWithDiagnostics = listTaskRows(root, tasks, ctx => {
    const { status, attempts } = readStatusDetailed(ctx);
    return { task: ctx.task, ...status, diagnostics: attempts ? diagnoseAttempts(attempts, status) : null };
  }, (ctx, error) => ({ task: ctx.task, ...reconcileStatus(error), diagnostics: null }));
  return { tasks: tasksWithDiagnostics.filter(task => task.reconcile || task.steps.some(step => ['stale', 'failed', 'unfinished'].includes(step.status))) };
}
async function main() {
  const [command, ...args] = process.argv.slice(2);
  const options = {};
  requireThat(['init', 'start', 'run', 'receipt', 'finish', 'abandon', 'status', 'list', 'inspect', 'capability'].includes(command), '命令须为 init/start/run/receipt/finish/abandon/status/list/inspect/capability');
  const permitted = ['--root', ['list', 'inspect'].includes(command) ? '--tasks' : '--task', ...({ init: ['--from'], start: ['--step'], run: ['--step'], receipt: ['--attempt', '--from'], finish: ['--attempt', '--from'], abandon: ['--attempt', '--reason'], status: [], list: [], inspect: [], capability: ['--step', '--from'] }[command])];
  requireThat(args.length % 2 === 0, '参数必须是名称和值');
  for (let i = 0; i < args.length; i += 2) { requireThat(permitted.includes(args[i]) && options[args[i]] === undefined && text(args[i + 1]), '参数未知、重复或缺值'); options[args[i]] = args[i + 1]; }
  for (const key of permitted) requireThat(options[key] !== undefined, `缺少 ${key}`);
  const root = fs.realpathSync(path.resolve(options['--root']));
  requireThat(git(root, ['rev-parse', '--is-inside-work-tree']).stdout.trim() === 'true' && git(root, ['rev-parse', '--show-prefix']).stdout.trim() === '', '--root 必须是仓库根目录');
  if (command === 'list') return listTasks(root, options['--tasks']);
  if (command === 'inspect') return inspectTasks(root, options['--tasks']);
  const ctx = { root, task: options['--task'] };
  if (command === 'status') return readStatus(ctx);
  if (command === 'capability') return capability(ctx, options['--step'], validateExpected(readJson(options['--from'])));
  const taskDir = checkedPath(ctx, ctx.task, { record: true, directory: true });
  validateRecordDirectory(ctx);
  const manifestPath = checkedPath(ctx, `${ctx.task}/manifest.json`, { record: true });
  if (command === 'init') {
    requireThat(!exists(taskDir), '任务目录已存在，拒绝覆盖');
    ctx.manifest = validateManifest(ctx, readJson(options['--from']));
    fs.mkdirSync(taskDir, { recursive: true });
    withLock(ctx, () => writeOnce(manifestPath, ctx.manifest));
    return { task: ctx.task, manifestDigest: digest(ctx.manifest), done: false };
  }
  ctx.manifest = validateManifest(ctx, readJson(manifestPath));
  if (command === 'start') return start(ctx, options['--step'], 'imported');
  if (command === 'run') return run(ctx, options['--step']);
  if (command === 'receipt') return receipt(ctx, options['--attempt'], readJson(options['--from']));
  if (command === 'finish') {
    const { attemptId, outcome } = publishFinish(ctx, options['--attempt'], readJson(options['--from']));
    return { attemptId, outcome };
  }
  const { attemptId, outcome } = abandon(ctx, options['--attempt'], options['--reason']);
  return { attemptId, outcome };
}

try {
  const result = await main();
  console.log(JSON.stringify(result));
  process.exitCode = ['failed', 'unknown'].includes(result.outcome) ? 1 : 0;
} catch (error) {
  console.log(JSON.stringify({ error: error.message, reconcile: Boolean(error.reconcile) || error.message.startsWith('reconcile:') }));
  process.exitCode = 2;
}
