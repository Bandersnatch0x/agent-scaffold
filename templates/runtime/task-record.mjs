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
    };
    const packetDigest = digest(body);
    const packet = { ...body, packetDigest };
    const started = { attemptId, stepId, source, packetDigest, manifestDigest: digest(ctx.manifest), runtime: runtime(), environmentDigest: environmentDigest(), environmentExcludedKeys, command: step.command ?? null, dependencies, previousAttemptId: index ? state.steps[index - 1].attemptId : null, inputs, before, createdAt: new Date().toISOString() };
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
function validateReport(ctx, step, report) {
  requireThat(report && ['passed', 'failed'].includes(report.outcome) && Array.isArray(report.checks), '完成报告无效');
  requireThat(report.checks.length === step.requirements.length && new Set(report.checks.map(check => check.id)).size === report.checks.length, 'checks 必须恰好覆盖 requirements');
  const evidence = new Map();
  for (const check of report.checks) {
    requireThat(step.requirements.some(item => item.id === check.id) && ['passed', 'failed', 'unknown', 'not-run'].includes(check.status) && Array.isArray(check.evidence), 'check 无效或未知');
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
async function run(ctx, stepId) {
  const { attemptId } = start(ctx, stepId, 'command');
  const command = ctx.manifest.steps.find(step => step.id === stepId).command;
  const logPaths = ['stdout.log', 'stderr.log'].map(name => `${ctx.task}/attempts/${attemptId}/${name}`);
  const fds = [];
  let result;
  const began = Date.now();
  try {
    for (const name of logPaths) fds.push(fs.openSync(checkedPath(ctx, name, { record: true }), 'wx'));
    result = await new Promise(resolve => {
      let timedOut = false;
      let executionError = null;
      let child;
      try { child = spawn(command.argv[0], command.argv.slice(1), { cwd: ctx.root, env: { ...process.env, ...command.env }, shell: false, windowsHide: true, stdio: ['ignore', ...fds] }); }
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
  } finally { for (const fd of fds) fs.closeSync(fd); }
  const logs = logPaths.map(name => fileState(ctx, name, true));
  const execution = { attemptId, command, runtime: runtime(), environmentDigest: environmentDigest(), environmentExcludedKeys, ...result, durationMs: Date.now() - began, logs };
  withLock(ctx, () => writeOnce(checkedPath(ctx, `${ctx.task}/attempts/${attemptId}/execution.json`, { record: true }), execution));
  if (result.timedOut) return { attemptId, outcome: 'unknown', reconcile: true, execution };
  const passed = result.exitCode === 0 && !result.signal && !result.error && logs.every(file => !file.missing);
  const report = { outcome: passed ? 'passed' : 'failed', checks: ctx.manifest.steps.find(step => step.id === stepId).requirements.map(item => ({ id: item.id, status: passed ? 'passed' : 'failed', evidence: logPaths })) };
  ctx.manifest = validateManifest(ctx, readJson(checkedPath(ctx, `${ctx.task}/manifest.json`, { record: true })));
  return { ...publishFinish(ctx, attemptId, report, [...logs, fileState(ctx, `${ctx.task}/attempts/${attemptId}/execution.json`, true)]), execution };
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
  requireThat(['init', 'start', 'run', 'receipt', 'finish', 'abandon', 'status', 'list', 'inspect'].includes(command), '命令须为 init/start/run/receipt/finish/abandon/status/list/inspect');
  const permitted = ['--root', ['list', 'inspect'].includes(command) ? '--tasks' : '--task', ...({ init: ['--from'], start: ['--step'], run: ['--step'], receipt: ['--attempt', '--from'], finish: ['--attempt', '--from'], abandon: ['--attempt', '--reason'], status: [], list: [], inspect: [] }[command])];
  requireThat(args.length % 2 === 0, '参数必须是名称和值');
  for (let i = 0; i < args.length; i += 2) { requireThat(permitted.includes(args[i]) && options[args[i]] === undefined && text(args[i + 1]), '参数未知、重复或缺值'); options[args[i]] = args[i + 1]; }
  for (const key of permitted) requireThat(options[key] !== undefined, `缺少 ${key}`);
  const root = fs.realpathSync(path.resolve(options['--root']));
  requireThat(git(root, ['rev-parse', '--is-inside-work-tree']).stdout.trim() === 'true' && git(root, ['rev-parse', '--show-prefix']).stdout.trim() === '', '--root 必须是仓库根目录');
  if (command === 'list') return listTasks(root, options['--tasks']);
  if (command === 'inspect') return inspectTasks(root, options['--tasks']);
  const ctx = { root, task: options['--task'] };
  if (command === 'status') return readStatus(ctx);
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
  if (command === 'finish') return publishFinish(ctx, options['--attempt'], readJson(options['--from']));
  return abandon(ctx, options['--attempt'], options['--reason']);
}

try {
  const result = await main();
  console.log(JSON.stringify(result));
  process.exitCode = ['failed', 'unknown'].includes(result.outcome) ? 1 : 0;
} catch (error) {
  console.log(JSON.stringify({ error: error.message, reconcile: Boolean(error.reconcile) || error.message.startsWith('reconcile:') }));
  process.exitCode = 2;
}
