#!/usr/bin/env node
// 本仓自加：从仓库内持久接续指针读取当前任务，不执行任务命令或外部动作。
import * as fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TASK_RECORD = path.join(ROOT_DIR, 'task-record.mjs');
const RECEIPT = '.agents/continuation/current.json';
const RECEIPT_VERSION = 1;
const PHASES = new Set(['investigate', 'implement', 'verify', 'handoff', 'blocked', 'done']);
const NEXT_ACTIONS = new Set(['run', 'start', 'finish', 'reconcile', 'inspect', 'review', 'external', 'done']);

const text = value => typeof value === 'string' && value.length > 0 && value === value.trim();
const relativePath = value => text(value) && !path.posix.isAbsolute(value) && value.split('/').every(part => part && part !== '.' && part !== '..');
const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join('\0') === [...keys].sort().join('\0');

function result(state, reason, extra = {}) {
  return { state, reason, ...extra };
}

function readRegular(root, relative, label, { directory = false } = {}) {
  if (!relativePath(relative)) return { error: `${label} 路径无效` };
  const absolute = path.resolve(root, relative);
  if (!absolute.toLowerCase().startsWith(`${root.toLowerCase()}${path.sep}`)) return { error: `${label} 越出仓库` };
  let current = absolute;
  while (!fs.existsSync(current)) current = path.dirname(current);
  for (let parent = current; parent !== root; parent = path.dirname(parent)) {
    if (fs.lstatSync(parent).isSymbolicLink()) return { error: `${label} 含符号链接祖先` };
  }
  if (!fs.existsSync(absolute)) return { error: `${label} 不存在: ${relative}` };
  const stat = fs.lstatSync(absolute);
  if (stat.isSymbolicLink() || (!directory && !stat.isFile()) || (directory && !stat.isDirectory())) return { error: `${label} 不是${directory ? '目录' : '普通文件'}: ${relative}` };
  return { absolute };
}

function git(root, args) {
  const run = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', timeout: 10000, maxBuffer: 2 * 1024 * 1024 });
  if (run.error || run.status !== 0) throw new Error(`git ${args.join(' ')} 失败: ${run.error?.message ?? run.stderr.trim()}`);
  return run.stdout.trim();
}

function validateReceipt(value) {
  const keys = ['version', 'taskPath', 'ticketPath', 'reportPath', 'phase', 'owner', 'expectedHead'];
  if (!exactKeys(value, keys) || value.version !== RECEIPT_VERSION || !PHASES.has(value.phase)
    || !text(value.owner) || !/^[0-9a-f]{40}$/.test(value.expectedHead)) {
    throw new Error('receipt schema/version 无效');
  }
  for (const [key, valueForPath] of Object.entries({ taskPath: value.taskPath, ticketPath: value.ticketPath, reportPath: value.reportPath })) {
    if (valueForPath !== null && !relativePath(valueForPath)) throw new Error(`receipt ${key} 路径无效`);
  }
  return value;
}

function findTasks(root) {
  const base = path.join(root, '.scratch', 'tasks');
  if (!fs.existsSync(base)) return [];
  if (!fs.lstatSync(base).isDirectory() || fs.lstatSync(base).isSymbolicLink()) throw new Error('任务目录无效');
  return fs.readdirSync(base, { withFileTypes: true }).filter(entry => entry.isDirectory() && !entry.isSymbolicLink())
    .map(entry => `.scratch/tasks/${entry.name}`)
    .filter(task => fs.existsSync(path.join(root, task, 'manifest.json')));
}

function readTaskStatus(root, taskPath) {
  const run = spawnSync(process.execPath, [TASK_RECORD, 'status', '--root', root, '--task', taskPath], {
    encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024,
  });
  if (run.error || run.status !== 0) throw new Error(`task-record status 失败: ${run.error?.message ?? run.stdout ?? run.stderr}`);
  return JSON.parse(run.stdout);
}

function check(root) {
  const receiptFile = path.join(root, RECEIPT);
  if (!fs.existsSync(receiptFile)) return result('unknown', 'receipt 缺失', { receiptPath: RECEIPT });
  let receipt;
  try { receipt = validateReceipt(JSON.parse(fs.readFileSync(receiptFile, 'utf8'))); }
  catch (error) { return result('unknown', error.message, { receiptPath: RECEIPT }); }

  let currentRoot;
  try { currentRoot = fs.realpathSync(path.resolve(git(root, ['rev-parse', '--show-toplevel']))); }
  catch (error) { return result('unknown', error.message, { receipt }); }
  // Git for Windows may canonicalize the temporary user profile differently from Node's path view; --show-prefix above still proves root invocation.
  let branch;
  let head;
  let dirty;
  try {
    branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
    head = git(root, ['rev-parse', 'HEAD']);
    dirty = git(root, ['status', '--porcelain']);
  } catch (error) { return result('unknown', error.message, { receipt }); }
  if (dirty) return result('unknown', 'dirty worktree', { receipt, branch, head, dirty });
  if (head !== receipt.expectedHead) return result('unknown', 'HEAD 与 receipt 不一致', { receipt, branch, head });

  if (receipt.taskPath === null) {
    const tasks = findTasks(root);
    if (tasks.length !== 1) return result('unknown', tasks.length ? 'ambiguous: 存在多个任务' : 'receipt 缺少任务路径', { receipt, branch, head, tasks });
    receipt.taskPath = tasks[0];
  }
  const links = {};
  for (const [key, label] of [['taskPath', '任务'], ['ticketPath', '票据'], ['reportPath', '报告']]) {
    const relative = receipt[key];
    if (relative === null) return result('unknown', `receipt 缺少${label}路径`, { receipt, branch, head });
    const actualRelative = receipt[key];
    const found = readRegular(root, actualRelative, label, { directory: key === 'taskPath' });
    if (found.error) return result('unknown', found.error, { receipt, branch, head });
    links[key] = found.absolute;
  }
  if (!fs.readFileSync(links.ticketPath, 'utf8').split(/\r?\n/).some(line => /^\*\*Status:\*\*/.test(line))) {
    return result('unknown', '票据缺少 Status 字段', { receipt, branch, head });
  }

  const taskFound = readRegular(root, receipt.taskPath, '任务', { directory: true });
  if (taskFound.error) return result('unknown', taskFound.error, { receipt, branch, head });
  let taskStatus;
  try { taskStatus = readTaskStatus(root, receipt.taskPath); }
  catch (error) { return result('unknown', error.message, { receipt, branch, head }); }
  if (taskStatus.reconcile) return result('unknown', taskStatus.next?.reason ?? 'task-record reconcile', { receipt, branch, head, taskStatus, outcome: 'reconcile' });
  const next = taskStatus.next;
  if (!next || !NEXT_ACTIONS.has(next.action)) return result('unknown', 'task-record 没有可权威派生的下一步', { receipt, branch, head, taskStatus, outcome: 'unknown' });
  return result('passed', '当前接续指针与仓库状态一致', {
    receipt, branch, head, taskPath: receipt.taskPath, ticketPath: receipt.ticketPath, reportPath: receipt.reportPath,
    phase: receipt.phase, owner: receipt.owner, taskStatus, next,
  });
}

function usage() {
  console.log('用法: node scripts/session-continuation.mjs check --root <仓库根>');
}

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) { usage(); process.exitCode = 0; }
  else if (args.length === 3 && args[0] === 'check' && args[1] === '--root' && text(args[2])) {
    const output = check(path.resolve(args[2]));
    console.log(JSON.stringify(output));
    process.exitCode = output.state === 'passed' ? 0 : 1;
  } else throw new Error('参数无效');
} catch (error) {
  console.log(JSON.stringify(result('unknown', error.message)));
  process.exitCode = 1;
}
