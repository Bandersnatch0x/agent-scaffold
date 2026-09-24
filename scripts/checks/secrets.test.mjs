// 本仓自加(不在装配模板内):secrets 判定的自测。
// 夹具里的「真形态」按运行时拼接构造——本文件自身也要过这道判定,别自曝。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createContext } from '../validate.mjs';
import { checks as secrets } from './secrets.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-secrets-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

function run(root) {
  const check = secrets.find((c) => c.id === 'secrets');
  assert.ok(check, '判定件不存在:secrets');
  const ctx = createContext(root, new Set(), {});
  return check.run(ctx, check.discover(ctx));
}

// 拼接构造:任意一片都不构成命中形态
const cloudKey = ['AK', 'IA'].join('') + 'A'.repeat(16);
const platformToken = ['gh', 'p'].join('') + '_' + 'a'.repeat(40);
const longValue = 'k'.repeat(24);

test('secrets:真形态密钥必须报出', () => {
  const root = fixture({
    'a.md': `访问键 ${cloudKey}\n`,
    'b.json': `{"token": "${platformToken}"}\n`,
    'c.yml': `api_key: "${longValue}"\n`,
    'd.txt': `${['-----BEGIN ', 'PRIVATE KEY-----'].join('')}\n`,
  });
  const found = run(root);
  assert.equal(found.length, 4);
  assert.ok(found.every((f) => /疑似密钥/.test(f.msg)));
});

test('secrets:占位符与模板表达式不得报出', () => {
  const root = fixture({
    'a.md': 'ak: "${{ secrets.TOKEN }}"\n',
    'b.md': 'api_key: "your-api-key-here-please-replace"\n',
    'c.yml': 'token: "<REDACTED placeholder>"\n',
    'd.md': 'password: "example-value-not-real-ok"\n',
  });
  assert.deepEqual(run(root), []);
});

test('secrets:短值与非密钥上下文不得报出', () => {
  const root = fixture({
    'a.md': 'token: "abc123"\n',
    'b.md': 'manifest: "scripts/doc-budgets.json"\n',
    'c.mjs': "const statusKey = 'Status';\n",
  });
  assert.deepEqual(run(root), []);
});

test('secrets:本判定件自身与其自测不自曝', () => {
  // scripts/checks → 上两层即仓根(先前多算一层,扫到了仓的父目录,既慢又误判)
  const repo = dirname(dirname(import.meta.dirname));
  const ctx = createContext(repo, new Set(), {});
  const found = run(repo).filter((f) => f.file.startsWith('scripts/checks/secrets'));
  assert.deepEqual(found, []);
  assert.ok(ctx.all.includes('scripts/checks/secrets.mjs'), '语料面里应含判定件自身');
});
