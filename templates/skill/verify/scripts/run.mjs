#!/usr/bin/env node
// scaffold-stamp: agent-scaffold/templates/skill/verify/scripts/run.mjs@{{template-commit}}

import { readFile } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectCdp, discoverTargets } from './cdp-client.mjs';
import { createEvidenceSink } from './evidence.mjs';
import { runRecipe } from './recipe-runner.mjs';

const usage = 'node .agents/skills/verify/scripts/run.mjs doctor|snapshot|run --cdp <url> [--case <path>] [--target-id <id>]';
const runId = () => `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const arg = (args, name) => { const i = args.indexOf(name); return i === -1 ? null : args[i + 1] ?? null; };

function repoCasePath(repoRoot, value) {
  const path = resolve(repoRoot, value);
  const rel = relative(repoRoot, path);
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || path === repoRoot) throw new Error('Case path must stay inside the repository');
  return path;
}

async function main(argv = process.argv.slice(2)) {
  const command = argv[0];
  if (!['doctor', 'snapshot', 'run'].includes(command)) throw new Error(usage);
  const repoRoot = process.cwd();
  const sink = await createEvidenceSink({ repoRoot, runId: runId() });
  const endpoint = arg(argv, '--cdp') ?? process.env.VERIFY_CDP;
  const targetId = arg(argv, '--target-id');
  let recipe;
  let session;
  try {
    if (command === 'run') {
      const casePath = arg(argv, '--case');
      if (!casePath) throw new Error(usage);
      recipe = JSON.parse(await readFile(repoCasePath(repoRoot, casePath), 'utf8'));
    }
    const discovered = await discoverTargets({ endpoint, targetId: targetId ?? recipe?.target?.id, targetUrl: arg(argv, '--target-url') ?? recipe?.target?.url });
    const driver = { node: process.version, cdpEndpoint: discovered.endpoint, targetId: discovered.target.id, targetUrl: discovered.target.url };
    if (command === 'doctor') {
      const { webSocketDebuggerUrl: _socket, ...safeTarget } = discovered.target;
      const ref = await sink.artifact('doctor', JSON.stringify({ browser: discovered.browser, target: safeTarget }, null, 2));
      await sink.finish('passed', { driver, refs: [ref] });
      console.log(JSON.stringify({ status: 'passed', runId: sink.root.split(/[\\/]/).at(-1), target: discovered.target.id }));
      return 0;
    }
    session = await connectCdp(discovered.target.webSocketDebuggerUrl);
    await session.call('Page.enable');
    await session.call('Runtime.enable');
    await session.call('DOM.enable');
    if (command === 'snapshot') {
      const result = await session.call('Runtime.evaluate', { expression: 'JSON.stringify({url:location.href,title:document.title,text:(document.body?.innerText||"").slice(0,2000)})', returnByValue: true });
      const value = JSON.parse(result.result.value);
      const ref = await sink.artifact('snapshot', `${JSON.stringify(value, null, 2)}\n`);
      await sink.finish('passed', { driver, refs: [ref] });
      console.log(JSON.stringify({ status: 'passed', target: discovered.target.id, ref }));
      return 0;
    }
    const result = await runRecipe(recipe, { session, sink });
    await sink.finish(result.status, { driver, caseId: recipe.id });
    console.log(JSON.stringify({ status: result.status, target: discovered.target.id, caseId: recipe.id }));
    return result.status === 'passed' ? 0 : result.status === 'failed' ? 1 : result.status === 'blocked' ? 3 : 4;
  } catch (error) {
    const status = /CDP endpoint is required|No matching|Multiple|CDP HTTP|Invalid verification case|requires cleanup|Unsupported/.test(error.message) ? 'blocked' : 'unknown';
    await sink.finish(status, { error: { message: error.message } });
    console.error(error.message);
    return status === 'blocked' ? 3 : 4;
  } finally {
    session?.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) process.exitCode = await main();
export { main };
