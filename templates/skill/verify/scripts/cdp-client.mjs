// scaffold-stamp: agent-scaffold/templates/skill/verify/scripts/cdp-client.mjs@{{template-commit}}

const DEFAULT_TIMEOUT_MS = 5000;

function endpointUrl(endpoint, path) {
  const url = new URL(endpoint);
  url.pathname = path;
  url.search = '';
  url.hash = '';
  return url;
}

async function json(fetchImpl, url) {
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`CDP HTTP ${response.status}`);
  return response.json();
}

export async function discoverTargets({ endpoint = process.env.VERIFY_CDP, fetchImpl = fetch, targetId, targetUrl } = {}) {
  if (!endpoint) throw new Error('CDP endpoint is required; pass --cdp or set VERIFY_CDP');
  const version = await json(fetchImpl, endpointUrl(endpoint, '/json/version'));
  const listed = await json(fetchImpl, endpointUrl(endpoint, '/json/list'));
  if (!Array.isArray(listed)) throw new Error('CDP target list is not an array');
  const pages = listed.filter((item) => item?.type === 'page' && typeof item.webSocketDebuggerUrl === 'string');
  const candidates = targetId
    ? pages.filter((item) => item.id === targetId)
    : targetUrl
      ? pages.filter((item) => item.url === targetUrl)
      : pages;
  if (candidates.length !== 1) throw new Error(candidates.length === 0 ? 'No matching CDP page target' : 'Multiple CDP page targets; pass --target-id');
  const page = candidates[0];
  return {
    endpoint: new URL(endpoint).origin,
    browser: typeof version?.Browser === 'string' ? version.Browser : 'unknown',
    target: { id: page.id, url: page.url, title: page.title ?? '', webSocketDebuggerUrl: page.webSocketDebuggerUrl },
  };
}

function listen(socket, type, handler) {
  if (typeof socket.addEventListener === 'function') socket.addEventListener(type, handler);
  else socket.on(type, handler);
}

export function connectCdp(webSocketDebuggerUrl, { WebSocketCtor = WebSocket, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocketCtor(webSocketDebuggerUrl);
    const pending = new Map();
    const events = new Map();
    let nextId = 1;
    let closed = false;
    let settled = false;
    const connectionTimer = setTimeout(() => fail(new Error('CDP connection timeout')), timeoutMs);

    const fail = (error) => {
      closed = true;
      clearTimeout(connectionTimer);
      for (const item of pending.values()) { clearTimeout(item.timer); item.reject(error); }
      pending.clear();
      for (const listeners of events.values()) {
        for (const item of listeners) { clearTimeout(item.timer); item.reject(error); }
      }
      events.clear();
      if (!settled) { settled = true; reject(error); }
      if (socket.readyState === 1 || socket.readyState === 0) socket.close();
    };
    const onMessage = async (event) => {
      let message;
      try {
        const raw = typeof event.data === 'string' ? event.data : await new Response(event.data).text();
        message = JSON.parse(raw);
      } catch {
        fail(new Error('Malformed CDP message'));
        return;
      }
      if (message.id != null) {
        const item = pending.get(message.id);
        if (!item) return;
        pending.delete(message.id);
        clearTimeout(item.timer);
        if (message.error) item.reject(new Error(`CDP ${message.error.message ?? 'error'}`));
        else item.resolve(message.result);
        return;
      }
      for (const [name, listeners] of events) {
        if (message.method !== name) continue;
        for (const listener of [...listeners]) if (!listener.predicate || listener.predicate(message.params)) {
          listeners.delete(listener);
          clearTimeout(listener.timer);
          listener.resolve(message.params);
        }
      }
    };
    listen(socket, 'message', onMessage);
    listen(socket, 'error', () => fail(new Error('CDP WebSocket error')));
    listen(socket, 'close', () => fail(new Error('CDP WebSocket closed')));
    listen(socket, 'open', () => {
      if (closed || settled) return;
      clearTimeout(connectionTimer);
      settled = true;
      resolve({
      call(method, params = {}) {
        if (closed) return Promise.reject(new Error('CDP session is closed'));
        const id = nextId++;
        return new Promise((callResolve, callReject) => {
          const timer = setTimeout(() => { pending.delete(id); callReject(new Error(`CDP timeout: ${method}`)); }, timeoutMs);
          pending.set(id, { resolve: callResolve, reject: callReject, timer });
          socket.send(JSON.stringify({ id, method, params }));
        });
      },
      waitFor(method, predicate, waitTimeoutMs = timeoutMs) {
        if (closed) return Promise.reject(new Error('CDP session is closed'));
        return new Promise((eventResolve, eventReject) => {
          const timer = setTimeout(() => {
            const listeners = events.get(method);
            listeners?.delete(item);
            eventReject(new Error(`CDP event timeout: ${method}`));
          }, waitTimeoutMs);
          const item = { predicate, resolve: eventResolve, reject: eventReject, timer };
          if (!events.has(method)) events.set(method, new Set());
          events.get(method).add(item);
        });
      },
      close() {
        fail(new Error('CDP session closed'));
      },
      });
    });
  });
}
