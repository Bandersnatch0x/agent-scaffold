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
const relativePath = value => text(value) && !value.includes('\\') && !path.posix.isAbsolute(value) && !path.win32.isAbsolute(value)
  && !/^[A-Za-z]:/.test(value) && value.split('/').every(part => part && part !== '.' && part !== '..');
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
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) return { error: `${label} 路径祖先不存在` };
    current = parent;
  }
  for (let parent = current; parent.toLowerCase() !== root.toLowerCase(); parent = path.dirname(parent)) {
    if (fs.lstatSync(parent).isSymbolicLink()) return { error: `${label} 含符号链接祖先` };
    if (path.dirname(parent) === parent && parent.toLowerCase() !== root.toLowerCase()) return { error: `${label} 祖先遍历越出仓库` };
  }
  if (!fs.existsSync(absolute)) return { error: `${label} 不存在: ${relative}` };
  const stat = fs.lstatSync(absolute);
  if (stat.isSymbolicLink() || (!directory && !stat.isFile()) || (directory && !stat.isDirectory())) return { error: `${label} 不是${directory ? '目录' : '普通文件'}: ${relative}` };
  return { absolute };
}

function git(root, args) {
  const run = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', timeout: 10000, maxBuffer: 2 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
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

function readTaskStatus(root, taskPath) {
  const run = spawnSync(process.execPath, [TASK_RECORD, 'status', '--root', root, '--task', taskPath], {
    encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024,
  });
  if (run.error || run.status !== 0) throw new Error(`task-record status 失败: ${run.error?.message ?? run.stdout ?? run.stderr}`);
  return JSON.parse(run.stdout);
}

function check(root) {
  const receiptFile = path.join(root, RECEIPT);
  let receiptFound;
  try { receiptFound = readRegular(root, RECEIPT, 'receipt'); }
  catch (error) { return result('unknown', error.message, { receiptPath: RECEIPT }); }
  if (receiptFound.error) return result('unknown', receiptFound.error, { receiptPath: RECEIPT });
  let receipt;
  try { receipt = validateReceipt(JSON.parse(fs.readFileSync(receiptFound.absolute, 'utf8'))); }
  catch (error) { return result('unknown', error.message, { receiptPath: RECEIPT }); }

  try {
    if (git(root, ['rev-parse', '--is-inside-work-tree']) !== 'true' || git(root, ['rev-parse', '--show-prefix']) !== '') {
      return result('unknown', '调用路径不是仓库根', { receipt });
    }
  } catch (error) { return result('unknown', error.message, { receipt }); }
  let branch;
  let head;
  let dirty;
  try {
    branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
    head = git(root, ['rev-parse', 'HEAD']);
    dirty = git(root, ['-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', 'status', '--porcelain', '--untracked-files=all', '--ignore-submodules=none', '--no-renames']);
  } catch (error) { return result('unknown', error.message, { receipt }); }
  if (dirty) return result('unknown', 'dirty worktree', { receipt, branch, head, dirty });
  if (head !== receipt.expectedHead) return result('unknown', 'HEAD 与 receipt 不一致', { receipt, branch, head });

  if (receipt.taskPath === null) return result('unknown', 'receipt 缺少显式 taskPath', { receipt, branch, head });
  const links = {};
  for (const [key, label] of [['taskPath', '任务'], ['ticketPath', '票据'], ['reportPath', '报告']]) {
    const relative = receipt[key];
    if (relative === null) return result('unknown', `receipt 缺少${label}路径`, { receipt, branch, head });
    const actualRelative = receipt[key];
    const found = readRegular(root, actualRelative, label, { directory: key === 'taskPath' });
    if (found.error) return result('unknown', found.error, { receipt, branch, head });
    links[key] = found.absolute;
  }
  const ticketText = fs.readFileSync(links.ticketPath, 'utf8');
  const statusLine = ticketText.split(/\r?\n/).find(line => /^\*\*Status:\*\*\s*\S/.test(line));
  if (!statusLine) return result('unknown', '票据缺少有效 Status 字段', { receipt, branch, head });
  const ticketStatus = statusLine.replace(/^\*\*Status:\*\*\s*/, '').trim();
  const normalizedTicketStatus = ticketStatus.toLowerCase();
  if (normalizedTicketStatus !== 'open') {
    return result('unknown', normalizedTicketStatus === 'closed' || normalizedTicketStatus.startsWith('已关闭') || normalizedTicketStatus.startsWith('已完成') ? '票据已关闭，不提供可执行下一步' : '票据 Status 非 open，要求人工对账', { receipt, branch, head, ticketStatus });
  }
  const sourceRefMatch = ticketText.match(/^\s*(?:sourceRef|Source ref|来源)\s*[:：]\s*(\S+)\s*$/im);
  const manifestRelative = `${receipt.taskPath}/manifest.json`;
  const manifestFile = readRegular(root, manifestRelative, '任务清单');
  if (manifestFile.error) return result('unknown', manifestFile.error, { receipt, branch, head });
  let taskManifest;
  try { taskManifest = JSON.parse(fs.readFileSync(manifestFile.absolute, 'utf8')); }
  catch { return result('unknown', `任务清单损坏: ${receipt.taskPath}`, { receipt, branch, head }); }
  if (!sourceRefMatch || !text(taskManifest.sourceRef) || sourceRefMatch[1] !== taskManifest.sourceRef) {
    return result('unknown', '票据 sourceRef 与任务清单不一致或无法证明绑定', { receipt, branch, head, ticketSourceRef: sourceRefMatch?.[1] ?? null, taskSourceRef: taskManifest.sourceRef ?? null });
  }

  const taskFound = readRegular(root, receipt.taskPath, '任务', { directory: true });
  if (taskFound.error) return result('unknown', taskFound.error, { receipt, branch, head });
  let taskStatus;
  try { taskStatus = readTaskStatus(root, receipt.taskPath); }
  catch (error) { return result('unknown', error.message, { receipt, branch, head }); }
  if (taskStatus.reconcile) return result('unknown', taskStatus.next?.reason ?? 'task-record reconcile', { receipt, branch, head, taskStatus, outcome: 'reconcile' });
  const next = taskStatus.next;
  if (!next || !NEXT_ACTIONS.has(next.action)) return result('unknown', 'task-record 没有可权威派生的下一步', { receipt, branch, head, taskStatus, outcome: 'unknown' });
  if ((receipt.phase === 'done' || receipt.phase === 'blocked') && !taskStatus.done) return result('unknown', `receipt phase=${receipt.phase} 与 task-record 未完成冲突`, { receipt, branch, head, taskStatus, outcome: 'reconcile' });
  if (taskStatus.done && receipt.phase !== 'done') return result('unknown', 'task-record 已完成但 receipt phase 未标记 done', { receipt, branch, head, taskStatus, outcome: 'reconcile' });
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
