// scaffold-stamp: agent-scaffold/templates/skill/verify/scripts/recipe-runner.mjs@{{template-commit}}

const ACTIONS = new Set(['navigate', 'click', 'wait-for', 'assert-text', 'snapshot']);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assertCase(recipe) {
  if (!recipe || recipe.schemaVersion !== 1 || typeof recipe.id !== 'string' || !Array.isArray(recipe.steps) || recipe.steps.length === 0) throw new Error('Invalid verification case');
  if (!['none', 'recipe-owned'].includes(recipe.sideEffects ?? 'none')) throw new Error('Invalid sideEffects');
  for (const step of [...recipe.steps, ...(recipe.cleanup ?? [])]) {
    if (!step || !ACTIONS.has(step.type) || typeof step.id !== 'string') throw new Error('Unsupported verification step');
  }
  if (recipe.sideEffects === 'recipe-owned' && !Array.isArray(recipe.cleanup)) throw new Error('recipe-owned cases require cleanup');
}

async function evaluate(session, expression) {
  const result = await session.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result?.exceptionDetails) throw new Error('Browser evaluation failed');
  return result?.result?.value;
}

async function click(session, selector) {
  const document = await session.call('DOM.getDocument', { depth: 0 });
  const node = await session.call('DOM.querySelector', { nodeId: document.root.nodeId, selector });
  if (!node.nodeId) throw new Error(`Element not found: ${selector}`);
  const box = await session.call('DOM.getBoxModel', { nodeId: node.nodeId });
  const points = box.model?.content;
  if (!Array.isArray(points) || points.length < 8) throw new Error(`Element has no box: ${selector}`);
  const x = (points[0] + points[2] + points[4] + points[6]) / 4;
  const y = (points[1] + points[3] + points[5] + points[7]) / 4;
  await session.call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await session.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function snapshot(session) {
  return evaluate(session, `JSON.stringify({url:location.href,title:document.title,text:(document.body?.innerText||'').slice(0,2000)})`).then(JSON.parse);
}

async function runStep(step, session, sink) {
  const timeoutMs = Number.isSafeInteger(step.timeoutMs) && step.timeoutMs > 0 ? step.timeoutMs : 5000;
  if (step.type === 'navigate') {
    if (typeof step.url !== 'string' || !step.url) throw new Error('navigate requires url');
    const loaded = session.waitFor('Page.loadEventFired', undefined, timeoutMs);
    try {
      const navigation = await session.call('Page.navigate', { url: step.url });
      if (navigation?.errorText) throw new Error(`Navigation failed: ${navigation.errorText}`);
      await loaded;
    } catch (error) {
      await loaded.catch(() => undefined);
      throw error;
    }
  } else if (step.type === 'click') {
    await click(session, step.selector);
  } else if (step.type === 'wait-for') {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await evaluate(session, `Boolean(document.querySelector(${JSON.stringify(step.selector)}))`)) return;
      await sleep(100);
    }
    throw new Error(`Element not found before timeout: ${step.selector}`);
  } else if (step.type === 'assert-text') {
    if (typeof step.text !== 'string' || !step.text) throw new Error('assert-text requires text');
    if (!(await evaluate(session, `Boolean((document.body?.innerText||'').includes(${JSON.stringify(step.text)}))`))) throw new Error(`Text not found: ${step.text}`);
  } else if (step.type === 'snapshot') {
    const data = await snapshot(session);
    const ref = await sink.artifact(`snapshot-${step.id}`, `${JSON.stringify(data, null, 2)}\n`);
    return [ref];
  }
  return [];
}

export async function runRecipe(recipe, { session, sink }) {
  assertCase(recipe);
  const outcomes = [];
  let status = 'passed';
  for (const step of recipe.steps) {
    const startedAt = new Date().toISOString();
    try {
      const refs = await runStep(step, session, sink);
      const outcome = { id: step.id, type: step.type, status: 'passed', startedAt, endedAt: new Date().toISOString(), refs };
      outcomes.push(outcome);
      await sink.record(outcome);
    } catch (error) {
      status = error.message.startsWith('CDP') ? 'unknown' : 'failed';
      const outcome = { id: step.id, type: step.type, status, startedAt, endedAt: new Date().toISOString(), refs: [], error: { message: error.message } };
      outcomes.push(outcome);
      await sink.record(outcome);
      for (const skipped of recipe.steps.slice(outcomes.length)) await sink.record({ id: skipped.id, type: skipped.type, status: 'not-run', startedAt: new Date().toISOString(), endedAt: new Date().toISOString(), refs: [] });
      break;
    }
  }
  if (Array.isArray(recipe.cleanup)) {
    for (const step of recipe.cleanup) {
      try { await runStep(step, session, sink); }
      catch (error) { status = status === 'passed' ? 'failed' : status; await sink.record({ id: `cleanup:${step.id}`, type: step.type, status: 'failed', refs: [], error: { message: error.message } }); }
    }
  }
  return { status, outcomes };
}
