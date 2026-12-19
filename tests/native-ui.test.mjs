import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../lib/native-ui.js', import.meta.url), 'utf8');

function page(ready = false) {
  const callbacks = new Map();
  const nodes = [];
  const node = () => ({
    dataset: {}, isConnected: false,
    append(child) { child.isConnected = true; },
    setAttribute() {}, addEventListener() {}, remove() { this.isConnected = false; }
  });
  const attrs = new Set();
  const document = {
    readyState: ready ? 'complete' : 'loading',
    head: ready ? node() : null, body: ready ? node() : null,
    documentElement: { toggleAttribute(name, force) { if (force === undefined ? !attrs.has(name) : force) attrs.add(name); else attrs.delete(name); }, removeAttribute(name) { attrs.delete(name); }, hasAttribute(name) { return attrs.has(name); } },
    createElement() { const element = node(); nodes.push(element); return element; },
    addEventListener(event, callback) { if (!callbacks.has(event)) callbacks.set(event, []); callbacks.get(event).push(callback); },
    querySelectorAll() { return []; },
    querySelector() { return null; }
  };
  const context = vm.createContext({
    document, location: { pathname: '/' }, AbortController,
    React: { createElement() { return {}; } }, ReactDOM: { createRoot() { throw new Error('No DOM roots expected'); } }, HC() {},
    __agyNativeAdapter: { wrap() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {}
  });
  return { context, document, nodes, callbacks, node };
}

test('new-document injection waits for head and body and initializes exactly once', () => {
  const p = page();
  vm.runInContext(source, p.context);
  vm.runInContext(source, p.context);
  assert.equal(p.nodes.length, 0);
  assert.equal(p.context.__agyPowertools, undefined);
  assert.equal(p.callbacks.get('DOMContentLoaded').length, 1);
  p.document.head = p.node(); p.document.body = p.node();
  p.callbacks.get('DOMContentLoaded')[0]();
  assert.equal(p.context.__agyPowertools.status.healthy, true);
  assert.equal(p.context.__agyPowertoolsPending, undefined);
  assert.equal(p.nodes.length, 1);
  vm.runInContext(source, p.context);
  assert.equal(p.nodes.length, 1);
});

test('already-loaded injection initializes without waiting and disposes cleanly', () => {
  const p = page(true);
  vm.runInContext(source, p.context);
  assert.equal(p.callbacks.has('DOMContentLoaded'), false);
  assert.equal(p.context.__agyPowertools.status.healthy, true);
  assert.equal(p.document.documentElement.hasAttribute('data-agy-keep-outline'), true);
  p.context.__agyPowertools.dispose();
  assert.equal(p.context.__agyPowertools, undefined);
  assert.equal(p.document.documentElement.hasAttribute('data-agy-keep-outline'), false);
  assert.ok(p.nodes.every(n => !n.isConnected));
});

test('multi-pane conversations with multiple composers stay healthy without triggering reload loops', () => {
  const p = page(true);
  p.context.location.pathname = '/c/conv-1';
  const renderedRings = [];
  p.context.ReactDOM = { createRoot(mount) { renderedRings.push(mount); return { render() {}, unmount() {} }; } };
  p.context.getComputedStyle = () => ({ display: 'flex' });
  const makeComposerTrigger = () => {
    const parent = { insertBefore(child) { child.isConnected = true; } };
    return { isConnected: true, parentElement: parent, nextSibling: null, closest: sel => sel === '.surface-composer-card' ? {} : null };
  };
  const twoTriggers = [makeComposerTrigger(), makeComposerTrigger()];
  let ringNodes = [{}, {}];
  p.document.querySelectorAll = sel => {
    if (sel === '[data-testid="model-selector-trigger"]') return twoTriggers;
    if (sel === '[data-testid="agy-context-ring-trigger"]') return ringNodes;
    return [];
  };
  p.context.__agyInitialSettings = { enabled: true, contextRing: true };
  vm.runInContext(source, p.context);
  assert.equal(renderedRings.length, 2);
  assert.equal(p.context.__agyPowertools.status.healthy, true);
  p.context.__agyPowertools.dispose();
});

test('side-question and split-pane composers fetch and render independent context and telemetry per cascadeId', async () => {
  const p = page(true);
  p.context.location.pathname = '/c/main-conv';
  const renderedByMount = new Map();
  const mountOrder = [];
  p.context.React = { createElement: (type, props, ...children) => ({ type, props, children }) };
  p.context.ReactDOM = {
    createRoot(mount) {
      mountOrder.push(mount);
      return {
        render(el) { renderedByMount.set(mount, el); },
        unmount() {}
      };
    }
  };
  p.context.getComputedStyle = () => ({ display: 'flex' });
  const makeComposerTrigger = cid => {
    const parent = { insertBefore(child) { child.isConnected = true; } };
    const card = { cid };
    return { cid, isConnected: true, parentElement: parent, nextSibling: null, closest: sel => sel === '.surface-composer-card' ? card : null };
  };
  const mainTrigger = makeComposerTrigger('main-conv');
  const btwTrigger = makeComposerTrigger('btw-conv');
  p.context.__agyNativeAdapter.wrap = el => el;
  p.context.__agyNativeAdapter.composerCascadeId = el => el?.cid || '';
  const stateRequests = [];
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    if (req.method === 'settings.get') {
      queueMicrotask(() => p.context.__agyPowertoolsReceive(req.id, { enabled: true, contextRing: true, speedStats: true }));
      return;
    }
    if (req.method === 'state') {
      stateRequests.push(req.conversationId);
      const reply = req.conversationId === 'btw-conv'
        ? { conversationId: 'btw-conv', contextWindow: { usedPercent: 80.4, usedTokens: 632000, maxTokens: 786432, categories: [] }, telemetry: { tps: 38, latestTps: 60.4 }, turns: [], requests: [] }
        : { conversationId: 'main-conv', contextWindow: { usedPercent: 78.2, usedTokens: 615000, maxTokens: 786432, categories: [] }, telemetry: { tps: 38, latestTps: 51.7 }, turns: [], requests: [] };
      queueMicrotask(() => p.context.__agyPowertoolsReceive(req.id, reply));
      return;
    }
    queueMicrotask(() => p.context.__agyPowertoolsReceive(req.id, {}));
  };
  p.document.querySelectorAll = sel => {
    if (sel === '[data-testid="model-selector-trigger"]') return [mainTrigger, btwTrigger];
    if (sel === '[data-testid="agy-context-ring-trigger"]') return [{}, {}];
    return [];
  };
  p.context.__agyInitialSettings = { enabled: true, contextRing: true, speedStats: true };
  vm.runInContext(source, p.context);
  await new Promise(r => setTimeout(r, 40));
  assert.ok(stateRequests.includes('main-conv'));
  assert.ok(stateRequests.includes('btw-conv'));
  assert.equal(mountOrder.length, 2);
  const mainData = renderedByMount.get(mountOrder[0])?.props?.data;
  const btwData = renderedByMount.get(mountOrder[1])?.props?.data;
  assert.equal(mainData?.conversationId, 'main-conv');
  assert.equal(mainData?.contextWindow?.usedPercent, 78.2);
  assert.equal(btwData?.conversationId, 'btw-conv');
  assert.equal(btwData?.contextWindow?.usedPercent, 80.4);
  assert.equal(btwData?.telemetry?.latestTps, 60.4);
  assert.equal(p.context.__agyPowertools.status.healthy, true);
  p.context.__agyPowertools.dispose();
});

test('native settings button is always preserved untouched without account-switcher injection', () => {
  const p = page(true);
  const mountedNodes = [];
  const settingsBtn = {
    isConnected: true,
    parentElement: {
      children: [],
      insertBefore(node, before) {
        node.isConnected = true;
        mountedNodes.push({ node, before });
      }
    }
  };
  p.context.ReactDOM = { createRoot() { return { render() {}, unmount() {} }; } };
  p.context.__agyNativeAdapter.installPage = () => true;
  p.context.__agyPanels = () => ({ Page: () => null, Sidebar: () => null, dispose() {} });
  p.document.querySelector = sel => sel === '[data-testid="settings-button"]' ? settingsBtn : null;
  p.context.__agyInitialSettings = { enabled: true };
  vm.runInContext(source, p.context);
  assert.equal(mountedNodes.length, 0);
  assert.equal(p.document.documentElement.hasAttribute('data-agy-account-switcher'), false);
  p.context.__agyPowertools.dispose();
});

test('renderRoot does not repeatedly call insertBefore when before equals existing mount', () => {
  const p = page(true);
  let insertCount = 0;
  const link = { isConnected: true, nextSibling: null };
  const parent = {
    insertBefore(node) {
      insertCount++;
      node.isConnected = true;
      link.nextSibling = node;
    }
  };
  link.parentElement = parent;
  let observerCb = null;
  p.context.MutationObserver = class {
    constructor(cb) { observerCb = cb; }
    observe() {}
    disconnect() {}
  };
  let scheduled = null;
  p.context.setTimeout = cb => { scheduled = cb; return 1; };
  p.context.ReactDOM = { createRoot() { return { render() {}, unmount() {} }; } };
  p.context.__agyNativeAdapter.installPage = () => true;
  p.context.__agyPanels = () => ({ Page: () => null, Sidebar: () => null, dispose() {} });
  p.document.querySelector = sel => sel === 'a[href="/customizations"]' ? link : null;
  p.context.__agyInitialSettings = { enabled: true };
  vm.runInContext(source, p.context);
  assert.equal(insertCount, 1);
  // Trigger a second mount cycle after link.nextSibling points to entry.mount
  observerCb?.([{ target: { closest: () => null } }]);
  scheduled?.();
  assert.equal(insertCount, 1);
  p.context.__agyPowertools.dispose();
});

test('Powertools sidebar entry repositions after /customizations once /customizations mounts later', () => {
  const p = page(true);
  const children = [];
  const syncSiblings = () => {
    for (let i = 0; i < children.length; i++) children[i].nextSibling = children[i + 1] || null;
  };
  let insertCount = 0;
  const navContainer = {
    isConnected: true,
    insertBefore(node, before) {
      insertCount++;
      const existingIdx = children.indexOf(node);
      if (existingIdx >= 0) children.splice(existingIdx, 1);
      node.isConnected = true;
      if (before && children.includes(before)) children.splice(children.indexOf(before), 0, node);
      else children.push(node);
      syncSiblings();
    }
  };
  const newChat = { id: 'new-chat', isConnected: true, parentElement: navContainer, nextSibling: null };
  children.push(newChat);
  let custLink = null;
  let observerCb = null;
  let scheduled = null;
  p.context.MutationObserver = class {
    constructor(cb) { observerCb = cb; }
    observe() {}
    disconnect() {}
  };
  p.context.setTimeout = cb => { scheduled = cb; return 1; };
  p.context.ReactDOM = { createRoot() { return { render() {}, unmount() {} }; } };
  p.context.__agyNativeAdapter.installPage = () => true;
  p.context.__agyPanels = () => ({ Page: () => null, Sidebar: () => null, dispose() {} });
  p.document.querySelector = sel => {
    if (sel === 'a[href="/customizations"]') return custLink;
    if (sel === '[data-testid="sidebar-navigation-items"]') return navContainer;
    return null;
  };
  p.context.__agyInitialSettings = { enabled: true };
  vm.runInContext(source, p.context);
  assert.equal(children.length, 2);
  assert.equal(children[1].dataset.agyPowertoolsRoot, 'management');

  // Now native React mounts Automations and Customizations after Powertools
  const automations = { id: 'auto', isConnected: true, parentElement: navContainer, nextSibling: null };
  custLink = { id: 'cust', isConnected: true, parentElement: navContainer, nextSibling: null };
  children.push(automations, custLink);
  syncSiblings();
  observerCb?.([{ target: { closest: () => null } }]);
  scheduled?.();
  assert.deepEqual(children.map(c => c.id || c.dataset?.agyPowertoolsRoot), ['new-chat', 'auto', 'cust', 'management']);
  const countAfterMove = insertCount;

  // Next mount tick must be a no-op (no flicker loop)
  observerCb?.([{ target: { closest: () => null } }]);
  scheduled?.();
  assert.equal(insertCount, countAfterMove);

  p.context.__agyPowertools.dispose();
  assert.equal(children.find(c => c.dataset?.agyPowertoolsRoot === 'management')?.isConnected, false);
});

test('native-bindings resolves 2.34.0 notification hook without type:"add" and provides fallback when absent', () => {
  const bindingsSource = readFileSync(new URL('../lib/native-bindings.js', import.meta.url), 'utf8');
  const makeEnv = (toastHook, jcImpl = null) => {
    const Sy = () => null; Sy.displayName = 'CompactTooltipBaseUi';
    const ctx = vm.createContext({
      React: {},
      createFileRoute: () => opts => opts,
      HC: () => ({ defaultOpen: 1, matchTriggerWidth: 1, disableMobileSheet: 1 }),
      IC: () => ({ startDragTracking: 1, tag: 'popover-trigger-element', asChild: 1 }),
      JC: jcImpl || (() => ({ scrollContainerClassName: 1, arrowNavigable: 1, matchTriggerWidth: 1 })),
      KC: () => ({ asChild: 1, isMobile: 1, setIsOpen: 1 }),
      GC: () => ({ tooltipPlace: 1, secondaryAction: 1, tag: 'main-row-trigger' }),
      Uy: () => ({ paddingClassName: 1, computedAriaLabel: 1, asChild: 1 }),
      XP: () => ({ onCheckedChange: 1, desc: 'aria-describedby', role:"switch" }),
      UP: ({label: a}) => ({ rightElement: a, extraContent: 1, descriptionId: 1 }),
      TP: () => 'agy-card bg-transparent rounded-xl border border-border overflow-hidden divide-y divide-border',
      VP: () => ({ headerRight: 1, defaultCollapsed: 1, forceExpanded: 1 }),
      dq: ({name: a}) => ({ cls: 'google-symbols', kind: 'Icon', a }),
      k0: ({trigger: a}) => ({ triggerVisible: a, onCollapseComplete: 1, defaultExpanded: 1 }),
      Sy,
      kT: () => ({ ownsHighlight: 1, onHighlightExit: 1, onSearchQueryChange: 1 }),
      lT: () => ({ asChild: 1, openOnHover: 1, closeDelay: 1, attr: "data-no-drag" }),
      mT: () => ({ collisionBoundary: 1, pad: 1, alignOffset: 1, keepMounted: 1 }),
      nT: () => ({ highlighted: 1, selected: 1, action: 1, description: 1, managedHighlight: 1 }),
      HU: s => s.sourceTrajectoryStepInfo?.stepIndex,
      Kc: x => x,
      resolveFn: () => { const c = Kc(Proto.CascadeConfigSchema, { lookupCustomModelInfo: 1, customModelInfoOverride: 1, checkpointConfig: void 0 }); return c; },
      segmentFn: () => ({ getStepRendererConfig: 1, hasBeenCollapsed: 1, leadingSteps: 1 }),
      menuFn: function m(a,{onRenameClick:b}) { return { b, onRestoreClick: 1, onCreateGroup: 1 }; },
      Proto: { CascadeConfigSchema: {} },
      Wb: x => { const o = Object.create(null); o.$typeName=x.members+'oneof'; return o; },
      IJ: s => { const x = {}; x._dirtyElements=1; x._dirtyLeaves=1; x._parsed=!0; return JSON.parse(s); },
      LN: s => JSON.stringify({ version:1, singleParagraph: s, type:"root" }),
      ...(toastHook ? { kn: toastHook } : {})
    });
    vm.runInContext(`resolveFn = function(checkpointConfig=void 0){ const x=Kc(Proto.CascadeConfigSchema, checkpointConfig); return { lookupCustomModelInfo: x, customModelInfoOverride: 1 }; };`, ctx);
    vm.runInContext(bindingsSource, ctx);
    return ctx.__agyResolveNativeBindings([]);
  };

  // 2.34.0 style (action creator Mqa instead of inline type:"add")
  const toast234 = function () { return ({ autoDismissMs: m, plainTextFallback: p, primaryActionLabel: l }) => b.showNotification({ primaryActionLabel: l, autoDismissMs: m, plainTextFallback: p }); };
  const resolved234 = makeEnv(toast234);
  assert.equal(resolved234.names.um, 'kn');
  assert.equal(resolved234.bindings.um, toast234);

  // Absent toast hook degrades gracefully to self-contained fallback without throwing
  const resolvedNoToast = makeEnv(null);
  assert.equal(resolvedNoToast.names.um, undefined);
  assert.equal(typeof resolvedNoToast.bindings.um, 'function');
  assert.ok(resolvedNoToast.degraded.includes('um'));

  // 2.35.0 style JC
  const jc235 = function LQ({ arrowNavigable: l, matchTriggerWidth: k, collisionAvoidance: n }) { const y = { contentRef: {} }; y.contentRef.current = l || k || n; return y; };
  const resolved235 = makeEnv(toast234, jc235);
  assert.equal(resolved235.names.JC, 'JC');
  assert.equal(resolved235.bindings.JC, jc235);
});

test('overview mounts both progress and overviewQuota in stable order without insertBefore ping-pong', async () => {
  const p = page(true);
  p.context.location.pathname = '/c/conv-ov';
  const children = [];
  let insertCount = 0;
  const syncSiblings = () => {
    for (let i = 0; i < children.length; i++) children[i].nextSibling = children[i + 1] || null;
  };
  const overview = {
    isConnected: true,
    insertBefore(node, before) {
      insertCount++;
      const idx = children.indexOf(node);
      if (idx >= 0) children.splice(idx, 1);
      node.isConnected = true;
      if (before && children.includes(before)) children.splice(children.indexOf(before), 0, node);
      else children.push(node);
      syncSiblings();
    }
  };
  let observerCb = null;
  let scheduled = null;
  p.context.MutationObserver = class {
    constructor(cb) { observerCb = cb; }
    observe() {}
    disconnect() {}
  };
  p.context.setTimeout = cb => { scheduled = cb; return 1; };
  p.context.ReactDOM = { createRoot() { return { render() {}, unmount() {} }; } };
  p.context.__agyNativeAdapter.installPage = () => true;
  p.context.__agyPanels = () => ({ Page: () => null, Sidebar: () => null, Progress: () => null, OverviewQuota: () => null, dispose() {} });
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    if (req.method === 'settings.get') {
      queueMicrotask(() => p.context.__agyPowertoolsReceive(req.id, { enabled: true, progress: true, overviewQuota: true }));
      return;
    }
    if (req.method === 'state') {
      queueMicrotask(() => p.context.__agyPowertoolsReceive(req.id, { conversationId: 'conv-ov', turns: [], requests: [], progress: { status: 'complete', tasks: [] } }));
      return;
    }
    queueMicrotask(() => p.context.__agyPowertoolsReceive(req.id, {}));
  };
  p.document.querySelector = sel => sel === '[data-testid="overview-panel"]' ? overview : null;
  p.context.__agyInitialSettings = { enabled: true, progress: true, overviewQuota: true };
  vm.runInContext(source, p.context);
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.equal(children.map(c => c.dataset.agyPowertoolsRoot).join(','), 'progress,overview-quota');
  const stableCount = insertCount;
  // Re-trigger mount cycles multiple times -> zero extra insertBefore mutations
  for (let i = 0; i < 4; i++) {
    observerCb?.([{ target: { closest: () => null } }]);
    scheduled?.();
  }
  assert.equal(insertCount, stableCount);
  p.context.__agyPowertools.dispose();
});

test('refreshAccount handles out-of-order concurrency, failure retry without 60s lockout, missing buckets, and loadDashboard(true) override', async () => {
  const p = page(true);
  let capturedEnv = null;
  const calls = [];
  const quotaCalls = [];
  let pendingFirstQuota = null;
  let quotaMode = 'stall-first';
  let pendingDashboard = null;
  let stallFirstDashboard = true;

  p.context.ReactDOM = { createRoot() { return { render() {}, unmount() {} }; } };
  p.context.__agyNativeAdapter.installPage = () => true;
  p.context.__agyNativeAdapter.capabilities = () => ({
    email: 'alice@example.com',
    name: 'Alice',
    plan: 'Google AI Ultra',
    planId: 'g1-ultra-tier'
  });
  p.context.__agyNativeAdapter.service = () => ({
    retrieveUserQuotaSummary: opts => {
      quotaCalls.push(opts || {});
      if (quotaMode === 'stall-first') {
        quotaMode = 'fresh-second';
        return new Promise(resolve => { pendingFirstQuota = resolve; });
      }
      if (quotaMode === 'fresh-second') {
        quotaMode = 'normal';
        return Promise.resolve({
          response: {
            groups: [
              { displayName: 'Missing Buckets Group' },
              {
                displayName: 'Gemini Models',
                buckets: [
                  { bucketId: 'g-5h', window: '5h', remaining: { case: 'remainingFraction', value: 0.42 }, resetTime: { seconds: 1800000000n } },
                  { bucketId: 'g-untouched', window: 'weekly', remaining: { case: 'remainingFraction', value: 1 }, resetTime: { seconds: 1800600000n }, description: '' },
                  { bucketId: 'g-off', window: '5h', remaining: { case: 'remainingFraction', value: 0 }, disabled: true }
                ]
              }
            ]
          }
        });
      }
      if (quotaMode === 'fail-once') {
        quotaMode = 'normal';
        return Promise.reject(new Error('network blip'));
      }
      return Promise.resolve({
        response: {
          groups: [{
            displayName: 'Gemini Models',
            buckets: [{ bucketId: 'g-5h', window: '5h', remaining: { case: 'remainingFraction', value: 0.66 }, resetTime: null }]
          }]
        }
      });
    }
  });
  p.context.__agyPanels = env => {
    capturedEnv = env;
    return { Page: () => null, Sidebar: () => null, dispose() {} };
  };
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    calls.push(req);
    if (req.method === 'dashboard' && stallFirstDashboard && !req.force) {
      stallFirstDashboard = false;
      pendingDashboard = () => p.context.__agyPowertoolsReceive(req.id, { requests: [{ id: 'stale-dash' }] });
      return;
    }
    queueMicrotask(() => {
      if (req.method === 'settings.get') {
        p.context.__agyPowertoolsReceive(req.id, { enabled: true });
      } else if (req.method === 'dashboard') {
        p.context.__agyPowertoolsReceive(req.id, { requests: [{ id: req.force ? 'fresh-dash' : 'normal-dash' }] });
      } else {
        p.context.__agyPowertoolsReceive(req.id, { ok: true, estimates: [] });
      }
    });
  };
  p.context.__agyInitialSettings = { enabled: true };
  vm.runInContext(source, p.context);
  await new Promise(r => setTimeout(r, 20));
  assert.ok(capturedEnv);
  assert.ok(pendingFirstQuota, 'Initial passive refreshAccount should be in-flight');

  // 1. Trigger forced refreshAccount(true) while passive refresh is still pending
  await capturedEnv.refreshAccount(true);
  // Fresh forced value (0.42) applied; groups sanitized in quota.observe (missing buckets survived, disabled filtered, untouched 100% description:'' stripped)
  assert.equal(p.context.__agyPowertools.account.groups[1].buckets[0].remaining.value, 0.42);
  const lastObs = calls.filter(c => c.method === 'quota.observe').at(-1);
  assert.equal(lastObs.groups.length, 2);
  assert.deepEqual(lastObs.groups[0].buckets, []);
  assert.equal(lastObs.groups[1].buckets.length, 2);
  assert.equal(lastObs.groups[1].buckets[1].resetTimeMs, null);

  // Now resolve the stale first passive request with 0.99 -> MUST NOT overwrite 0.42!
  pendingFirstQuota({
    response: {
      groups: [{ displayName: 'Gemini Models', buckets: [{ bucketId: 'g-5h', window: '5h', remaining: { case: 'remainingFraction', value: 0.99 }, resetTime: null }] }]
    }
  });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(p.context.__agyPowertools.account.groups[1].buckets[0].remaining.value, 0.42);

  // 2. Failed retrieveUserQuotaSummary propagates error without locking out immediate retry
  quotaMode = 'fail-once';
  await assert.rejects(() => capturedEnv.refreshAccount(true), /network blip/);
  await capturedEnv.refreshAccount(true);
  assert.equal(p.context.__agyPowertools.account.groups[0].buckets[0].remaining.value, 0.66);

  // 3. loadDashboard(true) while loadDashboard(false) is in-flight MUST NOT be swallowed, and stale dashboard(false) MUST NOT overwrite dashboard(true)
  const passiveDash = capturedEnv.loadDashboard(false);
  const forcedDash = capturedEnv.loadDashboard(true);
  await forcedDash;
  assert.equal(p.context.__agyPowertools.dashboard.requests[0].id, 'fresh-dash');
  pendingDashboard();
  await passiveDash;
  assert.equal(p.context.__agyPowertools.dashboard.requests[0].id, 'fresh-dash');
  assert.ok(quotaCalls.some(c => c.forceRefresh === true));

  p.context.__agyPowertools.dispose();
});

test('refresh loop triggers forced quota refresh when a conversation turn finishes', async () => {
  const p = page(true);
  p.context.location.pathname = '/c/conv-turn';
  const intervalCbs = [];
  p.context.setInterval = cb => { intervalCbs.push(cb); return intervalCbs.length; };
  let execState = { conversationId: 'conv-turn', status: 2 };
  const quotaCalls = [];
  let fakeNow = 1_795_600_000_000;
  p.context.Date = class extends Date {
    static now() { return fakeNow; }
  };
  p.context.__agyNativeAdapter.executionState = () => execState;
  p.context.__agyNativeAdapter.capabilities = () => ({ email: 'alice@example.com', name: 'Alice' });
  p.context.__agyNativeAdapter.service = () => ({
    retrieveUserQuotaSummary: opts => {
      quotaCalls.push(opts || {});
      return Promise.resolve({ response: { groups: [] } });
    }
  });
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    queueMicrotask(() => {
      if (req.method === 'settings.get') p.context.__agyPowertoolsReceive(req.id, { enabled: true });
      else if (req.method === 'state') p.context.__agyPowertoolsReceive(req.id, { conversationId: 'conv-turn', turns: [], requests: [] });
      else p.context.__agyPowertoolsReceive(req.id, { ok: true });
    });
  };
  p.context.__agyInitialSettings = { enabled: true };
  vm.runInContext(source, p.context);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(quotaCalls.length, 1);
  assert.equal(Boolean(quotaCalls[0].forceRefresh), false);

  // Advance > 15s and finish the running turn -> triggers forced refresh
  fakeNow += 20_000;
  execState = { conversationId: 'conv-turn', status: 1, terminationReason: 0, notFullyIdle: false };
  intervalCbs[0]();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(quotaCalls.length, 2);
  assert.equal(quotaCalls[1].forceRefresh, true);

  // Advance 3 minutes while foreground visible -> periodic poll upgrades to forceRefresh: true
  fakeNow += 180_000;
  intervalCbs[0]();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(quotaCalls.length, 3);
  assert.equal(quotaCalls[2].forceRefresh, true);

  p.context.__agyPowertools.dispose();
});

test('userBubbleStrength updates CSS variables and readable foreground contrast, and worked-for merges split/sibling triggers without duplicates or middle dots', async () => {
  const p = page(true);
  const styleProps = new Map();
  p.document.documentElement.style = {
    setProperty: (k, v) => styleProps.set(k, v),
    removeProperty: k => styleProps.delete(k)
  };
  const renderedCompletions = [];
  p.context.React = { createElement: (type, props, ...children) => ({ type, props: props || {}, children }) };
  p.context.HU = m => m?.index;
  p.context.ReactDOM = {
    createRoot: mount => ({
      render(el) {
        if (mount.dataset?.agyPowertoolsRoot === 'completion') renderedCompletions.push(el);
      },
      unmount() {}
    })
  };
  p.context.location.pathname = '/c/conv-worked';

  // Build a turn where native worked-for button lives in the enclosing turn scope (not inside agent-response)
  // and has split spans: "Worked for 8m 28s" + "<dot> 4 updates"
  const mainSpan = { isConnected: true, textContent: 'Worked for 8m 28s', contains: () => false };
  const updSpan = { isConnected: true, textContent: '\u00b7 4 updates', contains: () => false };
  const attrs = new Map();
  const workedBtn = {
    isConnected: true,
    get textContent() { return `${mainSpan.textContent} ${updSpan.textContent}`; },
    closest: () => null,
    querySelectorAll: sel => sel === 'span' ? [mainSpan, updSpan] : [],
    getAttribute: k => attrs.get(k) ?? null,
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: k => attrs.delete(k)
  };
  const response = {
    isConnected: true,
    firstChild: null,
    children: [],
    insertBefore(child) { child.isConnected = true; this.children.unshift(child); },
    closest: sel => sel === '[data-turn-content]' ? turnScopeEl : null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const turnScopeEl = {
    querySelector: () => null,
    querySelectorAll: sel => sel === 'button,[role="button"]' ? [workedBtn] : []
  };
  p.document.querySelectorAll = sel => sel === '[data-testid="agent-response"]' ? [response] : [];
  p.context.__agyNativeAdapter.wrap = el => el;
  p.context.__agyNativeAdapter.installPage = () => true;
  p.context.__agyNativeAdapter.onEditChange = () => () => {};
  p.context.__agyNativeAdapter.fiber = () => ({ memoizedProps: { container: { steps: [{ step: { case: 'userInput' }, metadata: { index: 0 } }] } }, return: null });
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    queueMicrotask(() => {
      if (req.method === 'settings.get') {
        p.context.__agyPowertoolsReceive(req.id, {
          enabled: true, timing: true, userBubbleTint: true,
          userBubblePreset: 'custom', userBubbleColor: '#173E76', userBubbleStrength: 100, language: 'zh-CN'
        });
      } else if (req.method === 'state') {
        p.context.__agyPowertoolsReceive(req.id, {
          conversationId: 'conv-worked',
          turns: [{ turnNumber: 1, stepIndexStart: 0, stepIndexEnd: 5, status: 'complete', completedAtIso: '2026-11-24T00:00:00Z', durationMs: 508000, toolCalls: [] }],
          requests: []
        });
      } else {
        p.context.__agyPowertoolsReceive(req.id, { ok: true });
      }
    });
  };
  p.context.__agyInitialSettings = {
    enabled: true, timing: true, userBubbleTint: true,
    userBubblePreset: 'custom', userBubbleColor: '#173E76', userBubbleStrength: 100, language: 'zh-CN'
  };
  vm.runInContext(source, p.context);
  await new Promise(r => setTimeout(r, 30));

  // Verify Issue #27 solid tint + readable contrast foreground
  assert.equal(styleProps.get('--agy-bubble-tint'), '#173E76');
  assert.equal(styleProps.get('--agy-bubble-bg'), '100%');
  assert.equal(styleProps.get('--agy-bubble-border'), '100%');
  assert.equal(styleProps.get('--agy-bubble-fg'), '#ffffff');
  assert.equal(p.document.documentElement.hasAttribute('data-agy-bubble-fg'), true);

  // Verify Issue #29 in-place merge without duplicate row or middle dots
  assert.equal(mainSpan.textContent, '用时 8分28秒 4 条进度');
  assert.equal(mainSpan.textContent.includes('\u00b7'), false);
  assert.equal(updSpan.textContent, '');
  assert.equal(attrs.get('data-tooltip-id'), 'agy-completed-conv-worked-1');
  assert.ok(renderedCompletions.length >= 1);
  const findTooltipOnly = node => {
    if (!node || typeof node !== 'object') return undefined;
    if (node.props && 'tooltipOnly' in node.props) return node.props.tooltipOnly;
    for (const c of Array.isArray(node.children) ? node.children : [node.children]) {
      const hit = findTooltipOnly(c);
      if (hit !== undefined) return hit;
    }
    return undefined;
  };
  assert.equal(findTooltipOnly(renderedCompletions.at(-1)), true);

  // Verify Issue #25 CSS prevents OverviewQuota wrapping
  const panelsSrc = readFileSync(new URL('../lib/native-panels.js', import.meta.url), 'utf8');
  assert.ok(panelsSrc.includes('grid-auto-columns:72px'));
  assert.ok(panelsSrc.includes('width:72px;height:21px;padding:0 6px;border-radius:6px;font-size:11px;white-space:nowrap'));

  // Dispose restores both split worked-for spans and clears bubble CSS vars
  p.context.__agyPowertools.dispose();
  assert.equal(mainSpan.textContent, 'Worked for 8m 28s');
  assert.equal(updSpan.textContent, '\u00b7 4 updates');
  assert.equal(attrs.has('data-tooltip-id'), false);
  assert.equal(styleProps.has('--agy-bubble-bg'), false);
  assert.equal(styleProps.has('--agy-bubble-fg'), false);
});

test('Powertools management trigger falls back to titlebar actions when sidebar links are absent', async () => {
  const makeTitlebarEnv = (selectors) => {
    const p = page(true);
    const mounts = [];
    let unmounted = 0;
    const parent = {
      children: [],
      insertBefore(node, before) {
        const idx = this.children.indexOf(node);
        if (idx >= 0) this.children.splice(idx, 1);
        node.isConnected = true;
        if (before && this.children.includes(before)) this.children.splice(this.children.indexOf(before), 0, node);
        else this.children.push(node);
        for (let i = 0; i < this.children.length; i++) this.children[i].nextSibling = this.children[i + 1] || null;
        mounts.push({ node, before });
      }
    };
    const anchors = {};
    for (const key of ['more', 'overview', 'aux']) {
      anchors[key] = { id: key, isConnected: true, parentElement: parent, nextSibling: null };
      if (selectors[key]) parent.children.push(anchors[key]);
    }
    for (let i = 0; i < parent.children.length; i++) parent.children[i].nextSibling = parent.children[i + 1] || null;
    p.context.ReactDOM = { createRoot() { return { render() {}, unmount() { unmounted++; } }; } };
    p.context.__agyNativeAdapter.installPage = () => true;
    let capturedEnv = null;
    p.context.__agyPanels = env => {
      capturedEnv = env;
      return { Page: () => null, Sidebar: () => null, dispose() {} };
    };
    p.document.querySelector = sel => {
      if (sel.includes('titlebar-more-actions') && selectors.more) return anchors.more;
      if (sel.includes('toggle-overview-panel') && selectors.overview) return anchors.overview;
      if (sel.includes('toggle-aux-sidebar') && selectors.aux) return anchors.aux;
      return null;
    };
    return { p, mounts, anchors, parent, getUnmounted: () => unmounted, getEnv: () => capturedEnv };
  };

  const primary = makeTitlebarEnv({ more: true, overview: true, aux: true });
  let currentSettings = { enabled: true };
  primary.p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    queueMicrotask(() => {
      if (req.method === 'settings.set') {
        currentSettings = { ...currentSettings, ...req.settings };
        primary.p.context.__agyPowertoolsReceive?.(req.id, currentSettings);
      } else if (req.method === 'settings.get') {
        primary.p.context.__agyPowertoolsReceive?.(req.id, currentSettings);
      } else {
        primary.p.context.__agyPowertoolsReceive?.(req.id, {});
      }
    });
  };
  primary.p.context.__agyInitialSettings = { enabled: true };
  vm.runInContext(source, primary.p.context);
  assert.equal(primary.mounts.length, 1);
  assert.equal(primary.mounts[0].node.dataset.agyPowertoolsRoot, 'management');
  assert.equal(primary.mounts[0].before, primary.anchors.more);
  primary.p.context.__agyPowertools.dispose();

  const fallback = makeTitlebarEnv({ more: false, overview: false, aux: true });
  fallback.p.context.__agyInitialSettings = { enabled: true };
  vm.runInContext(source, fallback.p.context);
  assert.equal(fallback.mounts.length, 1);
  assert.equal(fallback.mounts[0].before, fallback.anchors.aux);
  fallback.p.context.__agyPowertools.dispose();
});

test('ComposerQuotaHalo renders pure SVG border with quota percentage and unmounts cleanly on dispose', async () => {
  const p = page(true);
  const renderedTrees = [];
  let unmounted = 0;
  const card = {
    children: [],
    isConnected: true,
    firstChild: null,
    getBoundingClientRect() { return { width: 640, height: 104 }; },
    insertBefore(node, before) {
      const idx = this.children.indexOf(node);
      if (idx >= 0) this.children.splice(idx, 1);
      node.isConnected = true;
      if (before && this.children.includes(before)) this.children.splice(this.children.indexOf(before), 0, node);
      else this.children.push(node);
      this.firstChild = this.children[0] || null;
      for (let i = 0; i < this.children.length; i++) this.children[i].nextSibling = this.children[i + 1] || null;
    }
  };
  const model = {
    isConnected: true,
    textContent: 'Gemini 4 Neon',
    parentElement: { children: [], insertBefore() {} },
    nextSibling: null,
    closest: sel => sel === '.surface-composer-card' ? card : null
  };
  p.context.getComputedStyle = el => el === card ? { borderRadius: '20px', display: 'flex' } : { display: 'flex', color: 'rgb(66, 133, 244)' };
  p.context.React.createElement = (type, props, ...children) => ({ type, props: props || {}, children });
  p.context.React.Fragment = 'fragment';
  p.context.React.useRef = init => ({ current: init });
  p.context.React.useId = () => ':r1:';
  p.context.React.useState = init => [typeof init === 'function' ? init() : init, () => {}];
  p.context.React.useEffect = fn => { fn(); };
  p.context.__agyNativeAdapter.wrap = el => el;
  p.context.ReactDOM = {
    createRoot(mount) {
      return {
        render(tree) {
          if (mount.dataset?.agyPowertoolsRoot === 'quota-halo') renderedTrees.push(tree);
        },
        unmount() { if (mount.dataset?.agyPowertoolsRoot === 'quota-halo') unmounted++; }
      };
    }
  };
  p.document.querySelectorAll = sel => sel === '[data-testid="model-selector-trigger"]' ? [model] : [];
  p.context.__agyNativeAdapter.composerCascadeId = () => 'conv-halo-1';
  p.context.__agyNativeAdapter.executionState = cid => cid === 'conv-halo-1' ? { conversationId: cid, status: 1, notFullyIdle: false } : null;
  p.context.__agyNativeAdapter.service = () => ({
    retrieveUserQuotaSummary: async () => ({
      response: { groups: [{ displayName: 'Gemini Models', buckets: [{ bucketId: 'g-5h', window: '5h', remainingFraction: 0.72 }] }] }
    })
  });
  let currentSettings = { enabled: true, composerQuotaHalo: true };
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    queueMicrotask(() => {
      if (req.method === 'settings.set') {
        currentSettings = { ...currentSettings, ...req.settings };
        p.context.__agyPowertoolsReceive?.(req.id, currentSettings);
      } else if (req.method === 'settings.get') {
        p.context.__agyPowertoolsReceive?.(req.id, currentSettings);
      } else {
        p.context.__agyPowertoolsReceive?.(req.id, {});
      }
    });
  };
  p.context.__agyNativeAdapter.installPage = () => true;
  p.context.__agyPanels = () => ({ Page: () => null, Sidebar: () => null, dispose() {} });
  p.context.__agyInitialSettings = { ...currentSettings };
  vm.runInContext(source, p.context);
  await new Promise(r => setTimeout(r, 30));

  const renderNode = node => {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(renderNode);
    if (typeof node.type === 'function') {
      const states = [];
      let idx = 0;
      const prevState = p.context.React.useState;
      const prevEffect = p.context.React.useEffect;
      p.context.React.useState = init => {
        const i = idx++;
        if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
        return [states[i], v => { states[i] = typeof v === 'function' ? v(states[i]) : v; }];
      };
      p.context.React.useEffect = fn => { fn(); };
      try {
        let out = node.type({ ...node.props, children: node.children });
        idx = 0;
        p.context.React.useEffect = () => {};
        out = node.type({ ...node.props, children: node.children });
        return renderNode(out);
      } finally {
        p.context.React.useState = prevState;
        p.context.React.useEffect = prevEffect;
      }
    }
    return { ...node, children: (Array.isArray(node.children) ? node.children : [node.children]).map(renderNode) };
  };
  const findById = (node, id) => {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) { for (const x of node) { const r = findById(x, id); if (r) return r; } return null; }
    if (node.props?.['data-testid'] === id) return node;
    return findById(node.children, id);
  };

  assert.ok(renderedTrees.length >= 1);
  const idleTree = renderNode(renderedTrees.at(-1));
  const idleQuota = findById(idleTree, 'agy-composer-quota-halo');
  assert.ok(idleQuota);
  assert.equal(idleQuota.props['data-percent'], '72');
  assert.equal(idleQuota.props['data-window'], '5h');
  assert.equal(idleQuota.props['data-tone'], 'ok');
  assert.equal(findById(idleTree, 'agy-composer-working-beam'), null);

  p.context.__agyPowertools.dispose();
  assert.ok(unmounted >= 1);
});

test('SSH command paste observes setting changes without reinstalling its listener', async () => {
  const p = page(true);
  const settings = { enabled: true };
  p.context.__agyInitialSettings = settings;
  let change, enabled, installs = 0;
  p.context.__agyNativeAdapter.installPage = () => true;
  p.context.__agyPanels = env => { change = env.change; return { Page: () => null, Sidebar: () => null, dispose() {} }; };
  p.context.installSshCommandPaste = (_document, options) => { enabled = options.enabled; installs++; };
  p.context.__agyPowertoolsHost = raw => {
    const { id, method, settings: patch } = JSON.parse(raw);
    if (method === 'settings.set') Object.assign(settings, patch);
    queueMicrotask(() => p.context.__agyPowertoolsReceive?.(id, { ...settings }));
  };
  vm.runInContext(source, p.context);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(enabled(), true);
  await change({ sshCommandPaste: false });
  assert.equal(enabled(), false);
  await change({ sshCommandPaste: true });
  assert.equal(enabled(), true);
  assert.equal(installs, 1);
  p.context.__agyPowertools.dispose();
});

test('long-conversation mount skips redundant document style writes, skips unchanged root renders, and defers during IME/touch', async () => {
  const p = page(true);
  let styleWrites = 0;
  const styleProps = new Map();
  p.document.documentElement.style = {
    setProperty(k, v) { styleWrites++; styleProps.set(k, v); },
    removeProperty(k) { styleProps.delete(k); }
  };
  let renderCount = 0;
  const userActions = { children: [], isConnected: true, insertBefore(n) { n.isConnected = true; this.children.push(n); } };
  const userStep = { isConnected: true, querySelector: sel => sel === '[data-testid="user-message-actions"]' ? userActions : null };
  p.document.querySelectorAll = sel => sel === '[data-testid="user-input-step"]' ? [userStep] : [];
  p.context.location.pathname = '/c/conv-perf-1';
  p.context.ReactDOM = { createRoot() { return { render() { renderCount++; }, unmount() {} }; } };
  let observerCb = null;
  p.context.MutationObserver = class {
    constructor(cb) { observerCb = cb; }
    observe() {}
    disconnect() {}
  };
  const timers = [];
  p.context.setTimeout = (fn, delay) => { const entry = { fn, delay, cleared: false }; timers.push(entry); return entry; };
  p.context.clearTimeout = entry => { if (entry) entry.cleared = true; };
  p.context.__agyInitialSettings = { enabled: true, userBubbleTint: true, userBubblePreset: 'ocean', userBubbleStrength: 40, messageEdit: true };
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    queueMicrotask(() => {
      if (req.method === 'settings.get') p.context.__agyPowertoolsReceive(req.id, p.context.__agyInitialSettings);
      else if (req.method === 'state') p.context.__agyPowertoolsReceive(req.id, { conversationId: 'conv-perf-1', turns: [{ turnNumber: 1, status: 'complete' }], contextWindow: {} });
      else p.context.__agyPowertoolsReceive(req.id, {});
    });
  };
  vm.runInContext(source, p.context);
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  const writesAfterBoot = styleWrites;
  const rendersAfterBoot = renderCount;
  assert.ok(writesAfterBoot > 0);
  assert.ok(rendersAfterBoot >= 1);

  // Mutations inside [contenteditable] or [data-markdown-root] should be ignored completely
  const timersBefore = timers.length;
  observerCb([{ target: { closest: sel => sel.includes('[contenteditable]') ? {} : null } }]);
  observerCb([{ target: { closest: sel => sel.includes('[data-markdown-root]') ? {} : null } }]);
  assert.equal(timers.length, timersBefore);

  // During active IME composition, non-ignored mutations defer mount until compositionend
  const compStart = p.callbacks.get('compositionstart')?.[0];
  const compEnd = p.callbacks.get('compositionend')?.[0];
  assert.ok(compStart && compEnd);
  compStart();
  observerCb([{ target: { closest: () => null } }]);
  assert.equal(timers.length, timersBefore);
  compEnd();
  assert.ok(timers.length > timersBefore);
  // Running the deferred mount should do ZERO redundant style writes and ZERO redundant MessageEdit renders
  const lastTimer = timers.at(-1);
  lastTimer.fn();
  assert.equal(styleWrites, writesAfterBoot);
  assert.equal(renderCount, rendersAfterBoot);
  p.context.__agyPowertools.dispose();
});

test('loadDashboard returns local dashboard immediately without blocking on slow remote quota RPC', async () => {
  const p = page(true);
  let capturedEnv = null;
  let resolveQuota = null;
  p.context.__agyNativeAdapter.installPage = () => true;
  p.context.__agyNativeAdapter.service = () => ({
    retrieveUserQuotaSummary: () => new Promise(resolve => { resolveQuota = resolve; })
  });
  p.context.__agyPanels = env => {
    capturedEnv = env;
    return { Page: () => null, Sidebar: () => null, dispose() {} };
  };
  p.context.__agyInitialSettings = { enabled: true };
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    queueMicrotask(() => {
      if (req.method === 'dashboard') {
        p.context.__agyPowertoolsReceive(req.id, { requests: [{ id: 'local-fast-1' }], errors: [] });
      } else {
        p.context.__agyPowertoolsReceive(req.id, req.method === 'settings.get' ? { enabled: true } : {});
      }
    });
  };
  vm.runInContext(source, p.context);
  await new Promise(r => setImmediate(r));
  const data = await capturedEnv.loadDashboard(true);
  assert.equal(data.requests[0].id, 'local-fast-1');
  assert.equal(p.context.__agyPowertools.dashboard.requests[0].id, 'local-fast-1');
  resolveQuota?.({ response: { groups: [] } });
  p.context.__agyPowertools.dispose();
});

test('theme-adaptive delegated tooltip lazily mounts, adapts to light/dark CSS, clamps viewport, and cleans up on dispose', () => {
  const listeners = new Map();
  const timers = [];
  const created = [];
  const makeEl = tag => {
    const attrs = new Map();
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      dataset: {},
      style: {},
      children: [],
      isConnected: false,
      offsetWidth: 260,
      offsetHeight: 64,
      append(...items) { for (const c of items) { c.isConnected = true; this.children.push(c); } },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      getBoundingClientRect() { return { left: 0, top: 0, width: this.offsetWidth, height: this.offsetHeight }; },
      remove() { this.isConnected = false; }
    };
    return el;
  };
  const body = makeEl('body'); body.isConnected = true;
  const head = makeEl('head'); head.isConnected = true;
  const docAttrs = new Set();
  const doc = {
    readyState: 'complete',
    head,
    body,
    documentElement: {
      clientWidth: 1000,
      clientHeight: 700,
      toggleAttribute(name, force) { if (force === undefined ? !docAttrs.has(name) : force) docAttrs.add(name); else docAttrs.delete(name); },
      removeAttribute(name) { docAttrs.delete(name); },
      hasAttribute(name) { return docAttrs.has(name); }
    },
    createElement(tag) { const el = makeEl(tag); created.push(el); return el; },
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
      opts?.signal?.addEventListener?.('abort', () => {
        const list = listeners.get(type) || [];
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      }, { once: true });
    },
    querySelectorAll() { return []; },
    querySelector() { return null; }
  };
  const fire = (type, evt) => { for (const fn of [...(listeners.get(type) || [])]) fn(evt); };
  let nextTid = 1;
  const ctx = vm.createContext({
    document: doc,
    location: { pathname: '/' },
    innerWidth: 1000,
    innerHeight: 700,
    AbortController,
    React: { createElement() { return {}; } },
    ReactDOM: { createRoot() { throw new Error('No DOM roots expected'); } },
    HC() {},
    __agyNativeAdapter: { wrap() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    setInterval: () => 1,
    clearInterval() {},
    setTimeout: (fn, ms) => { const entry = { id: nextTid++, fn, ms, cleared: false }; timers.push(entry); return entry.id; },
    clearTimeout: id => { const found = timers.find(t => t.id === id); if (found) found.cleared = true; }
  });
  vm.runInContext(source, ctx);

  // Lazy creation: only densityStyle exists at boot, with both light and .dark rules
  assert.equal(created.length, 1);
  assert.match(created[0].textContent, /\.pt-tip-pop\{[^}]*background:var\(--card\)[^}]*color:var\(--foreground\)/);
  assert.match(created[0].textContent, /\.dark \.pt-tip-pop\{/);
  assert.match(created[0].textContent, /\.pt-tip-pop\[data-mono=true\]\{/);

  const makeHost = (attrsMap, rect) => {
    const attrs = new Map(Object.entries(attrsMap));
    const host = {
      isConnected: true,
      getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      removeAttribute: k => attrs.delete(k),
      closest: sel => (sel === '[data-pt-tip]' ? host : null),
      getBoundingClientRect: () => rect
    };
    return host;
  };
  const trailNode = makeHost(
    { 'data-pt-tip': 'npm test && node scripts/build-release.mjs', 'data-pt-tip-mono': 'true', 'data-pt-tip-place': 'left' },
    { left: 760, right: 980, top: 320, bottom: 344, width: 220, height: 24 }
  );
  const cellNode = makeHost(
    { 'data-pt-tip': '2026-11-25: 1.2M', 'aria-describedby': 'existing-desc' },
    { left: 20, right: 32, top: 12, bottom: 24, width: 12, height: 12 }
  );

  // Cold hover waits for 180ms intent delay before creating/opening the portal
  fire('pointerover', { target: trailNode });
  assert.equal(created.length, 1);
  const tipTimer = timers.find(t => !t.cleared && t.ms === 180);
  assert.ok(tipTimer);
  tipTimer.fn();

  const pop = body.children.find(c => c.className === 'pt-tip-pop');
  assert.ok(pop);
  assert.equal(pop.dataset.open, 'true');
  assert.equal(pop.dataset.mono, 'true');
  assert.equal(pop.getAttribute('role'), 'tooltip');
  assert.equal(pop.children[0].textContent, 'npm test && node scripts/build-release.mjs');
  assert.equal(trailNode.getAttribute('aria-describedby'), 'agy-pt-tip-pop');
  // Left placement from x=760 with width=260 and gap=8 -> x=492, cleanly within [10, 730]
  assert.equal(pop.style.left, '492px');

  // Moving directly to another tooltip host transitions immediately without waiting, clears mono, clamps top->bottom, preserves existing aria-describedby
  fire('pointerout', { target: trailNode, relatedTarget: cellNode });
  assert.equal(trailNode.getAttribute('aria-describedby'), null);
  assert.equal(pop.dataset.open, 'true');
  assert.equal(pop.dataset.mono, undefined);
  assert.equal(pop.children[0].textContent, '2026-11-25: 1.2M');
  assert.equal(cellNode.getAttribute('aria-describedby'), 'existing-desc');
  assert.equal(pop.style.top, '32px');
  assert.equal(pop.style.left, '10px');

  // Escape and pointerdown hide immediately; dispose removes portal
  fire('keydown', { key: 'Escape' });
  assert.equal(pop.dataset.open, 'false');
  fire('focusin', { target: trailNode });
  assert.equal(pop.dataset.open, 'true');
  fire('pointerdown', { target: trailNode });
  assert.equal(pop.dataset.open, 'false');

  ctx.__agyPowertools.dispose();
  assert.equal(pop.isConnected, false);
});

test('native-panels and native-ui replace raw HTML/SVG title tooltips with theme-adaptive data-pt-tip attributes', () => {
  const panelsSrc = readFileSync(new URL('../lib/native-panels.js', import.meta.url), 'utf8');
  const uiSrc = readFileSync(new URL('../lib/native-ui.js', import.meta.url), 'utf8');
  assert.equal(panelsSrc.includes("h('title'"), false);
  assert.match(panelsSrc, /pt-trail-node'[^\n]*'data-pt-tip':call\.detail\|\|call\.label,'data-pt-tip-mono':call\.detail\?'true':undefined,'data-pt-tip-place':'left'/);
  assert.match(panelsSrc, /pt-donut-segment[^\n]*'data-pt-tip':segTip,'aria-label':segTip/);
  assert.match(uiSrc, /'data-testid': 'agy-subagent-badge',\s*'data-subagent-id': subId,\s*'data-pt-tip':/);
});


test('chat image right-click opens MediaContextMenu with attach, copy, and save actions while ignoring file icons', async () => {
  const listeners = new Map();
  let renderedTree = null;
  const attached = [];
  const makeEl = tag => ({
    tagName: String(tag || 'div').toUpperCase(),
    dataset: {},
    style: {},
    className: '',
    isConnected: true,
    children: [],
    append(...items) { this.children.push(...items); },
    appendChild(item) { this.children.push(item); return item; },
    remove() { this.isConnected = false; },
    click() { this.clicked = true; },
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    querySelector: () => null,
    querySelectorAll: () => []
  });
  const doc = {
    readyState: 'complete',
    head: makeEl('head'),
    body: makeEl('body'),
    documentElement: { toggleAttribute() {}, removeAttribute() {}, setAttribute() {}, style: { setProperty() {}, removeProperty() {} } },
    createElement: tag => makeEl(tag),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const h = (type, props, ...children) => ({ type, props: props || {}, children });
  const wrapTag = tag => ({ children, ...p }) => h(tag, p, ...(Array.isArray(children) ? children : [children]));
  const ctx = vm.createContext({
    document: doc,
    window: { addEventListener() {}, removeEventListener() {}, innerWidth: 1280, innerHeight: 800 },
    location: { pathname: '/c/conv-img', href: 'http://127.0.0.1/' },
    AbortController,
    Blob,
    File: class MockFile { constructor(parts, name, opts) { this.parts = parts; this.name = name; this.type = opts?.type || ''; this.size = 4; } },
    atob,
    btoa,
    TextEncoder,
    React: { createElement: h, Fragment: 'fragment', useState: v => [typeof v === 'function' ? v() : v, () => {}], useLayoutEffect: () => {}, useEffect: () => {} },
    ReactDOM: { createRoot: () => ({ render(tree) { renderedTree = tree; }, unmount() {} }) },
    HC: wrapTag('HC'), IC: wrapTag('IC'), JC: wrapTag('JC'), KC: wrapTag('KC'), GC: wrapTag('GC'), dq: wrapTag('dq'),
    __agyNativeAdapter: {
      wrap: el => el,
      attachFileToComposer: async info => { attached.push(info); return { ok: true }; },
      fileTreeEntry: () => null,
      executionState: () => null,
      capabilities: () => ({}),
      setEnabled() {}, setStageUpdates() {}, setEfficientIO() {}, setContextLimit() {}, setSidebarProjectLimit() {},
      dispose() {}
    },
    __agyInitialSettings: { enabled: true, fileContextMenu: true },
    MutationObserver: class { observe() {} disconnect() {} },
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {}
  });
  vm.runInContext(source, ctx);

  const fireContextMenu = target => {
    let prevented = false, stopped = false;
    for (const fn of listeners.get('contextmenu') || []) {
      fn({ target, clientX: 120, clientY: 160, preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } });
    }
    return { prevented, stopped };
  };

  // 1. File-type icon (/symbols-icons/...) must NOT trigger MediaContextMenu
  const iconImg = {
    getAttribute: k => (k === 'src' ? '/symbols-icons/icons/files/js.svg' : null),
    closest: sel => (sel.includes('file://') ? null : sel.includes('agent-response') ? {} : sel === 'img' ? iconImg : null)
  };
  assert.equal(fireContextMenu(iconImg).prevented, false);

  // 2. Real user-uploaded JPEG image (even with mislabeled data:image/png header) opens MediaContextMenu
  // Minimal JPEG magic bytes FF D8 FF E0 + 8 bytes -> base64 "/9j/4AAAAAAAAAAA"
  const chatImg = {
    alt: 'User uploaded media 1',
    getAttribute: k => (k === 'src' ? 'data:image/png;base64,/9j/4AAAAAAAAAAA' : null),
    closest: sel => {
      if (sel.includes('file://')) return null;
      if (sel.includes('user-input-step')) return { dataset: { testid: 'user-input-step' } };
      if (sel === 'img') return chatImg;
      return null;
    }
  };
  const res = fireContextMenu(chatImg);
  assert.equal(res.prevented, true);
  assert.equal(res.stopped, true);
  assert.ok(renderedTree);

  // Render MediaContextMenu node and trigger "引用到输入框"
  const expand = node => {
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') return expand(node.type({ ...(node.props || {}), children: node.children }));
    return { ...node, children: (node.children || []).map(expand) };
  };
  const findTestId = (node, id) => {
    if (!node || typeof node !== 'object') return null;
    if (node.props?.['data-testid'] === id) return node;
    for (const c of Array.isArray(node.children) ? node.children : [node.children]) {
      const hit = findTestId(c, id);
      if (hit) return hit;
    }
    return null;
  };
  const menuTree = expand(renderedTree);
  assert.ok(findTestId(menuTree, 'agy-media-context-menu'));
  const attachBtn = findTestId(menuTree, 'agy-media-attach-chat');
  assert.ok(attachBtn);
  assert.ok(findTestId(menuTree, 'agy-media-copy-image'));
  assert.ok(findTestId(menuTree, 'agy-media-save-image'));
  await attachBtn.props.onClick();
  await new Promise(r => setImmediate(r));
  assert.equal(attached.length, 1);
  assert.equal(attached[0].mode, 'media');
  assert.equal(attached[0].mimeType, 'image/jpeg');
  assert.match(attached[0].name, /\.jpg$/);
  assert.equal(attached[0].base64, '/9j/4AAAAAAAAAAA');

  ctx.__agyPowertools.dispose();
});


test('response toolbar Copy button overrides clipboard with only the final response while preserving native check animation (Issue #50)', async () => {
  const listeners = new Map();
  const copiedValues = [];
  const makeEl = () => ({ dataset: {}, style: {}, className: '', isConnected: true, children: [], append() {}, appendChild() {}, remove() {}, setAttribute() {}, getAttribute: () => null, removeAttribute() {}, querySelector: () => null, querySelectorAll: () => [] });
  const doc = {
    readyState: 'complete',
    head: makeEl(),
    body: makeEl(),
    documentElement: { toggleAttribute() {}, removeAttribute() {}, setAttribute() {}, style: { setProperty() {}, removeProperty() {} } },
    createElement: () => makeEl(),
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const clipProto = { writeText: async text => { copiedValues.push(text); } };
  const clipboard = Object.create(clipProto);
  const ctx = vm.createContext({
    document: doc,
    window: { addEventListener() {}, removeEventListener() {} },
    navigator: { clipboard },
    location: { pathname: '/c/conv-copy' },
    AbortController,
    React: { createElement: () => null },
    ReactDOM: { createRoot: () => ({ render() {}, unmount() {} }) },
    HC: () => null,
    __agyNativeAdapter: {
      wrap: el => el,
      finalResponseText: () => ({ finalText: 'Final clean answer only.', hasIntermediate: true }),
      executionState: () => null,
      capabilities: () => ({}),
      setEnabled() {}, setStageUpdates() {}, setEfficientIO() {}, setContextLimit() {}, setSidebarProjectLimit() {},
      dispose() {}
    },
    __agyInitialSettings: { enabled: true, stageUpdates: true },
    MutationObserver: class { observe() {} disconnect() {} },
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {}
  });
  vm.runInContext(source, ctx);

  const copyBtn = { closest: sel => (sel.includes('cascade-system-message-toolbar') ? copyBtn : null) };
  for (const fn of listeners.get('click') || []) fn({ target: copyBtn });
  // Simulate native onClick writing full turn (intermediate updates + tool logs + final answer)
  await clipboard.writeText('Intermediate update...\nRan npm test\nFinal clean answer only.');
  assert.deepEqual(copiedValues, ['Final clean answer only.']);

  // Normal unrelated clipboard copies are untouched
  await clipboard.writeText('Normal copy text');
  assert.deepEqual(copiedValues, ['Final clean answer only.', 'Normal copy text']);

  ctx.__agyPowertools.dispose();
  assert.equal(Object.prototype.hasOwnProperty.call(clipboard, 'writeText'), false);
});

test('long-conversation polling skips ring re-renders, completed response fiber walks, and unchanged refresh mounts (Issue #51)', async () => {
  const p = page(true);
  p.context.location.pathname = '/c/conv-long-51';
  const intervals = [];
  let fakeNow = 1_795_700_000_000;
  p.context.Date = class extends Date { static now() { return fakeNow; } };
  p.context.setInterval = (fn, ms) => { const entry = { fn, ms }; intervals.push(entry); return intervals.length; };
  p.context.clearInterval = () => {};

  const footers = [];
  let footerEnabled = true, thinkingTokens = 1, turnStatus = 'complete';
  let ringRenders = 0;
  let fiberWalks = 0;
  const card = { isConnected: true, children: [], insertBefore(n) { n.isConnected = true; this.children.push(n); } };
  const flexParent = { isConnected: true, children: [], insertBefore(n) { n.isConnected = true; this.children.push(n); } };
  const model = {
    isConnected: true,
    textContent: 'Gemini 4 Carbon',
    parentElement: flexParent,
    nextSibling: null,
    closest: sel => sel === '.surface-composer-card' ? card : null
  };
  const actionRow = { isConnected: true, children: [], insertBefore(n) { n.isConnected = true; this.children.push(n); } };
  const copyBtn = { parentElement: actionRow, closest: () => null };
  const scopeEl = { querySelector: sel => sel === '[aria-label="Bad response"]' ? copyBtn : null, querySelectorAll: () => [] };
  const responseEl = {
    isConnected: true,
    firstChild: null,
    children: [],
    insertBefore(n) { n.isConnected = true; this.children.unshift(n); },
    closest: sel => sel === '[data-turn-content]' ? scopeEl : null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
  p.document.querySelectorAll = sel => {
    if (sel === '[data-testid="model-selector-trigger"]') return [model];
    if (sel === '[data-testid="agent-response"]') return [responseEl];
    return [];
  };
  p.context.getComputedStyle = () => ({ display: 'flex' });
  p.context.HU = m => m?.index;
  p.context.React = { createElement: (type, props, ...children) => ({ type, props: props || {}, children }) };
  p.context.ReactDOM = {
    createRoot(mount) {
      return {
        render(tree) {
          if (mount.dataset?.agyPowertoolsRoot === 'turn-meta') footers.push(tree.type(tree.props).props['data-pt-tip']);
          if (mount.dataset?.agyPowertoolsRoot === 'ring') ringRenders++; },
        unmount() {}
      };
    }
  };
  p.context.__agyNativeAdapter.wrap = el => el;
  p.context.__agyNativeAdapter.composerCascadeId = () => 'conv-long-51';
  p.context.__agyNativeAdapter.fiber = () => {
    fiberWalks++;
    return { memoizedProps: { container: { steps: [{ step: { case: 'userInput' }, metadata: { index: 0 } }] } }, return: null };
  };

  let stateVersion = 1, turnCost = null;
  let stateRequests = 0;
  const makeStateReply = () => ({
    conversationId: 'conv-long-51',
    modelName: 'Gemini 4 Carbon',
    costUsd: 0.12,
    contextWindow: { usedTokens: 42000 * stateVersion, maxTokens: 1000000, usedPercent: 4.2 * stateVersion, inputTokens: 1000, cacheReadTokens: 41000, categories: [] },
    telemetry: { turnCount: 1, stepCount: 5, totalTokens: 45000 * stateVersion, requestCount: 2, errorCount: 0, toolCount: 1, tps: 88, latestTps: 88, cacheHitPercent: 97.6 },
    progress: { status: 'complete', phase: 'done', phaseDetail: '', toolCount: 1, recentActivity: [], tasks: [] },
    turns: [{ turnNumber: 1, stepIndexStart: 0, stepIndexEnd: 4, status: turnStatus, costUsd: turnCost, thinkingTokens, shortModel: 'Fixture', completedAtIso: '2026-11-25T00:00:00Z', durationMs: 4200, toolCalls: [] }],
    requests: [{ id: 'req-1', timestampMs: 1_795_699_995_000 }],
    errors: [],
    settings: { turnMeta: footerEnabled, enabled: true, contextRing: true, speedStats: true, timing: true, responseBranch: true, language: 'zh-CN' }
  });
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    queueMicrotask(() => {
      if (req.method === 'settings.get') p.context.__agyPowertoolsReceive(req.id, { enabled: true, contextRing: true, speedStats: true, timing: true, responseBranch: true, language: 'zh-CN' });
      else if (req.method === 'state') { stateRequests++; p.context.__agyPowertoolsReceive(req.id, makeStateReply()); }
      else p.context.__agyPowertoolsReceive(req.id, { ok: true });
    });
  };
  p.context.__agyInitialSettings = { enabled: true, contextRing: true, speedStats: true, timing: true, responseBranch: true, language: 'zh-CN' };
  vm.runInContext(source, p.context);
  await new Promise(r => setTimeout(r, 25));

  const initialRingRenders = ringRenders;
  const initialFiberWalks = fiberWalks;
  const initialStateReqs = stateRequests;
  assert.ok(initialRingRenders >= 1);
  assert.equal(initialFiberWalks, 1);

  const mainPoll = intervals.find(i => i.ms === 2000);
  assert.ok(mainPoll);

  // Idle poll within 6s skips state IPC completely
  fakeNow += 2000;
  mainPoll.fn();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(stateRequests, initialStateReqs);

  // Idle poll after 6s fetches a brand-new JSON object with identical values -> 0 new ring renders and 0 new fiber walks
  fakeNow += 7000;
  mainPoll.fn();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(stateRequests, initialStateReqs + 1);
  assert.equal(ringRenders, initialRingRenders);
  assert.equal(fiberWalks, initialFiberWalks);

  // When token usage actually changes, ring re-renders once while completed historical turn still skips fiber walk!
  stateVersion = 2;
  fakeNow += 7000;
  mainPoll.fn();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(ringRenders, initialRingRenders + 1);
  assert.equal(fiberWalks, initialFiberWalks);

  const poll = async () => {
    fakeNow += 7000;
    mainPoll.fn();
    await new Promise(r => setTimeout(r, 20));
  };
  const footerMount = () => actionRow.children.filter(n => n.isConnected && n.dataset.agyPowertoolsRoot === 'turn-meta');
  turnCost = 0.0035;
  await poll();
  assert.match(footers.at(-1), /费用: \$0\.0035/);
  thinkingTokens = 17;
  await poll();
  assert.match(footers.at(-1), /17/);
  footerEnabled = false;
  await poll();
  assert.equal(footerMount().length, 0);
  turnStatus = 'running'; footerEnabled = true;
  await poll();
  assert.equal(footerMount().length, 0);
  turnStatus = 'complete';
  await poll();
  assert.equal(footerMount().length, 1);
  p.context.__agyPowertools.dispose();
});

test('SSH remote window detects sshRemote, preserves native settings button, and never calls multi-account RPCs', async () => {
  const p = page(true);
  p.context.sshRemote = { kind: 'ssh', host: 'devbox' };
  const calls = [];
  let capturedEnv = null;
  const settingsParent = { children: [], insertBefore(n) { n.isConnected = true; this.children.push(n); } };
  const settingsBtn = { isConnected: true, parentElement: settingsParent, nextSibling: null };
  p.document.querySelector = sel => sel === '[data-testid="settings-button"]' ? settingsBtn : null;
  p.context.ReactDOM = {
    createRoot() {
      return { render() {}, unmount() {} };
    }
  };
  p.context.__agyPanels = env => { capturedEnv = env; return { Page: () => null, Sidebar: () => null, dispose() {} }; };
  p.context.__agyNativeAdapter.installPage = () => true;
  p.context.__agyNativeAdapter.capabilities = () => ({ email: 'remote@example.com', name: 'Remote User' });
  p.context.__agyNativeAdapter.service = () => ({
    retrieveUserQuotaSummary: async () => ({ response: { groups: [] } })
  });
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    calls.push(req.method);
    queueMicrotask(() => {
      if (req.method === 'settings.get') p.context.__agyPowertoolsReceive(req.id, { enabled: true });
      else p.context.__agyPowertoolsReceive(req.id, { ok: true, estimates: [] });
    });
  };
  p.context.__agyInitialSettings = { enabled: true };
  vm.runInContext(source, p.context);
  await new Promise(r => setTimeout(r, 25));

  assert.equal(capturedEnv.isRemoteSshWindow(), true);
  assert.equal(p.document.documentElement.hasAttribute('data-agy-account-switcher'), false);
  assert.equal(settingsParent.children.length, 0);
  assert.equal(calls.some(m => m.startsWith('accounts.')), false);
  p.context.__agyPowertools.dispose();
});

test('auto-check update banner shows one-click update/dismiss and optional autoInstallUpdates waits for idle same-major only (Issue #45)', async () => {
  const timeouts = [];
  const calls = [];
  let runningIds = ['busy-conv-1'];
  let remoteReply = {
    status: 'available',
    version: '2.17.0',
    releaseUrl: 'https://github.com/WhiteBr1ck/agy-powertools/releases/tag/v2.17.0',
    notes: '## 中文说明\n- **体验优化**：新增低频自动查更新与轻量提醒',
    canInstall: true,
    dismissedVersion: '',
    clientUpgraded: false
  };
  const makeEl = tag => {
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      dataset: {},
      style: {},
      className: '',
      textContent: '',
      children: [],
      listeners: new Map(),
      isConnected: true,
      append(...items) { this.children.push(...items); },
      appendChild(item) { this.children.push(item); return item; },
      remove() { this.isConnected = false; },
      setAttribute() {},
      getAttribute: () => null,
      removeAttribute() {},
      addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); },
      querySelector: () => null,
      querySelectorAll: () => []
    };
    return el;
  };
  const body = makeEl('body');
  const intervals = [];
  const settings = { enabled: true, autoCheckUpdates: true, autoInstallUpdates: false, language: 'zh-CN' };
  let capturedEnv = null;
  const ctx = vm.createContext({
    document: {
      readyState: 'complete',
      head: makeEl('head'),
      body,
      documentElement: { toggleAttribute() {}, removeAttribute() {}, setAttribute() {}, style: { setProperty() {}, removeProperty() {} } },
      createElement: tag => makeEl(tag),
      addEventListener() {},
      querySelector: () => null,
      querySelectorAll: () => []
    },
    window: { addEventListener() {}, removeEventListener() {} },
    navigator: { userAgent: 'Antigravity/2.36.0' },
    location: { pathname: '/c/conv-upd' },
    AbortController,
    React: { createElement: () => null, Fragment: 'fragment', useSyncExternalStore: (_, g) => g() },
    ReactDOM: { createRoot: () => ({ render() {}, unmount() {} }) },
    HC: () => null,
    __agyPanels: env => { capturedEnv = env; return { dispose() {} }; },
    __agyInitialSettings: { ...settings },
    __agyNativeAdapter: {
      wrap: el => el,
      installPage: () => true,
      executionState: () => ({ conversationId: 'conv-upd', status: 1 }),
      runningConversationIds: () => runningIds,
      capabilities: () => ({}),
      setEnabled() {}, setStageUpdates() {}, setEfficientIO() {}, setContextLimit() {}, setSidebarProjectLimit() {},
      dispose() {}
    },
    __agyPowertoolsHost: raw => {
      const msg = JSON.parse(raw);
      calls.push(msg);
      if (msg.method === 'settings.get') ctx.__agyPowertoolsReceive(msg.id, { ...settings });
      else if (msg.method === 'settings.set') { Object.assign(settings, msg.settings); ctx.__agyPowertoolsReceive(msg.id, { ...settings }); }
      else if (msg.method === 'update.autoCheck') ctx.__agyPowertoolsReceive(msg.id, { ...remoteReply });
      else if (msg.method === 'update.dismiss') { remoteReply.dismissedVersion = msg.version; ctx.__agyPowertoolsReceive(msg.id, { ...remoteReply }); }
      else if (msg.method === 'update.install') ctx.__agyPowertoolsReceive(msg.id, { status: 'preparing', version: msg.version });
      else if (msg.method === 'update.status') ctx.__agyPowertoolsReceive(msg.id, { status: 'completed', version: '2.17.0' });
      else ctx.__agyPowertoolsReceive(msg.id, {});
    },
    MutationObserver: class { observe() {} disconnect() {} },
    setInterval: (fn, ms) => { const item = { fn, ms, cleared: false }; intervals.push(item); return intervals.length; },
    clearInterval: id => { if (intervals[id - 1]) intervals[id - 1].cleared = true; },
    setTimeout: (fn, ms) => { const item = { fn, ms, cleared: false }; timeouts.push(item); return timeouts.length; },
    clearTimeout: id => { if (timeouts[id - 1]) timeouts[id - 1].cleared = true; }
  });
  vm.runInContext(source, ctx);
  await new Promise(r => setImmediate(r));

  // Trigger startup 15s update check timer
  const startupCheck = timeouts.find(t => t.ms === 15000 && !t.cleared);
  assert.ok(startupCheck);
  startupCheck.fn();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));

  const autoReq = calls.find(c => c.method === 'update.autoCheck');
  assert.ok(autoReq);
  assert.equal(autoReq.clientVersion, '2.36.0');
  const banner = body.children.find(c => c.dataset?.testid === 'agy-update-prompt-banner' && c.isConnected);
  assert.ok(banner, 'expected bottom-right update reminder banner');
  const walk = (node, pred) => {
    if (!node) return null;
    if (pred(node)) return node;
    for (const c of node.children || []) { const hit = walk(c, pred); if (hit) return hit; }
    return null;
  };
  assert.ok(walk(banner, n => n.dataset?.testid === 'agy-update-banner-install'));
  const dismissBtn = walk(banner, n => n.dataset?.testid === 'agy-update-banner-dismiss');
  assert.ok(dismissBtn);

  // Clicking dismiss persists update.dismiss and removes banner
  for (const fn of dismissBtn.listeners.get('click') || []) fn();
  await new Promise(r => setImmediate(r));
  assert.equal(calls.some(c => c.method === 'update.dismiss' && c.version === '2.17.0'), true);
  assert.equal(banner.isConnected, false);

  // New version arrives + autoInstallUpdates enabled -> waits while runningIds non-empty, then auto-installs once idle
  remoteReply = { ...remoteReply, version: '2.18.0', dismissedVersion: '' };
  await capturedEnv.change({ autoInstallUpdates: true });
  await capturedEnv.checkForUpdateNotice({ force: true });
  assert.equal(calls.some(c => c.method === 'update.install'), false, 'must wait while a turn is running');

  runningIds = [];
  const mainPoll = intervals.find(i => i.ms === 2000 && !i.cleared);
  mainPoll.fn();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.equal(calls.some(c => c.method === 'update.install' && c.version === '2.18.0'), true);

  ctx.__agyPowertools.dispose();
});

test('native-ui retries applyOptions after transient boot failure and re-applies adapter options on remote settingsChanged (Issue #66)', async () => {
  const source = readFileSync(new URL('../lib/native-ui.js', import.meta.url), 'utf8');
  const intervals = [];
  let failSetEnabledCount = 3; // Fail initial boot applyOptions + mount() refresh + queued startup refresh
  const applied = { enabled: null, stageUpdates: null, efficientIO: null, contextLimit: null, sidebarProjectLimit: null };
  let remoteSettings = { enabled: true, stageUpdates: true, efficientIO: false, contextLimit: 500000, sidebarProjectLimit: 5 };
  let settingsGetCount = 0;

  const ctx = vm.createContext({
    document: {
      readyState: 'complete',
      visibilityState: 'visible',
      title: 'Antigravity (SSH: remote-box)',
      head: { append() {}, appendChild() {}, querySelector: () => null },
      body: { append() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [] },
      documentElement: { toggleAttribute() {}, removeAttribute() {}, setAttribute() {}, style: { setProperty() {}, removeProperty() {} } },
      createElement: () => ({ dataset: {}, style: {}, remove() {} }),
      addEventListener() {},
      querySelector: () => null,
      querySelectorAll: () => []
    },
    window: { addEventListener() {}, removeEventListener() {} },
    navigator: { userAgent: 'Antigravity/2.35.2' },
    location: { pathname: '/c/conv-ssh-66' },
    AbortController,
    React: { createElement: () => null, Fragment: 'fragment', useSyncExternalStore: (_, g) => g() },
    ReactDOM: { createRoot: () => ({ render() {}, unmount() {} }) },
    HC: () => null,
    __agyInitialSettings: { ...remoteSettings },
    __agyNativeAdapter: {
      wrap: el => el,
      installPage: () => true,
      executionState: () => ({ conversationId: 'conv-ssh-66', status: 2 }),
      runningConversationIds: () => ['conv-ssh-66'],
      capabilities: () => ({}),
      setEnabled(v) {
        if (failSetEnabledCount > 0) { failSetEnabledCount--; throw new Error('Antigravity conversation service is unavailable'); }
        applied.enabled = v;
      },
      setStageUpdates(v) { applied.stageUpdates = v; },
      setEfficientIO(v) { applied.efficientIO = v; },
      setContextLimit(v) { applied.contextLimit = v; },
      setSidebarProjectLimit(v) { applied.sidebarProjectLimit = v; },
      dispose() {}
    },
    __agyPowertoolsHost: raw => {
      const msg = JSON.parse(raw);
      if (msg.method === 'settings.get') {
        settingsGetCount++;
        ctx.__agyPowertoolsReceive(msg.id, { ...remoteSettings });
      } else if (msg.method === 'state') {
        ctx.__agyPowertoolsReceive(msg.id, {
          conversationId: 'conv-ssh-66',
          turns: [],
          requests: [],
          errors: [],
          contextWindow: {},
          telemetry: {},
          progress: {},
          settings: { ...remoteSettings }
        });
      } else {
        ctx.__agyPowertoolsReceive(msg.id, {});
      }
    },
    MutationObserver: class { observe() {} disconnect() {} },
    setInterval: (fn, ms) => { const item = { fn, ms, cleared: false }; intervals.push(item); return intervals.length; },
    clearInterval: id => { if (intervals[id - 1]) intervals[id - 1].cleared = true; },
    setTimeout: () => 1,
    clearTimeout() {}
  });

  vm.runInContext(source, ctx);
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));

  // Initial sync applyOptions and startup refresh attempts all threw -> settingsLoaded must remain false so next poll retries.
  assert.ok(settingsGetCount >= 1);
  assert.equal(applied.stageUpdates, null);

  const beforeRetryCount = settingsGetCount;
  const mainPoll = intervals.find(i => i.ms === 2000 && !i.cleared);
  assert.ok(mainPoll);
  mainPoll.fn();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));

  assert.equal(settingsGetCount, beforeRetryCount + 1);
  assert.equal(applied.enabled, true);
  assert.equal(applied.stageUpdates, true);

  // Simulate another window updating settings; state poll returns updated settings and must re-apply adapter options.
  remoteSettings = { enabled: true, stageUpdates: false };
  mainPoll.fn();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));

  assert.equal(applied.stageUpdates, false);

  ctx.__agyPowertools.dispose();
});

test('management Page keeps header and tabs sticky on scroll, toggles scrolled border, and resets scroll on tab switch', () => {
  const panelsCode = readFileSync(new URL('../lib/native-panels.js', import.meta.url), 'utf8');
  const styles = [];
  const states = [];
  const refs = [];
  const effects = [];
  const resizeObservers = [];
  let stateIdx = 0;
  let refIdx = 0;
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    Fragment: 'fragment',
    useId: () => 'id-1',
    useState: init => {
      const i = stateIdx++;
      if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
      return [states[i], val => { states[i] = typeof val === 'function' ? val(states[i]) : val; }];
    },
    useRef: init => {
      const i = refIdx++;
      if (!(i in refs)) refs[i] = { current: init };
      return refs[i];
    },
    useEffect: (fn, deps) => { effects.push({ fn, deps }); },
    useSyncExternalStore: (_, getSnap) => getSnap()
  };
  const wrapTag = name => ({ children, ...p }) => React.createElement(name, p, ...(Array.isArray(children) ? children : [children]));
  let wrapHeight = 66.4;
  const ctx = vm.createContext({
    React,
    Intl,
    URL,
    ResizeObserver: class MockResizeObserver {
      constructor(cb) {
        this.cb = cb;
        this.observed = [];
        this.disconnected = false;
        resizeObservers.push(this);
      }
      observe(el) { this.observed.push(el); }
      disconnect() { this.disconnected = true; }
      trigger() { this.cb([{ target: this.observed[0] }], this); }
    },
    document: {
      createElement: tag => ({ tagName: tag, dataset: {}, textContent: '', remove() {} }),
      head: { append: node => styles.push(node) }
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    __agyDashboard: {
      dateRange: () => ({ preset: 'weeklyQuota', start: 0, end: 1, activePools: [], status: 'unstarted' }),
      summarizeRequests: () => ({ requests: [], success: 0, errors: 0, tokens: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, cost: 0, priced: 0, points: [], models: [] }),
      distributionModels: () => [],
      subscriptionIdentity: () => ({ family: 'pro', style: 'pro', label: 'Pro' }),
      annotateCacheAnomalies: () => new Map()
    },
    setInterval: () => 1,
    clearInterval: () => {},
    Uy: 'button',
    Sy: 'tooltip',
    dq: ({ name }) => ({ type: 'icon', props: { name }, children: [] }),
    kT: wrapTag('kT'),
    lT: wrapTag('lT'),
    mT: wrapTag('mT'),
    nT: wrapTag('nT'),
    HC: wrapTag('HC'),
    IC: wrapTag('IC'),
    JC: wrapTag('JC'),
    VP: wrapTag('VP'),
    TP: wrapTag('TP'),
    UP: wrapTag('UP'),
    XP: wrapTag('XP')
  });
  vm.runInContext(panelsCode, ctx);
  let mockDashboard = null;
  const panels = ctx.__agyPanels({
    t: v => v,
    options: () => ({ enabled: true, titlebarQuickPanel: true, language: 'zh-CN', multiAccount: false }),
    dashboard: () => mockDashboard,
    loadDashboard: () => Promise.resolve(null),
    subscribe: () => () => {},
    revision: () => 0,
    consumeRequestedTab: () => '',
    state: () => null,
    capabilities: () => ({ models: [] })
  });

  assert.equal(styles.length, 1);
  const css = styles[0].textContent;
  assert.match(css, /\.pt-header-wrap\{[^}]*position:sticky;top:0;z-index:20;/);
  assert.match(css, /\.pt-header-wrap\[data-scrolled\]\{border-bottom-color:var\(--border\)\}/);
  assert.match(css, /\.pt-page\[data-sticky-filter=true\] \.pt-header-wrap\[data-scrolled\]\{border-bottom-color:transparent\}/);
  assert.match(css, /\.pt-page \.pt-filter-bar\{[^}]*position:sticky;top:calc\(var\(--pt-header-h,66px\) - 1px\);z-index:19;[^}]*backdrop-filter:blur\(8px\);/);
  assert.match(css, /\.pt-page\[data-sticky-filter=true\]\[data-scrolled\] \.pt-filter-bar\{border-bottom-color:var\(--border\)\}/);
  assert.doesNotMatch(css, /\[data-scrolled=true\]/);
  assert.match(css, /\.pt-page\{[^}]*scroll-padding-top:76px;/);
  assert.match(css, /\.pt-page\[data-sticky-filter=true\]\{scroll-padding-top:calc\(var\(--pt-header-h,66px\) \+ 64px\)\}/);
  assert.doesNotMatch(css, /\.pt-qp[^{]*\.pt-filter-bar/);

  stateIdx = 0;
  refIdx = 0;
  effects.length = 0;
  const tree = panels.Page();
  assert.equal(tree.props['data-testid'], 'agy-management-page');
  assert.equal(tree.props.className, 'pt-page');
  assert.equal(tree.props['data-sticky-filter'], 'true');
  const [headerWrap, content] = tree.children;
  assert.equal(headerWrap.props['data-testid'], 'agy-management-header');
  assert.equal(headerWrap.props.className, 'pt-header-wrap');
  assert.equal(content.props.className, 'pt-content');

  const pageListeners = new Map();
  const pageAttrs = new Map();
  const cssVars = new Map();
  const pageEl = {
    scrollTop: 0,
    style: {
      setProperty: (k, v) => cssVars.set(k, v),
      getPropertyValue: k => cssVars.get(k) || ''
    },
    toggleAttribute: (name, force) => {
      if (force === undefined ? !pageAttrs.has(name) : force) pageAttrs.set(name, '');
      else pageAttrs.delete(name);
    },
    hasAttribute: name => pageAttrs.has(name),
    getAttribute: name => pageAttrs.has(name) ? pageAttrs.get(name) : null,
    addEventListener: (type, fn) => {
      if (!pageListeners.has(type)) pageListeners.set(type, []);
      pageListeners.get(type).push(fn);
    },
    removeEventListener: (type, fn) => {
      const list = pageListeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
  };
  const wrapAttrs = new Map();
  const headerWrapEl = {
    getBoundingClientRect: () => ({ height: wrapHeight }),
    toggleAttribute: (name, force) => {
      if (force === undefined ? !wrapAttrs.has(name) : force) wrapAttrs.set(name, '');
      else wrapAttrs.delete(name);
    },
    hasAttribute: name => wrapAttrs.has(name),
    getAttribute: name => wrapAttrs.has(name) ? wrapAttrs.get(name) : null
  };
  tree.props.ref.current = pageEl;
  headerWrap.props.ref.current = headerWrapEl;

  const cleanups = effects.map(e => e.fn()).filter(fn => typeof fn === 'function');
  assert.equal(pageListeners.get('scroll')?.length, 1);
  assert.equal(resizeObservers.length, 1);
  assert.deepEqual(resizeObservers[0].observed, [headerWrapEl]);
  assert.equal(cssVars.get('--pt-header-h'), '66px');
  assert.equal(pageEl.hasAttribute('data-scrolled'), false);
  assert.equal(headerWrapEl.hasAttribute('data-scrolled'), false);

  // ResizeObserver updates --pt-header-h when header wraps at narrow widths
  wrapHeight = 104.2;
  resizeObservers[0].trigger();
  assert.equal(cssVars.get('--pt-header-h'), '104px');

  pageEl.scrollTop = 48;
  for (const fn of pageListeners.get('scroll')) fn();
  assert.equal(pageEl.hasAttribute('data-scrolled'), true);
  assert.equal(pageEl.getAttribute('data-scrolled'), '');
  assert.equal(headerWrapEl.hasAttribute('data-scrolled'), true);
  assert.equal(headerWrapEl.getAttribute('data-scrolled'), '');

  pageEl.scrollTop = 2;
  for (const fn of pageListeners.get('scroll')) fn();
  assert.equal(pageEl.hasAttribute('data-scrolled'), false);
  assert.equal(headerWrapEl.hasAttribute('data-scrolled'), false);

  // Switching tabs resets scrollTop and clears data-scrolled on both page and headerWrap
  pageEl.scrollTop = 120;
  for (const fn of pageListeners.get('scroll')) fn();
  assert.equal(pageEl.hasAttribute('data-scrolled'), true);
  assert.equal(headerWrapEl.hasAttribute('data-scrolled'), true);
  const headerNode = headerWrap.children[0];
  const toolbarNode = headerNode.children[1];
  const tabsComp = toolbarNode.children[0];
  const tabsTree = tabsComp.type(tabsComp.props);
  const requestsBtn = tabsTree.children.find(c => c.props?.['data-testid'] === 'agy-tab-requests');
  assert.ok(requestsBtn);
  requestsBtn.props.onClick();
  assert.equal(states[0], 'requests');
  assert.equal(pageEl.scrollTop, 0);
  assert.equal(pageEl.hasAttribute('data-scrolled'), false);
  assert.equal(headerWrapEl.hasAttribute('data-scrolled'), false);

  // Switching to settings clears data-sticky-filter; overview/requests/errors keep it and render .pt-filter-bar
  mockDashboard = { requests: [], errors: [], activeAccountEmail: '' };
  const findByTestId = (node, tid) => {
    if (!node || typeof node !== 'object') return null;
    if (node.props?.['data-testid'] === tid) return node;
    for (const child of Array.isArray(node.children) ? node.children : [node.children]) {
      const hit = findByTestId(child, tid);
      if (hit) return hit;
    }
    return null;
  };
  const renderTab = tabName => {
    states[0] = tabName;
    stateIdx = 0;
    refIdx = 0;
    return panels.Page();
  };
  const reqPage = renderTab('requests');
  assert.equal(reqPage.props['data-sticky-filter'], 'true');
  const reqComp = reqPage.children[1].children[1].children[0];
  stateIdx = 10;
  const reqTree = reqComp.type(reqComp.props);
  assert.match(findByTestId(reqTree, 'agy-requests-filter-bar')?.props?.className || '', /\bpt-filter-bar\b/);

  const errPage = renderTab('errors');
  assert.equal(errPage.props['data-sticky-filter'], 'true');
  const errComp = errPage.children[1].children[1].children[0];
  stateIdx = 20;
  const errTree = errComp.type(errComp.props);
  assert.match(findByTestId(errTree, 'agy-errors-filter-bar')?.props?.className || '', /\bpt-filter-bar\b/);

  const ovPage = renderTab('overview');
  assert.equal(ovPage.props['data-sticky-filter'], 'true');
  const ovComp = ovPage.children[1].children[1].children[0];
  stateIdx = 30;
  const ovTree = ovComp.type(ovComp.props);
  assert.match(findByTestId(ovTree, 'agy-overview-filter-bar')?.props?.className || '', /\bpt-filter-bar\b/);

  const settingsPage = renderTab('settings');
  assert.equal(settingsPage.props['data-sticky-filter'], undefined);

  for (const cleanup of cleanups) cleanup();
  assert.equal(pageListeners.get('scroll')?.length, 0);
  assert.equal(resizeObservers[0].disconnected, true);
  panels.dispose();
});

test('state polling passes knownRev and short-circuits unchanged replies, conversation switch avoids .pt-outline flash, and running turn cancels stranded inline edit (Issues #62, #74, #70)', async () => {
  const p = page(true);
  p.context.location.pathname = '/c/conv-a';
  const intervals = [];
  const timeouts = [];
  let fakeNow = 1_795_900_000_000;
  p.context.Date = class extends Date { static now() { return fakeNow; } };
  p.context.setInterval = (fn, ms) => { const entry = { fn, ms, cleared: false }; intervals.push(entry); return intervals.length; };
  p.context.clearInterval = id => { if (intervals[id - 1]) intervals[id - 1].cleared = true; };
  p.context.setTimeout = (fn, ms) => { const entry = { fn, ms, cleared: false }; timeouts.push(entry); return timeouts.length; };
  p.context.clearTimeout = id => { if (timeouts[id - 1]) timeouts[id - 1].cleared = true; };

  let outlineRenders = 0;
  let hasNativeNav = false;
  const overviewEl = { isConnected: true, children: [], insertBefore(n) { n.isConnected = true; this.children.push(n); } };
  const viewEl = {
    isConnected: true,
    children: [],
    insertBefore(n) { n.isConnected = true; this.children.push(n); },
    querySelector: sel => (sel === '[data-testid="conversation-navigator"]' && hasNativeNav ? { isConnected: true } : null)
  };
  p.document.querySelector = sel => {
    if (sel === '[data-testid="overview-panel"]') return overviewEl;
    if (sel === '[data-testid="conversation-view"]') return viewEl;
    return null;
  };
  p.context.ReactDOM = {
    createRoot(mount) {
      return {
        render() { if (mount.dataset?.agyPowertoolsRoot === 'outline') outlineRenders++; },
        unmount() {}
      };
    }
  };
  let capturedEnv = null;
  p.context.__agyPanels = env => {
    capturedEnv = env;
    return { Page: () => null, Sidebar: () => null, Outline: () => null, Progress: () => null, dispose() {} };
  };
  p.context.__agyNativeAdapter.installPage = () => true;

  let execState = { conversationId: 'conv-a', status: 1 };
  const cancelEditOpts = [];
  let pendingEditObj = { cascadeId: 'conv-a', submitting: false };
  Object.defineProperty(p.context.__agyNativeAdapter, 'pendingEdit', { get: () => pendingEditObj, configurable: true });
  p.context.__agyNativeAdapter.cancelEdit = opts => { cancelEditOpts.push(opts); pendingEditObj = null; };
  p.context.__agyNativeAdapter.executionState = () => execState;

  const stateReqs = [];
  const resetReqs = [];
  let revA = 11;
  let serverSettings = { enabled: true, keepTurnOutline: true, overviewRange: 'weeklyQuota' };
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    queueMicrotask(() => {
      if (req.method === 'settings.get') p.context.__agyPowertoolsReceive(req.id, serverSettings);
      else if (req.method === 'settings.reset') {
        resetReqs.push(req);
        serverSettings = { enabled: true, keepTurnOutline: true, overviewRange: '24h' };
        p.context.__agyPowertoolsReceive(req.id, serverSettings);
      }
      else if (req.method === 'state') {
        stateReqs.push(req);
        if (req.conversationId === 'conv-a' && req.knownRev === revA) {
          p.context.__agyPowertoolsReceive(req.id, { unchanged: true, conversationId: 'conv-a', stateRev: revA });
        } else {
          p.context.__agyPowertoolsReceive(req.id, {
            conversationId: req.conversationId,
            stateRev: req.conversationId === 'conv-a' ? revA : 22,
            settings: serverSettings,
            turns: [{ turnNumber: 1, status: 'complete' }, { turnNumber: 2, status: 'complete' }],
            contextWindow: {},
            telemetry: {},
            requests: []
          });
        }
      } else {
        p.context.__agyPowertoolsReceive(req.id, {});
      }
    });
  };
  p.context.__agyDefaultSettings = { overviewRange: '24h' };
  p.context.__agyInitialSettings = { enabled: true, keepTurnOutline: true, overviewRange: 'weeklyQuota' };
  vm.runInContext(source, p.context);
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));

  // 1. Issue #62: second poll sends knownRev: 11 and cleanly handles { unchanged: true }
  const mainPoll = intervals.find(i => i.ms === 2000 && !i.cleared);
  fakeNow += 7000;
  mainPoll.fn();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.equal(stateReqs.at(-1).knownRev, 11);

  // 1b. Settings-only revision bump (same stateValueSig!) MUST still advance state.stateRev so next poll sends knownRev: 12
  revA = 12;
  serverSettings = { ...serverSettings, compact: false };
  fakeNow += 7000;
  mainPoll.fn();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  fakeNow += 7000;
  mainPoll.fn();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.equal(stateReqs.at(-1).knownRev, 12, 'settings-only state reply must still advance state.stateRev');

  // 1c. Restore defaults calls backend settings.reset and applies backend default settings
  assert.equal(capturedEnv.defaults.overviewRange, '24h');
  await capturedEnv.resetSettings();
  assert.equal(resetReqs.length, 1);
  assert.equal(capturedEnv.options().overviewRange, '24h');

  // 2. Issue #70: when conv-a enters running state while an unsubmitted pendingEdit is open,
  // cancelEdit restores composer home AND preserves pre-edit draft/attachments (restoreDraft: true)
  execState = { conversationId: 'conv-a', status: 2 };
  fakeNow += 7000;
  mainPoll.fn();
  await new Promise(r => setImmediate(r));
  assert.equal(cancelEditOpts.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(cancelEditOpts[0])), { restoreDraft: true });

  // 3. Issue #74: switching from conv-a -> conv-b suppresses fallback .pt-outline during the 220ms grace window;
  // when native conversation-navigator mounts within that window, fallback outline is never mounted!
  const rendersBeforeSwitch = outlineRenders;
  execState = { conversationId: 'conv-b', status: 1 };
  p.context.location.pathname = '/c/conv-b';
  fakeNow += 1000;
  mainPoll.fn();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.equal(outlineRenders, rendersBeforeSwitch, 'must not flash fallback .pt-outline immediately on conversation switch');
  hasNativeNav = true;
  fakeNow += 300;
  const graceTimer = timeouts.find(t => t.ms === 230 && !t.cleared);
  if (graceTimer) graceTimer.fn();
  const mountDebounce = timeouts.at(-1);
  if (mountDebounce && !mountDebounce.cleared) mountDebounce.fn();
  assert.equal(outlineRenders, rendersBeforeSwitch, 'native conversation-navigator appeared so fallback outline must stay unmounted');

  p.context.__agyPowertools.dispose();
});

test('composer popover buttons retain accessible names without hover tips', () => {
  for (const id of ['agy-context-ring-trigger', 'agy-subagent-context-ring-trigger', 'agy-speed-stats-trigger']) {
    const index = source.indexOf(`'data-testid': '${id}'`);
    assert.notEqual(index, -1);
    const props = source.slice(source.lastIndexOf('h(Uy, {', index), source.indexOf('}, h(', index));
    assert.match(props, /'aria-label': (?:'[^']+'|t\('[^']+'\))/);
    assert.doesNotMatch(props, /data-pt-tip/);
  }
});

test('Settings panel renders ONLY closed-loop retained options without language selector or multi-account section', () => {
  const panelsSource = readFileSync(new URL('../lib/native-panels.js', import.meta.url), 'utf8');
  const R = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    Fragment: 'fragment',
    useState: init => [typeof init === 'function' ? init() : init, () => {}],
    useEffect() {},
    useRef: v => ({ current: v }),
    useSyncExternalStore: (_, getSnap) => getSnap()
  };
  const ctx = vm.createContext({
    React: R,
    URL,
    document: { createElement: () => ({ dataset: {}, remove() {} }), head: { append() {} } },
    UP: ({ children, rightElement, ...p }) => R.createElement('div', p, children, rightElement),
    TP: ({ children, ...p }) => R.createElement('div', p, children),
    VP: ({ children, ...p }) => R.createElement('section', p, children),
    XP: p => R.createElement('button', p),
    Uy: ({ children, ...p }) => R.createElement('button', p, children),
    kT: ({ children, ...p }) => R.createElement('div', p, children),
    lT: ({ children, ...p }) => R.createElement('button', p, children),
    mT: ({ children, ...p }) => R.createElement('div', p, children),
    nT: ({ children, ...p }) => R.createElement('div', p, children),
    k0: ({ children, ...p }) => R.createElement('div', p, children),
    dq: p => R.createElement('span', p)
  });
  vm.runInContext(panelsSource, ctx);
  const panels = ctx.__agyPanels({
    version: '2.16.8',
    project: { name: 'Agy Powertools' },
    t: v => v,
    defaults: {},
    options: () => ({
      enabled: true,
      compact: true,
      userBubbleTint: false,
      keepTurnOutline: true,
      keepOverviewOpen: true,
      taskbarBadge: true,
      autoRelaunch: true,
      overviewRange: 'weeklyQuota',
      pricingMode: 'standard',
      contextRing: true,
      speedStats: true,
      progress: true,
      overviewQuota: false,
      composerQuotaHalo: true,
      composerQuotaHaloWindow: 'auto',
      subagentTelemetry: true,
      timing: true,
      toolDetails: true,
      turnMeta: false,
      stageUpdates: true,
      responseBranch: true,
      messageEdit: true,
      fileContextMenu: true,
      sshCommandPaste: true,
      autoCheckUpdates: true,
      autoInstallUpdates: false
    }),
    settingsError: () => '',
    isRemoteSshWindow: () => false,
    change: async () => {},
    request: async () => ({ status: 'idle' }),
    subscribe: () => () => {},
    revision: () => 0
  });
  const expand = node => {
    if (node == null || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(expand);
    if (typeof node.type === 'function') return expand(node.type({ ...(node.props || {}), children: node.children }));
    const nextProps = node.props ? { ...node.props } : {};
    if (nextProps.rightElement) nextProps.rightElement = expand(nextProps.rightElement);
    const children = (Array.isArray(node.children) ? node.children : [node.children]).map(expand);
    return { ...node, props: nextProps, children };
  };
  const tree = expand(panels.Settings());
  const testIds = new Set();
  const texts = [];
  const walk = node => {
    if (node == null || typeof node === 'boolean') return;
    if (typeof node === 'string' || typeof node === 'number') { texts.push(String(node)); return; }
    if (Array.isArray(node)) { for (const c of node) walk(c); return; }
    if (typeof node === 'object') {
      if (node.props?.['data-testid']) testIds.add(node.props['data-testid']);
      if (typeof node.props?.label === 'string') texts.push(node.props.label);
      for (const c of node.children || []) walk(c);
    }
  };
  walk(tree);
  const fullText = texts.join(' ');

  // Removed options & sections MUST NOT exist anywhere in Settings
  for (const forbidden of [
    'agy-setting-row-language',
    'agy-language-select',
    'agy-setting-row-multiAccount',
    'agy-setting-row-accountSwitcher',
    'agy-setting-row-autoSwitchAccount',
    'agy-account-view-mode',
    'agy-account-quota-window'
  ]) {
    assert.equal(testIds.has(forbidden), false, `Forbidden testid ${forbidden} still present in Settings`);
  }
  assert.equal(fullText.includes('账号与切换'), false);
  assert.equal(fullText.includes('启用多账号切换'), false);

  // Retained closed-loop options MUST all exist in Settings
  for (const expected of [
    'agy-setting-row-enabled',
    'agy-setting-row-compact',
    'agy-setting-row-userBubbleTint',
    'agy-setting-row-keepTurnOutline',
    'agy-setting-row-keepOverviewOpen',
    'agy-setting-row-taskbarBadge',
    'agy-setting-row-autoRelaunch',
    'agy-setting-row-overviewRange',
    'agy-setting-row-pricingMode',
    'agy-setting-row-contextRing',
    'agy-setting-row-speedStats',
    'agy-setting-row-progress',
    'agy-setting-row-overviewQuota',
    'agy-setting-row-composerQuotaHalo',
    'agy-setting-row-composerQuotaHaloWindow',
    'agy-setting-row-subagentTelemetry',
    'agy-setting-row-timing',
    'agy-setting-row-toolDetails',
    'agy-setting-row-turnMeta',
    'agy-setting-row-stageUpdates',
    'agy-setting-row-responseBranch',
    'agy-setting-row-messageEdit',
    'agy-setting-row-fileContextMenu',
    'agy-setting-row-sshCommandPaste',
    'agy-setting-row-autoCheckUpdates',
    'agy-setting-row-autoInstallUpdates'
  ]) {
    assert.equal(testIds.has(expected), true, `Expected retained testid ${expected} missing from Settings`);
  }
});

test('Antigravity 2.40 layout: sidebar entry climbs out of horizontal Plugins flex row and Overview sections mount into inner scroll container', async () => {
  const p = page(true);
  p.context.location.pathname = '/c/conv-240';
  const evalEl = node => {
    if (!node || typeof node !== 'object') return;
    if (typeof node.type === 'function') {
      const res = node.type.prototype?.isReactComponent ? new node.type(node.props || {}).render() : node.type(node.props || {});
      evalEl(res);
    }
    const kids = node.props?.children;
    if (Array.isArray(kids)) kids.forEach(evalEl);
    else if (kids) evalEl(kids);
  };
  p.context.React.createElement = (type, props, ...children) => ({ type, props: { ...(props || {}), children } });
  p.context.__agyNativeAdapter.wrap = el => el;
  p.context.ReactDOM = { createRoot() { return { render(tree) { evalEl(tree); }, unmount() {} }; } };
  p.context.__agyNativeAdapter.installPage = () => true;
  let sidebarProps = null;
  p.context.__agyPanels = () => ({
    Page: () => null,
    Sidebar: props => { sidebarProps = props; return null; },
    Progress: () => null,
    OverviewQuota: () => null,
    Outline: () => null,
    dispose() {}
  });

  // 1. Antigravity 2.38-2.40 sidebar: a[href="/customizations"] wrapped inside horizontal group/plugin-row inside vertical sidebar-navigation-items
  const makeNode = (init = {}) => {
    const attrs = new Map();
    const node = {
      nodeType: 1,
      isConnected: true,
      className: '',
      dataset: {},
      children: [],
      parentElement: null,
      nextSibling: null,
      hasAttribute: k => attrs.has(k),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      removeAttribute: k => attrs.delete(k),
      getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
      insertBefore(child, before) {
        const prevIdx = this.children.indexOf(child);
        if (prevIdx >= 0) this.children.splice(prevIdx, 1);
        child.parentElement = this;
        child.isConnected = true;
        child.remove = () => {
          const i = this.children.indexOf(child);
          if (i >= 0) this.children.splice(i, 1);
          this._syncSiblings();
        };
        const idx = before ? this.children.indexOf(before) : -1;
        if (idx >= 0) this.children.splice(idx, 0, child);
        else this.children.push(child);
        this._syncSiblings();
        return child;
      },
      _syncSiblings() {
        for (let i = 0; i < this.children.length; i++) {
          this.children[i].nextSibling = this.children[i + 1] || null;
        }
      },
      ...init
    };
    return node;
  };

  const navContainer = makeNode({ className: 'flex flex-col gap-1' });
  navContainer.setAttribute('data-testid', 'sidebar-navigation-items');
  const pluginRow = makeNode({ className: 'flex items-center group/plugin-row', closest: sel => (sel === '[data-testid="sidebar-navigation-items"]' ? navContainer : null) });
  const customizationsLink = makeNode({
    matches: sel => sel === 'a[href]',
    closest: sel => (sel === '[data-testid="sidebar-navigation-items"]' ? navContainer : null)
  });
  const projectsSection = makeNode({
    matches: () => false,
    querySelector: () => null
  });
  projectsSection.setAttribute('data-testid', 'sidebar-projects');
  pluginRow.insertBefore(customizationsLink, null);
  navContainer.insertBefore(pluginRow, null);
  navContainer.insertBefore(projectsSection, null);

  // 2. Antigravity 2.38-2.40 Overview panel: customize toolbar + inner scrollable overflow-y-auto body
  const overviewToolbarTrigger = makeNode({});
  overviewToolbarTrigger.setAttribute('data-testid', 'overview-panel-customize-trigger');
  const overviewRow = makeNode({});
  const overviewScrollBody = makeNode({
    className: 'flex flex-col overflow-y-auto',
    contains: el => el === overviewRow,
    querySelector: () => null,
    matches: () => false
  });
  overviewScrollBody.insertBefore(overviewRow, null);
  const overviewPanel = makeNode({
    className: 'flex flex-col',
    contains: el => el === overviewScrollBody || el === overviewToolbarTrigger || el === overviewRow,
    closest: () => null,
    querySelector: sel => (sel === '[data-testid="overview-panel-customize-trigger"]' ? overviewToolbarTrigger : null),
    querySelectorAll: sel => (sel.includes('overview-panel-row-') ? [overviewRow] : [])
  });
  overviewPanel.insertBefore(overviewToolbarTrigger, null);
  overviewPanel.insertBefore(overviewScrollBody, null);

  p.document.querySelector = sel => {
    if (sel === 'a[href="/customizations"]') return customizationsLink;
    if (sel === '[data-testid="sidebar-navigation-items"]') return navContainer;
    if (sel === '[data-testid="overview-panel"]') return overviewPanel;
    return null;
  };
  p.context.__agyInitialSettings = { enabled: true, progress: true, overviewQuota: true };
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    queueMicrotask(() => {
      if (req.method === 'settings.get') p.context.__agyPowertoolsReceive(req.id, { enabled: true, progress: true, overviewQuota: true });
      else if (req.method === 'state') p.context.__agyPowertoolsReceive(req.id, { conversationId: 'conv-240', turns: [{ turnNumber: 1, status: 'complete' }], requests: [], progress: { status: 'complete', tasks: [] } });
      else p.context.__agyPowertoolsReceive(req.id, {});
    });
  };

  vm.runInContext(source, p.context);
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));

  // Powertools nav mount MUST be a direct child of vertical navContainer (between pluginRow and projectsSection), NOT inside horizontal pluginRow!
  assert.equal(pluginRow.children.length, 1, 'must not insert management-nav horizontally inside group/plugin-row');
  assert.equal(navContainer.children[0], pluginRow);
  assert.equal(navContainer.children[1]?.dataset?.agyPowertoolsRoot, 'management');
  assert.equal(navContainer.children[2], projectsSection);
  assert.equal(sidebarProps?.source, customizationsLink);
  assert.equal(sidebarProps?.container, navContainer);

  // Overview Progress and OverviewQuota MUST mount inside overviewScrollBody (marked data-agy-ov-native-scroll), not outer overviewPanel!
  assert.equal(overviewScrollBody.hasAttribute('data-agy-ov-native-scroll'), true);
  assert.deepEqual(
    overviewScrollBody.children.filter(c => c.dataset?.agyPowertoolsRoot).map(c => c.dataset.agyPowertoolsRoot),
    ['progress', 'overview-quota']
  );

  p.context.__agyPowertools.dispose();
  assert.equal(overviewScrollBody.hasAttribute('data-agy-ov-native-scroll'), false, 'dispose must clean up overview layout marks');
});

test('Antigravity 2.40.1 / 2.41 hardening: Sy matches CompactTooltip and keepOverviewOpen skips floating overlays in narrow windows while preserving docked carry', async () => {
  // 1. Verify Sy resolves Antigravity 2.41.0+'s renamed CompactTooltip component cleanly (zero degradation on Sy)
  const bindingsSource = readFileSync(new URL('../lib/native-bindings.js', import.meta.url), 'utf8');
  const bindCtx = vm.createContext({
    React: { createElement: () => null, Fragment: Symbol('Fragment') },
    CompactTooltip241: Object.assign(props => props.children, { displayName: 'CompactTooltip' })
  });
  vm.runInContext(bindingsSource, bindCtx);
  const resolved241 = bindCtx.__agyResolveNativeBindings(['CompactTooltip241']);
  assert.equal(resolved241.bindings.Sy, bindCtx.CompactTooltip241);
  assert.equal(resolved241.degraded.includes('Sy'), false);

  // Also verify React.memo(React.forwardRef(...)) CompactTooltip AND coexistence with CompactTooltipBaseUi
  const forwarded241 = {
    $$typeof: Symbol.for('react.memo'),
    type: { $$typeof: Symbol.for('react.forward_ref'), render: props => props.children },
    displayName: 'CompactTooltip'
  };
  const legacyBaseUi = Object.assign(props => props.children, { displayName: 'CompactTooltipBaseUi' });
  const bothCtx = vm.createContext({
    React: { createElement: () => null, Fragment: Symbol('Fragment') },
    JG: forwarded241,
    qzb: legacyBaseUi
  });
  vm.runInContext(bindingsSource, bothCtx);
  const resolvedBoth = bothCtx.__agyResolveNativeBindings(['JG', 'qzb']);
  assert.equal(resolvedBoth.bindings.Sy, legacyBaseUi, 'must prefer CompactTooltipBaseUi without 2-match collision when both exist');
  assert.equal(resolvedBoth.degraded.includes('Sy'), false);

  const p = page(true);
  p.context.location.pathname = '/c/chat-wide-1';
  const routerListeners = new Map();
  let toggleCalls = 0, overlayCalls = 0, dropdownCalls = 0;
  let currentPanel = {
    cascadeId: 'chat-wide-1',
    isPanelVisible: true,
    breakpoint: 'large',
    presentation: 'docked',
    togglePanel() { toggleCalls += 1; this.isPanelVisible = !this.isPanelVisible; },
    setOverlayOpen() { overlayCalls += 1; },
    setDropdownOpen() { dropdownCalls += 1; }
  };
  p.context.__agyNativeAdapter.overview = () => currentPanel;
  p.context.__agyNativeAdapter.router = () => ({
    subscribe(event, fn) {
      routerListeners.set(event, fn);
      return () => routerListeners.delete(event);
    }
  });
  p.context.__agyInitialSettings = { enabled: true, keepOverviewOpen: true };
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    queueMicrotask(() => {
      if (req.method === 'settings.get') p.context.__agyPowertoolsReceive(req.id, { enabled: true, keepOverviewOpen: true });
      else if (req.method === 'state') p.context.__agyPowertoolsReceive(req.id, { conversationId: req.conversationId || 'chat-wide-1', turns: [], requests: [] });
      else p.context.__agyPowertoolsReceive(req.id, {});
    });
  };

  vm.runInContext(source, p.context);
  await new Promise(r => setImmediate(r));

  // Navigate to chat-narrow-2 in a narrow split window (breakpoint === 'small')
  routerListeners.get('onBeforeNavigate')?.({ toLocation: { pathname: '/c/chat-narrow-2' } });
  p.context.location.pathname = '/c/chat-narrow-2';
  currentPanel = {
    ...currentPanel,
    cascadeId: 'chat-narrow-2',
    isPanelVisible: false,
    breakpoint: 'small',
    presentation: 'overlay'
  };
  routerListeners.get('onResolved')?.();
  await new Promise(r => setImmediate(r));
  assert.equal(overlayCalls, 0, 'must not pop floating overlay on narrow window chat switch');
  assert.equal(dropdownCalls, 0, 'must not pop dropdown on narrow window chat switch');
  assert.equal(toggleCalls, 0);

  // Navigate to chat-dropdown-3 in dropdown presentation
  routerListeners.get('onBeforeNavigate')?.({ toLocation: { pathname: '/c/chat-dropdown-3' } });
  p.context.location.pathname = '/c/chat-dropdown-3';
  currentPanel = {
    ...currentPanel,
    cascadeId: 'chat-dropdown-3',
    isPanelVisible: false,
    breakpoint: 'medium',
    presentation: 'dropdown'
  };
  routerListeners.get('onResolved')?.();
  await new Promise(r => setImmediate(r));
  assert.equal(dropdownCalls, 0, 'must not pop dropdown presentation on chat switch');

  // Return to wide docked window and switch to chat-wide-4: saved docked carry intent should reopen docked panel!
  routerListeners.get('onBeforeNavigate')?.({ toLocation: { pathname: '/c/chat-wide-4' } });
  p.context.location.pathname = '/c/chat-wide-4';
  currentPanel = {
    ...currentPanel,
    cascadeId: 'chat-wide-4',
    isPanelVisible: false,
    breakpoint: 'large',
    presentation: 'docked'
  };
  routerListeners.get('onResolved')?.();
  await new Promise(r => setImmediate(r));
  assert.equal(toggleCalls, 1, 'docked open intent must be restored when returning to a wide docked window');

  p.context.__agyPowertools.dispose();
});

test('Antigravity 2.41 side conversations & subagent tabs isolate turn footer stats and never bleed main conversation turns or fork actions', async () => {
  const p = page(true);
  p.context.location.pathname = '/c/main-conv';
  p.context.React.createElement = (type, props, ...children) => ({ type, props: { ...(props || {}), children } });
  p.context.__agyNativeAdapter.wrap = el => el;
  const renderedTrees = new Map();
  p.context.ReactDOM = {
    createRoot(mount) {
      return {
        render(tree) { renderedTrees.set(mount, tree); },
        unmount() { renderedTrees.delete(mount); }
      };
    }
  };

  const makeEl = (attrs = {}) => {
    const map = new Map(Object.entries(attrs));
    const el = {
      nodeType: 1,
      isConnected: true,
      dataset: {},
      children: [],
      parentElement: null,
      firstChild: null,
      nextSibling: null,
      getAttribute: k => (map.has(k) ? map.get(k) : null),
      setAttribute: (k, v) => map.set(k, String(v)),
      removeAttribute: k => map.delete(k),
      hasAttribute: k => map.has(k),
      matches: () => false,
      closest: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      insertBefore(child) {
        child.parentElement = this;
        child.isConnected = true;
        child.remove = () => {
          const i = this.children.indexOf(child);
          if (i >= 0) this.children.splice(i, 1);
        };
        this.children.push(child);
        this.firstChild = this.children[0] || null;
        return child;
      }
    };
    return el;
  };

  const SIDE_SEL = '[data-testid="side-question-tab-conversation"],[data-testid="subagent-tab-conversation"]';
  const sideTab = makeEl({ 'data-testid': 'subagent-tab-conversation', 'data-cascade-id': 'sub-conv-99' });
  const sideResponse = makeEl({ 'data-testid': 'agent-response' });
  sideResponse.closest = sel => (sel === SIDE_SEL ? sideTab : null);
  sideTab.querySelectorAll = sel => (sel === '[data-testid="agent-response"]' ? [sideResponse] : []);
  sideTab.insertBefore(sideResponse);

  // Simulate React fiber inside sideTab climbing up to main conversation's steps (stepIndex 0)!
  const mainFiber = { memoizedProps: { container: { steps: [{ step: { case: 'userInput' }, metadata: { stepIndex: 0 } }] } }, return: null };
  const sideTabFiber = { stateNode: sideTab, memoizedProps: {}, return: mainFiber };
  const sideRespFiber = { stateNode: sideResponse, memoizedProps: {}, return: sideTabFiber };
  p.context.__agyNativeAdapter.fiber = el => (el === sideResponse ? sideRespFiber : el === sideTab ? sideTabFiber : null);

  p.document.querySelectorAll = sel => {
    if (sel === '[data-testid="agent-response"]') return [sideResponse];
    if (sel === SIDE_SEL) return [sideTab];
    return [];
  };

  const fetchedStates = [];
  p.context.__agyInitialSettings = { enabled: true, turnMeta: true, responseBranch: true, timing: false };
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    queueMicrotask(() => {
      if (req.method === 'settings.get') {
        p.context.__agyPowertoolsReceive(req.id, { enabled: true, turnMeta: true, responseBranch: true, timing: false });
      } else if (req.method === 'state') {
        fetchedStates.push(req.conversationId);
        if (req.conversationId === 'main-conv') {
          p.context.__agyPowertoolsReceive(req.id, {
            conversationId: 'main-conv',
            turns: [{ turnNumber: 1, status: 'complete', stepIndexStart: 0, stepIndexEnd: 2, shortModel: 'MAIN-MODEL-LEAK', totalInputTokens: 9999, outputTokens: 111 }]
          });
        } else if (req.conversationId === 'sub-conv-99') {
          p.context.__agyPowertoolsReceive(req.id, {
            conversationId: 'sub-conv-99',
            turns: [{ turnNumber: 1, status: 'complete', stepIndexStart: 0, stepIndexEnd: 1, shortModel: 'SUB-FLASH', totalInputTokens: 420, outputTokens: 80 }]
          });
        }
      } else {
        p.context.__agyPowertoolsReceive(req.id, {});
      }
    });
  };

  vm.runInContext(source, p.context);
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));

  assert.ok(fetchedStates.includes('sub-conv-99'), 'refresh() must fetch state for open subagent/side-question tab');
  const turnMetaMount = sideResponse.children.find(c => c.dataset?.agyPowertoolsRoot === 'turn-meta');
  assert.ok(turnMetaMount, 'side conversation response must receive standalone turn-meta mount');
  const actionsMount = sideResponse.children.find(c => c.dataset?.agyPowertoolsRoot === 'response-actions');
  assert.equal(actionsMount, undefined, 'side conversation response must not mount main-chat response-actions fork button');

  const metaTree = renderedTrees.get(turnMetaMount);
  const renderedSpan = typeof metaTree?.type === 'function' ? metaTree.type(metaTree.props) : null;
  const serialized = JSON.stringify(renderedSpan);
  assert.ok(serialized.includes('SUB-FLASH'), 'side conversation turn-meta must render subagent model');
  assert.equal(serialized.includes('MAIN-MODEL-LEAK'), false, 'must never leak main conversation turn stats into side conversation');

  p.context.__agyPowertools.dispose();
});

test('Antigravity 2.42.0: official native Chinese Worked for ("处理用时" / "3条更新") and localized wrapped feedback buttons resolve response toolbar cleanly', async () => {
  const p = page(true);
  p.context.location.pathname = '/c/conv-242-zh';
  const renderedKinds = [];
  p.context.HU = m => m?.stepIndex;
  p.context.HC = ({ children }) => children;
  p.context.IC = ({ children }) => children;
  p.context.JC = ({ children }) => children;
  p.context.KC = ({ children }) => children;
  p.context.Uy = 'button';
  p.context.dq = 'icon';
  p.context.Sy = ({ children }) => children;
  p.context.ReactDOM = {
    createRoot: mountEl => ({
      render() {
        renderedKinds.push({ kind: mountEl?.dataset?.agyPowertoolsRoot, parent: mountEl?.parentElement });
      },
      unmount() {}
    })
  };
  p.context.__agyNativeAdapter.installPage = () => true;
  p.context.__agyNativeAdapter.responseIndex = () => 0;
  p.context.__agyPanels = () => ({ Page: () => null, Sidebar: () => null, dispose() {} });

  const makeEl = (extra = {}) => {
    const attrs = new Map();
    const el = {
      isConnected: true,
      dataset: {},
      style: {},
      textContent: '',
      children: [],
      parentElement: null,
      closest: () => null,
      matches: () => false,
      contains: () => false,
      querySelector: () => null,
      querySelectorAll: () => [],
      getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
      setAttribute: (k, v) => { attrs.set(k, String(v)); },
      removeAttribute: k => { attrs.delete(k); },
      insertBefore(node) {
        node.isConnected = true;
        node.parentElement = el;
        node.remove = () => { node.isConnected = false; };
        el.children.push(node);
        return node;
      },
      ...extra
    };
    return el;
  };

  const labelSpan = makeEl({ textContent: '处理用时 12 秒 · 3条更新' });
  const workedTrigger = makeEl({
    textContent: '处理用时 12 秒 · 3条更新',
    querySelectorAll: sel => (sel === 'span' ? [labelSpan] : [])
  });
  const badBtn = makeEl();
  badBtn.setAttribute('aria-label', '无帮助');
  const goodBtn = makeEl();
  goodBtn.setAttribute('aria-label', '有帮助');
  // Wrap each feedback button inside a single-button CompactTooltip wrapper inside actionToolbarRow
  const badTipWrap = makeEl({
    querySelectorAll: sel => (sel === 'button,[role="button"]' ? [badBtn] : [])
  });
  badBtn.parentElement = badTipWrap;
  const goodTipWrap = makeEl({
    querySelectorAll: sel => (sel === 'button,[role="button"]' ? [goodBtn] : [])
  });
  goodBtn.parentElement = goodTipWrap;
  const actionToolbarRow = makeEl({
    querySelectorAll: sel => (sel === 'button,[role="button"]' ? [badBtn, goodBtn] : [])
  });
  badTipWrap.parentElement = actionToolbarRow;
  goodTipWrap.parentElement = actionToolbarRow;

  const response = makeEl({
    querySelector: sel => (sel === '[data-testid="worked-for-collapsible"]' ? workedTrigger : null),
    querySelectorAll: sel => (sel === 'button,[role="button"]' ? [workedTrigger] : [])
  });
  const turnContainer = makeEl({
    querySelector: sel => (sel === '[data-testid="worked-for-collapsible"]' ? workedTrigger : null),
    querySelectorAll: sel => {
      if (sel === '[data-testid="agent-response"]') return [response];
      if (sel === 'button,[role="button"]') return [workedTrigger, badBtn, goodBtn];
      return [];
    }
  });
  response.parentElement = turnContainer;
  actionToolbarRow.parentElement = turnContainer;
  workedTrigger.closest = sel => (sel === '[data-testid="agent-response"]' ? response : null);
  labelSpan.closest = sel => (sel === '[data-testid="agent-response"]' ? response : null);

  p.document.querySelectorAll = sel => (sel === '[data-testid="agent-response"]' ? [response] : []);
  p.context.__agyNativeAdapter.fiber = el => (
    el === response
      ? { memoizedProps: { container: { steps: [{ step: { case: 'userInput' }, metadata: { stepIndex: 0 } }] } }, return: null }
      : null
  );

  const settings = { enabled: true, timing: true, responseBranch: true, turnMeta: true };
  p.context.__agyInitialSettings = { ...settings };
  p.context.__agyPowertoolsHost = raw => {
    const req = JSON.parse(raw);
    queueMicrotask(() => {
      if (req.method === 'state') {
        p.context.__agyPowertoolsReceive(req.id, {
          conversationId: 'conv-242-zh',
          turns: [{
            turnNumber: 1,
            stepIndexStart: 0,
            stepIndexEnd: 3,
            status: 'complete',
            durationMs: 42000,
            completedAtIso: '2026-12-19T06:00:00.000Z',
            shortModel: 'Helium',
            totalInputTokens: 1200,
            outputTokens: 300
          }],
          settings
        });
      } else {
        p.context.__agyPowertoolsReceive(req.id, { ...settings });
      }
    });
  };

  vm.runInContext(source, p.context);
  await new Promise(resolve => setTimeout(resolve, 40));

  assert.equal(labelSpan.textContent, '用时 42秒 3 条进度');
  assert.ok(renderedKinds.some(r => r.kind === 'response-actions' && r.parent === actionToolbarRow), 'response-actions must mount into unwrapped actionToolbarRow');
  assert.ok(renderedKinds.some(r => r.kind === 'turn-meta' && r.parent === actionToolbarRow), 'turn-meta must mount into unwrapped actionToolbarRow');
  p.context.__agyPowertools.dispose();
});
