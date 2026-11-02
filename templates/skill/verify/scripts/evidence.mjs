// scaffold-stamp: agent-scaffold/templates/skill/verify/scripts/evidence.mjs@{{template-commit}}

import { appendFile, lstat, mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

const STATES = new Set(['passed', 'failed', 'blocked', 'unknown', 'not-run']);

function safePath(root, child) {
  if (isAbsolute(child) || child.split(/[\\/]/).includes('..')) throw new Error('Evidence path escapes its root');
  const target = resolve(root, child);
  const rel = relative(root, target);
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error('Evidence path escapes its root');
  return target;
}

async function assertNoSymlink(path, stopAt) {
  let current = resolve(path);
  const boundary = resolve(stopAt);
  while (current === boundary || current.startsWith(`${boundary}${sep}`)) {
    try {
      if ((await lstat(current)).isSymbolicLink()) throw new Error('Evidence path contains a symbolic link');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (current === boundary) break;
    current = dirname(current);
  }
}

async function atomicJson(path, value) {
  const temp = `${path}.tmp-${process.pid}`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temp, path);
}

export async function createEvidenceSink({ repoRoot = process.cwd(), runId }) {
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(runId)) throw new Error('Invalid verification run id');
  const base = resolve(repoRoot, '.scratch', 'verify');
  const root = safePath(base, runId);
  await assertNoSymlink(root, resolve(repoRoot));
  await mkdir(resolve(root, 'artifacts'), { recursive: true });
  const manifest = {
    schemaVersion: 1, runId, startedAt: new Date().toISOString(), endedAt: null,
    status: 'not-run', steps: [], evidenceRoot: `.scratch/verify/${runId}`,
  };
  const eventsPath = safePath(root, 'events.ndjson');
  const manifestPath = safePath(root, 'manifest.json');
  await atomicJson(manifestPath, manifest);
  return {
    root,
    async record(step) {
      if (!step || !STATES.has(step.status)) throw new Error('Invalid verification step status');
      manifest.steps.push(step);
      await appendFile(eventsPath, `${JSON.stringify({ type: 'step', ...step })}\n`);
      await atomicJson(manifestPath, manifest);
    },
    async artifact(name, value, mediaType = 'application/json') {
      if (!/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(name)) throw new Error('Invalid evidence artifact name');
      const suffix = mediaType === 'application/json' ? '.json' : mediaType === 'text/plain' ? '.txt' : '';
      const rel = `artifacts/${name}${suffix}`;
      const path = safePath(root, rel);
      await assertNoSymlink(path, resolve(repoRoot));
      await writeFile(path, Buffer.isBuffer(value) ? value : String(value));
      return `${manifest.evidenceRoot}/${rel}`;
    },
    async finish(status, extra = {}) {
      if (!STATES.has(status)) throw new Error('Invalid verification status');
      manifest.status = status;
      manifest.endedAt = new Date().toISOString();
      Object.assign(manifest, extra);
      await atomicJson(manifestPath, manifest);
      const runPath = safePath(root, 'run.json');
      await atomicJson(runPath, manifest);
      return { manifestRef: `${manifest.evidenceRoot}/manifest.json`, eventsRef: `${manifest.evidenceRoot}/events.ndjson` };
    },
  };
}
