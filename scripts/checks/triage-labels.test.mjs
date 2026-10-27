// 本仓自加:分诊标签工作流的失败关闭形态自测。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reconcile } from '../triage-labels.mjs';

const workflow = readFileSync(new URL('../../.github/workflows/triage-labels.yml', import.meta.url), 'utf8');

test('分诊标签工作流:远端查询和移除失败不得被吞掉', () => {
  assert.match(workflow, /run: node scripts\/triage-labels\.mjs/);
  assert.doesNotMatch(workflow, /gh issue edit/);
});

test('分诊标签状态机:只移除当前存在的互斥标签并复核结果', () => {
  const calls = [];
  const responses = [
    JSON.stringify({ labels: [{ name: 'ready-for-agent' }, { name: 'question' }] }),
    JSON.stringify({ labels: [{ name: 'ready-for-agent' }] }),
  ];
  const result = reconcile({
    repo: 'example/repo', number: 7, label: 'ready-for-agent',
    run(args) { calls.push(args); return args[1] === 'edit' ? '' : responses.shift(); },
  });
  assert.deepEqual(result.removed, ['question']);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[1], ['issue', 'edit', 'example/repo#7', '--remove-label', 'question']);
});

test('分诊标签状态机:远端动作失败直接抛错', () => {
  assert.throws(() => reconcile({
    repo: 'example/repo', number: 7, label: 'ready-for-agent',
    run() { throw new Error('network down'); },
  }), /network down/);
});
