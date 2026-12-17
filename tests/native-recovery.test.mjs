import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { startNativeIntegration, declaredNativeNames, isHubTarget } from '../lib/native-host.mjs';

test('Hub discovery accepts both Antigravity 2.40+ HTTP and legacy HTTPS loopback windows while rejecting non-Hub or non-loopback targets', () => {
  const page = { type: 'page', title: '(2) Antigravity', url: 'http://127.0.0.1:5000/' };
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    for (const scheme of ['http', 'https']) {
      const origin = `${scheme}://${host}:5000`;
      assert.equal(isHubTarget({ ...page, url: origin }), true);
      assert.equal(isHubTarget({ ...page, title: '', url: `${origin}/c/fixture` }), true);
      assert.equal(isHubTarget({ ...page, title: '', url: `${origin}/customizations` }), true);
      assert.equal(isHubTarget({ ...page, title: '', url: `${origin}/onboarding` }), true);
      assert.equal(isHubTarget({ ...page, title: 'Local preview', url: origin }), false);
    }
  }
  assert.equal(isHubTarget({ ...page, type: 'iframe' }), false);
  assert.equal(isHubTarget({ ...page, url: 'not a URL' }), false);
  for (const url of ['http://localhost', 'http://localhost:0', 'http://example.org:5000', 'http://127.0.0.1.example.org:5000', 'https://example.org', 'http://user@localhost:5000', 'https://user@127.0.0.1:5000', 'ws://localhost:5000', 'file:///c/fixture']) {
    assert.equal(isHubTarget({ ...page, url }), false, url);
  }
});

test('same window reattaches after an updater changes the origin, debug endpoint, or switches from HTTPS to Antigravity 2.40 HTTP', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'agy-recovery-')), portFile = join(directory, 'port');
  writeFileSync(portFile, '12345\n');
  const originalFetch = globalThis.fetch, clients = [], origins = [];
  let capturedFallbackFetch = null, capturedFallbackReq = null;
  let target = { id: 'same-window', type: 'page', title: 'Conversation - Antigravity', url: 'https://127.0.0.1:5000/c/a', webSocketDebuggerUrl: 'ws://127.0.0.1:12345/devtools/page/a' };
  globalThis.fetch = async () => ({ json: async () => [target] });
  let stop;
  try {
    stop = startNativeIntegration({
      portFile,
      parseSessionData: () => ({}),
      onStatus: () => {},
      discover: async (origin, opts) => {
        origins.push(origin);
        capturedFallbackFetch = opts?.fallbackFetch || null;
        return ['sampleNativeName'];
      },
      connect: async endpoint => {
        const client = {
          endpoint,
          closed: false,
          calls: [],
          onEvent() {},
          socket: { addEventListener() {}, close() { client.closed = true; } },
          async send(method, params) {
            this.calls.push({ method, params });
            if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'frame' } } };
            if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 'script' };
            if (method === 'Runtime.evaluate' && String(params?.expression || '').includes('tryUrl')) {
              const val = await runInNewContext(params.expression, {
                fetch: async (url, init) => {
                  capturedFallbackReq = new Request(url, init);
                  return new Response(null, { status: 304 });
                }
              });
              return { result: { value: val } };
            }
            return { result: { value: false } };
          }
        };
        clients.push(client);
        return client;
      }
    });
    await stop.ready;
    assert.equal(clients.length, 1);
    target = { ...target, url: 'https://127.0.0.1:6000/c/a' };
    await stop.check();
    assert.equal(clients.length, 2);
    assert.equal(clients[0].closed, true);
    assert.deepEqual(origins, ['https://127.0.0.1:5000', 'https://127.0.0.1:6000']);
    target = { ...target, webSocketDebuggerUrl: 'ws://127.0.0.1:12345/devtools/page/b' };
    await stop.check();
    assert.equal(clients.length, 3);
    assert.equal(clients[1].closed, true);

    // Upgrading to Antigravity 2.40.0 switches both scheme (https -> http) and dynamic port.
    target = { ...target, url: 'http://127.0.0.1:7000/c/a' };
    await stop.check();
    assert.equal(clients.length, 4);
    assert.equal(clients[2].closed, true);
    assert.equal(origins.at(-1), 'http://127.0.0.1:7000');

    // Verify page-context fallbackFetch pins to the probed HTTP origin with same-origin and redirect:error
    assert.equal(typeof capturedFallbackFetch, 'function');
    const fbRes = await capturedFallbackFetch('http://127.0.0.1:7000', { 'If-None-Match': '"v240"' });
    assert.equal(fbRes.status, 304);
    assert.equal(capturedFallbackReq.url, 'http://127.0.0.1:7000/main.js');
    assert.equal(capturedFallbackReq.mode, 'same-origin');
    assert.equal(capturedFallbackReq.redirect, 'error');
    assert.equal(capturedFallbackReq.headers.get('If-None-Match'), '"v240"');

    // Same-origin navigation to / with a transient title stays matched; port change closes cleanly.
    target = { ...target, title: 'Loading', url: 'http://127.0.0.1:7000/' };
    await stop.check();
    const healthMatched = await stop.health();
    assert.equal(healthMatched.debugPortReached, true);
    assert.deepEqual(healthMatched.pageTargets, [{ title: 'Loading', matched: true }]);
    assert.equal(clients[3].closed, false);

    target = { ...target, url: 'http://127.0.0.1:7001/' };
    await stop.check();
    assert.deepEqual((await stop.health()).pageTargets, [{ title: 'Loading', matched: false }]);
    assert.equal(clients[3].closed, true);

    for (const client of clients) assert.ok(client.calls.some(c => c.method === 'Page.addScriptToEvaluateOnNewDocument'));
  } finally {
    await stop?.();
    globalThis.fetch = originalFetch;
    rmSync(directory, { recursive: true, force: true });
  }
});

test('component discovery includes lexical declarations without executing bundle text', () => {
  const source = 'var Alpha=1;const Beta=2,Gamma=3;let Delta=4;globalThis.sideEffect();';
  assert.deepEqual(declaredNativeNames(source), ['Alpha', 'Beta', 'Gamma', 'Delta']);
});

test('onMissingDebugPort triggers on missing/refused port before connection, ignores transient timeouts, and stops after debug port is ready', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-port-guard-'));
  const missingFile = join(dir, 'missing-port');
  const activeFile = join(dir, 'active-port');
  writeFileSync(activeFile, '12345\n');
  const originalFetch = globalThis.fetch;

  let stopMissing, stopTimeout, stopReady;
  try {
    let missingCalls = 0;
    stopMissing = startNativeIntegration({
      portFile: missingFile,
      parseSessionData: () => ({}),
      onStatus: () => {},
      onMissingDebugPort: () => { missingCalls++; }
    });
    await stopMissing.ready;
    assert.equal(missingCalls, 1, 'missing DevToolsActivePort file should notify onMissingDebugPort');

    globalThis.fetch = async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) });
    };
    let refusedCalls = 0;
    const stopRefused = startNativeIntegration({
      portFile: activeFile,
      parseSessionData: () => ({}),
      onStatus: () => {},
      onMissingDebugPort: () => { refusedCalls++; }
    });
    try {
      await stopRefused.ready;
      assert.equal(refusedCalls, 1, 'ECONNREFUSED before first connection should notify onMissingDebugPort');
    } finally {
      await stopRefused();
    }

    let fetchMode = 'timeout';
    globalThis.fetch = async () => {
      if (fetchMode === 'timeout') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      if (fetchMode === 'abort') throw Object.assign(new Error('Aborted'), { name: 'AbortError', code: 'ABORT_ERR' });
      if (fetchMode === 'refused') throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
      return { json: async () => [] };
    };
    let timeoutMissingCalls = 0;
    stopTimeout = startNativeIntegration({
      portFile: activeFile,
      parseSessionData: () => ({}),
      onStatus: () => {},
      onMissingDebugPort: () => { timeoutMissingCalls++; }
    });
    await stopTimeout.ready;
    fetchMode = 'abort';
    await stopTimeout.check();
    assert.equal(timeoutMissingCalls, 0, 'transient timeouts before connection must not trigger onMissingDebugPort');

    let readyCalls = 0, postReadyMissingCalls = 0;
    fetchMode = 'ok';
    stopReady = startNativeIntegration({
      portFile: activeFile,
      parseSessionData: () => ({}),
      onStatus: () => {},
      onDebugPortReady: () => { readyCalls++; },
      onMissingDebugPort: () => { postReadyMissingCalls++; }
    });
    await stopReady.ready;
    assert.equal(readyCalls, 1, 'successful /json/list poll should invoke onDebugPortReady');

    fetchMode = 'timeout';
    await stopReady.check();
    fetchMode = 'refused';
    await stopReady.check();
    assert.equal(postReadyMissingCalls, 0, 'subsequent timeout or ECONNREFUSED after debug port reached must not trigger onMissingDebugPort');
  } finally {
    await stopMissing?.();
    await stopTimeout?.();
    await stopReady?.();
    globalThis.fetch = originalFetch;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('startNativeIntegration degrades gracefully and still injects Powertools when bundle discovery fails or /main.js is renamed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-discover-degraded-'));
  const portFile = join(dir, 'port');
  writeFileSync(portFile, '12345\n');
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async () => ({
    json: async () => [
      { id: 'win-1', type: 'page', title: 'Antigravity', url: 'https://127.0.0.1:5000/c/conv-1', webSocketDebuggerUrl: 'ws://127.0.0.1:12345/devtools/page/win-1' }
    ]
  });
  let stop;
  try {
    stop = startNativeIntegration({
      portFile,
      parseSessionData: () => ({}),
      onStatus: () => {},
      discover: async () => { throw new Error('HTTP 404 Not Found: /main.js'); },
      connect: async () => ({
        onEvent() {},
        socket: { addEventListener() {}, close() {} },
        async send(method, params) {
          calls.push({ method, params });
          if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'frame-1' } } };
          if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 'script-1' };
          return { result: { value: { healthy: true, nativeComponents: false } } };
        }
      })
    });
    await stop.ready;
    const injected = calls.find(c => c.method === 'Page.addScriptToEvaluateOnNewDocument');
    assert.ok(injected, 'Powertools bootstrap must still be injected when discover() fails');
    assert.ok(String(injected.params?.source || '').includes('__agyResolveNativeBindings([])'));
  } finally {
    await stop?.();
    globalThis.fetch = originalFetch;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('poll() recovery check skips re-injecting nativeSource when globalThis.__agyCompatibilityError is set', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-compat-guard-'));
  const portFile = join(dir, 'port');
  writeFileSync(portFile, '12345\n');
  const originalFetch = globalThis.fetch;
  const evalExpressions = [];
  globalThis.fetch = async () => ({
    json: async () => [
      { id: 'win-compat', type: 'page', title: 'Antigravity', url: 'http://127.0.0.1:5000/c/conv-1', webSocketDebuggerUrl: 'ws://127.0.0.1:12345/devtools/page/win-compat' }
    ]
  });
  let stop;
  try {
    stop = startNativeIntegration({
      portFile,
      parseSessionData: () => ({}),
      onStatus: () => {},
      discover: async () => [],
      connect: async () => ({
        onEvent() {},
        socket: { addEventListener() {}, close() {} },
        async send(method, params) {
          if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'frame-1' } } };
          if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 'script-1' };
          if (method === 'Runtime.evaluate') {
            const expr = String(params?.expression || '');
            evalExpressions.push(expr);
            if (expr.includes('!globalThis.__agyCompatibilityError')) {
              const shouldRestore = runInNewContext(expr, {
                location: { origin: 'http://127.0.0.1:5000' },
                document: { readyState: 'complete' },
                __agyCompatibilityError: 'Simulated fatal compatibility error'
              });
              return { result: { value: shouldRestore } };
            }
          }
          return { result: { value: false } };
        }
      })
    });
    await stop.ready;
    const countAfterAttach = evalExpressions.length;
    await stop.check();
    const pollChecks = evalExpressions.slice(countAfterAttach);
    assert.equal(pollChecks.length, 1, 'poll() must only evaluate the lightweight check and must NOT re-evaluate 350KB nativeSource');
    assert.ok(pollChecks[0].includes('!globalThis.__agyCompatibilityError'));
  } finally {
    await stop?.();
    globalThis.fetch = originalFetch;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('fallbackFetch transfers >512KB bundles in chunks and poll() bypasses failing HTTP_PROXY on loopback /json/list', async () => {
  const { createServer } = await import('node:http');
  const dir = mkdtempSync(join(tmpdir(), 'agy-chunk-proxy-'));
  const portFile = join(dir, 'port');
  const bigBundle = 'var Alpha = 1;\n' + '//'.padEnd(600 * 1024, 'x') + '\nfunction Beta() {}\n';
  let capturedFallback = null;
  const pageGlobals = {};

  const cdpHttp = createServer((req, res) => {
    if (req.url === '/json/list') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify([
        { id: 'win-2412', type: 'page', title: 'Antigravity', url: 'http://127.0.0.1:5100/c/conv-1', webSocketDebuggerUrl: 'ws://127.0.0.1:5100/devtools/page/win-2412' }
      ]));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise(resolve => cdpHttp.listen(0, '127.0.0.1', resolve));
  const cdpPort = cdpHttp.address().port;
  writeFileSync(portFile, `${cdpPort}\n`);

  const originalFetch = globalThis.fetch;
  const prevProxy = process.env.HTTP_PROXY;
  process.env.HTTP_PROXY = 'http://127.0.0.1:1';
  // Simulate globalThis.fetch failing because HTTP_PROXY hijacked 127.0.0.1 without NO_PROXY
  globalThis.fetch = async () => { throw new Error('Proxy ECONNREFUSED 127.0.0.1:1'); };

  let stop;
  let sliceCalls = 0;
  try {
    stop = startNativeIntegration({
      portFile,
      parseSessionData: () => ({}),
      onStatus: () => {},
      discover: async (_origin, opts) => {
        capturedFallback = opts?.fallbackFetch || null;
        return ['Alpha', 'Beta'];
      },
      connect: async () => ({
        onEvent() {},
        socket: { addEventListener() {}, close() {} },
        async send(method, params) {
          if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'f1' } } };
          if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 's1' };
          if (method === 'Runtime.evaluate') {
            const expr = String(params?.expression || '');
            if (expr.includes('__agyBundleTmp_')) {
              if (expr.includes('.slice(')) sliceCalls += 1;
              const val = await runInNewContext(expr, {
                globalThis: pageGlobals,
                fetch: async () => new Response(bigBundle, { status: 200, headers: { etag: '"v2412"' } })
              });
              return { result: { value: val } };
            }
            if (expr.includes('navigator.userAgent')) {
              return { result: { value: { ua: 'Antigravity/2.41.2', isHub: true, sshKind: '', sshHost: '', title: 'Antigravity' } } };
            }
          }
          return { result: { value: false } };
        }
      })
    });
    await stop.ready;
    assert.equal(typeof capturedFallback, 'function', 'direct httpGet(agent:false) must bypass broken HTTP_PROXY on loopback');
    const res = await capturedFallback('http://127.0.0.1:5100', {});
    assert.equal(res.status, 200);
    assert.equal(res.source.length, bigBundle.length);
    assert.equal(res.source, bigBundle);
    assert.equal(sliceCalls, 2, '600KB bundle must be transferred in 2 x 512KB slices');
    assert.deepEqual(Object.keys(pageGlobals), [], 'temporary globalThis bundle slot must be cleaned up in finally');
  } finally {
    await stop?.();
    await new Promise(resolve => cdpHttp.close(resolve));
    globalThis.fetch = originalFetch;
    if (prevProxy === undefined) delete process.env.HTTP_PROXY;
    else process.env.HTTP_PROXY = prevProxy;
    rmSync(dir, { recursive: true, force: true });
  }
});


