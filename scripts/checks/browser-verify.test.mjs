// 本仓自加:浏览器验证资产的离线行为测试。真实浏览器验收留给目标项目的 dogfood。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { connectCdp, discoverTargets } from '../../templates/skill/verify/scripts/cdp-client.mjs';
import { createEvidenceSink } from '../../templates/skill/verify/scripts/evidence.mjs';
import { runRecipe } from '../../templates/skill/verify/scripts/recipe-runner.mjs';

const root = () => mkdtemp(join(tmpdir(), 'browser-verify-'));

class FakeWebSocket {
  static instances = [];
  constructor() {
    this.readyState = 0;
    this.listeners = new Map();
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => { this.readyState = 1; this.emit('open', {}); });
  }
  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(handler);
  }
  emit(type, event) {
    for (const handler of this.listeners.get(type) ?? []) handler(event);
  }
  send(value) {
    const request = JSON.parse(value);
    queueMicrotask(() => this.emit('message', { data: JSON.stringify({ id: request.id, result: { echoed: request.method } }) }));
  }
  close() { this.readyState = 3; this.emit('close', {}); }
}

class ClosingWebSocket {
  constructor() {
    this.readyState = 0;
    this.listeners = new Map();
    queueMicrotask(() => { this.readyState = 3; this.emit('close', {}); });
  }
  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(handler);
  }
  emit(type, event) {
    for (const handler of this.listeners.get(type) ?? []) handler(event);
  }
}

class PendingWebSocket {
  static instances = [];
  constructor() {
    this.readyState = 0;
    this.listeners = new Map();
    this.closeCalls = 0;
    PendingWebSocket.instances.push(this);
  }
  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(handler);
  }
  emit(type, event) {
    for (const handler of this.listeners.get(type) ?? []) handler(event);
  }
  close() { this.closeCalls += 1; this.readyState = 3; this.emit('close', {}); }
}

test('browser verify:CDP discovery rejects ambiguous pages', async () => {
  const fetchImpl = async (url) => ({
    ok: true,
    json: async () => url.pathname === '/json/version' ? { Browser: 'test' } : [
      { type: 'page', id: 'a', url: 'http://a', webSocketDebuggerUrl: 'ws://a' },
      { type: 'page', id: 'b', url: 'http://b', webSocketDebuggerUrl: 'ws://b' },
    ],
  });
  await assert.rejects(() => discoverTargets({ endpoint: 'http://127.0.0.1:9222', fetchImpl }), /Multiple CDP page targets/);
  const found = await discoverTargets({ endpoint: 'http://127.0.0.1:9222', targetId: 'b', fetchImpl });
  assert.equal(found.target.id, 'b');
});

test('browser verify:CDP session resolves calls and only closes its socket', async () => {
  const session = await connectCdp('ws://test', { WebSocketCtor: FakeWebSocket, timeoutMs: 100 });
  assert.deepEqual(await session.call('Runtime.enable'), { echoed: 'Runtime.enable' });
  session.close();
  assert.equal(FakeWebSocket.instances[0].readyState, 3);
});

test('browser verify:CDP session rejects when socket closes before open', async () => {
  await assert.rejects(() => connectCdp('ws://test', { WebSocketCtor: ClosingWebSocket, timeoutMs: 100 }), /CDP WebSocket closed/);
});

test('browser verify:CDP handshake timeout rejects and closes only its socket', async () => {
  const connection = connectCdp('ws://test', { WebSocketCtor: PendingWebSocket, timeoutMs: 20 });
  const socket = PendingWebSocket.instances.at(-1);
  let deadline;
  try {
    const outcome = await Promise.race([
      connection.then(() => ({ resolved: true }), (error) => ({ error })),
      new Promise((resolve) => { deadline = setTimeout(() => resolve({ timedOut: true }), 200); }),
    ]);
    assert.match(outcome.error?.message ?? '', /CDP connection timeout/);
    assert.equal(socket.readyState, 3);
    assert.equal(socket.closeCalls, 1);
    socket.emit('open', {});
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(socket.closeCalls, 1);
  } finally {
    clearTimeout(deadline);
    if (socket.readyState !== 3) socket.close();
  }
});

test('browser verify:successful handshake cancels connection timeout', async () => {
  const session = await connectCdp('ws://test', { WebSocketCtor: FakeWebSocket, timeoutMs: 20 });
  try {
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(FakeWebSocket.instances.at(-1).readyState, 1);
    assert.deepEqual(await session.call('Runtime.enable'), { echoed: 'Runtime.enable' });
  } finally {
    session.close();
  }
});

test('browser verify:handshake error cancels timeout and closes the socket once', async () => {
  const connection = connectCdp('ws://test', { WebSocketCtor: PendingWebSocket, timeoutMs: 20 });
  const socket = PendingWebSocket.instances.at(-1);
  const rejected = assert.rejects(connection, /CDP WebSocket error/);
  socket.emit('error', {});
  await rejected;
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(socket.readyState, 3);
  assert.equal(socket.closeCalls, 1);
});

test('browser verify:evidence stays under scratch and records final status', async () => {
  const repo = await root();
  const outside = await mkdtemp(join(tmpdir(), 'browser-verify-outside-'));
  try {
    const sink = await createEvidenceSink({ repoRoot: repo, runId: 'run-test' });
    const ref = await sink.artifact('baseline', '{"ok":true}\n');
    assert.match(ref, /^\.scratch\/verify\/run-test\/artifacts\/baseline\.json$/);
    await sink.record({ id: 'snapshot', type: 'snapshot', status: 'passed', refs: [ref] });
    await sink.finish('passed');
    const manifest = JSON.parse(await readFile(join(repo, '.scratch', 'verify', 'run-test', 'manifest.json'), 'utf8'));
    assert.equal(manifest.status, 'passed');
    assert.equal(manifest.steps[0].id, 'snapshot');
    await assert.rejects(() => sink.artifact('../escape', 'nope'), /Invalid evidence artifact name/);
    await symlink(outside, join(repo, '.scratch', 'verify', 'run-test', 'artifacts', 'bad.json'), 'junction');
    await assert.rejects(() => sink.artifact('bad', 'nope'), /symbolic link/);
  } finally {
    await rm(repo, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test('browser verify:missing endpoint is blocked before discovery', async () => {
  await assert.rejects(() => discoverTargets({ endpoint: '' }), /CDP endpoint is required/);
});

test('browser verify:recipe runner records passed and skipped steps', async () => {
  const calls = [];
  const session = {
    async call(method) {
      calls.push(method);
      if (method === 'Runtime.evaluate') return { result: { value: true } };
      return {};
    },
    async waitFor() {},
  };
  const records = [];
  const sink = {
    async record(value) { records.push(value); },
    async artifact() { return '.scratch/verify/run-test/artifacts/snapshot.json'; },
  };
  const result = await runRecipe({ schemaVersion: 1, id: 'case', sideEffects: 'none', steps: [
    { id: 'assert', type: 'assert-text', text: 'ready' },
    { id: 'snapshot', type: 'snapshot' },
  ] }, { session, sink });
  assert.equal(result.status, 'passed');
  assert.deepEqual(records.map((item) => item.status), ['passed', 'passed']);
  assert.ok(calls.includes('Runtime.evaluate'));
});

test('browser verify:recipe runner rejects recipe-owned side effects without cleanup', async () => {
  await assert.rejects(() => runRecipe({ schemaVersion: 1, id: 'unsafe', sideEffects: 'recipe-owned', steps: [{ id: 'capture', type: 'snapshot' }] }, {
    session: {},
    sink: { record: async () => {}, artifact: async () => '' },
  }), /require cleanup/);
});

test('browser verify:empty recipe is rejected before any browser or evidence action', async () => {
  await assert.rejects(() => runRecipe({ schemaVersion: 1, id: 'empty', steps: [] }, {
    session: { call: () => assert.fail('empty recipe must not call the browser') },
    sink: { record: () => assert.fail('empty recipe must not record a passed step') },
  }), /Invalid verification case/);
});

test('browser verify:empty recipe CLI writes blocked evidence and exits 3', async () => {
  const repo = await root();
  try {
    await writeFile(join(repo, 'empty.json'), JSON.stringify({ schemaVersion: 1, id: 'empty', steps: [] }));
    const bootstrap = join(repo, 'fake-browser.mjs');
    await writeFile(bootstrap, `
      globalThis.fetch = async (url) => ({ ok: true, json: async () => url.pathname === '/json/version'
        ? { Browser: 'test' }
        : [{ type: 'page', id: 'test', url: 'http://test', webSocketDebuggerUrl: 'ws://test' }] });
      globalThis.WebSocket = ${FakeWebSocket.toString()};
    `);
    const entry = fileURLToPath(new URL('../../templates/skill/verify/scripts/run.mjs', import.meta.url));
    const result = spawnSync(process.execPath, ['--import', pathToFileURL(bootstrap).href, entry, 'run', '--case', 'empty.json', '--cdp', 'http://test'], {
      cwd: repo, encoding: 'utf8', timeout: 10_000,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 3, result.stderr || result.stdout);
    assert.match(result.stderr, /Invalid verification case/);
    const runs = await readdir(join(repo, '.scratch', 'verify'));
    assert.equal(runs.length, 1);
    const manifest = JSON.parse(await readFile(join(repo, '.scratch', 'verify', runs[0], 'run.json'), 'utf8'));
    assert.equal(manifest.status, 'blocked');
    assert.deepEqual(manifest.steps, []);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

test('browser verify:navigation timeout is not reported as passed', async () => {
  const records = [];
  const result = await runRecipe({ schemaVersion: 1, id: 'navigate', sideEffects: 'none', steps: [
    { id: 'go', type: 'navigate', url: 'http://example.test', timeoutMs: 10 },
  ] }, {
    session: {
      async call(method) { return method === 'Page.navigate' ? {} : {}; },
      async waitFor() { throw new Error('CDP event timeout: Page.loadEventFired'); },
    },
    sink: { async record(value) { records.push(value); }, async artifact() { return ''; } },
  });
  assert.equal(result.status, 'unknown');
  assert.equal(records[0].status, 'unknown');
});
