#!/usr/bin/env node
// 本仓自加:分诊标签状态机的可测试执行入口。远端失败直接失败,不把动作日志当回执。
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const CLI_TIMEOUT_MS = 20_000;
const MUTUALLY_EXCLUSIVE = new Map([
  ['ready-for-agent', ['question', 'help wanted']],
  ['question', ['ready-for-agent', 'help wanted']],
  ['help wanted', ['ready-for-agent', 'question']],
  ['wontfix', ['ready-for-agent', 'question', 'help wanted']],
]);

function cliPath() {
  return process.env.TRIAGE_CLI || 'gh';
}

function runCli(args) {
  const cli = cliPath();
  const script = /\.(?:mjs|cjs|js)$/i.test(cli);
  const result = spawnSync(script ? process.execPath : cli, script ? [cli, ...args] : args, {
    encoding: 'utf8',
    timeout: CLI_TIMEOUT_MS,
    maxBuffer: 1024 * 1024,
  });
  if (result.error || result.status !== 0) throw new Error(`宿主 CLI 失败:${result.error?.message ?? result.stderr?.trim() ?? result.status}`);
  return result.stdout;
}

export function reconcile({ repo, number, label, run = runCli }) {
  const drops = MUTUALLY_EXCLUSIVE.get(label);
  if (!drops) return { label, removed: [] };
  const before = JSON.parse(run(['issue', 'view', `${repo}#${number}`, '--json', 'labels']));
  const current = new Set((before.labels ?? []).map((item) => item?.name).filter((name) => typeof name === 'string'));
  const removed = drops.filter((name) => current.has(name));
  for (const name of removed) run(['issue', 'edit', `${repo}#${number}`, '--remove-label', name]);
  const after = JSON.parse(run(['issue', 'view', `${repo}#${number}`, '--json', 'labels']));
  const remaining = drops.filter((name) => (after.labels ?? []).some((item) => item?.name === name));
  if (remaining.length) throw new Error(`互斥标签仍存在:${remaining.join(',')}`);
  return { label, removed };
}

function parseEnv() {
  const repo = process.env.REPO;
  const number = Number(process.env.NUMBER);
  const label = process.env.LABEL;
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo ?? '') || !Number.isSafeInteger(number) || number < 1 || !label) {
    throw new Error('REPO / NUMBER / LABEL 环境变量无效');
  }
  return { repo, number, label };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = reconcile({ ...parseEnv(), run: (args) => {
      const output = runCli(args);
      return output;
    } });
    process.stdout.write(`已按状态机处理: ${result.label}; 摘除 ${result.removed.length} 个互斥标签\n`);
  } catch (error) {
    process.stderr.write(`分诊标签处理失败: ${error.message}\n`);
    process.exitCode = 1;
  }
}
