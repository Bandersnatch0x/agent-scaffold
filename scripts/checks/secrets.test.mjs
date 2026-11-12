// 本仓自加(不在装配模板内):secrets 判定的自测。
// 夹具里的「真形态」按运行时拼接构造——本文件自身也要过这道判定,别自曝。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync as mkdtempRaw, mkdirSync, writeFileSync, rmSync } from 'node:fs';

// 自测夹具建在系统 Temp 下,进程退出时统一清理——否则每跑一次自测就留一批目录,
// 积少成多会拖慢全盘扫描(实测数天内堆到数十万)。
const FIXTURES = new Set();
// 影子包一层:调用点一字不改,凡经此建的夹具目录都登记在案。
const mkdtempSync = (prefix) => {
  const dir = mkdtempRaw(prefix);
  FIXTURES.add(dir);
  return dir;
};
process.once('exit', () => {
  for (const dir of FIXTURES) rmSync(dir, { recursive: true, force: true });
});
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createContext, SKIP_DIRS } from '../validate.mjs';
import { checks as secrets } from './secrets.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'validator-secrets-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

function run(root, skipDirs = new Set()) {
  const check = secrets.find((c) => c.id === 'secrets');
  assert.ok(check, '判定件不存在:secrets');
  const ctx = createContext(root, skipDirs, {});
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
  // 与门禁同面:跳过 .git/.scratch/.agents/node_modules。空跳过集会扫 .git,
  // 既慢(实测 48s)又不属于交付语料。
  const ctx = createContext(repo, SKIP_DIRS, {});
  const check = secrets.find((c) => c.id === 'secrets');
  const discovered = check.discover(ctx);
  // 正向对照:必须证明发现面真的含这两个文件;只查 ctx.all 会被收窄的 discover 空转通过。
  assert.ok(discovered.includes('scripts/checks/secrets.mjs'), '发现面应含判定件自身');
  assert.ok(discovered.includes('scripts/checks/secrets.test.mjs'), '发现面应含自测');
  const found = check.run(ctx, discovered).filter((f) => f.file.startsWith('scripts/checks/secrets'));
  assert.deepEqual(found, []);
});

test('secrets:html 文件里的真形态密钥必须报出', () => {
  // 扫描面扩到 html 后,生成物里的密钥不该比 md/json 宽松。
  const root = fixture({ 'page.html': `<script>const k = "${cloudKey}";</script>\n` });
  const found = run(root);
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /疑似密钥/);
});

test('secrets:html 里的占位符必须放行', () => {
  const root = fixture({
    'page.html': '<script>window.cfg = { api_key: "your-api-key-here-please-replace" };</script>\n',
  });
  assert.deepEqual(run(root), []);
});
