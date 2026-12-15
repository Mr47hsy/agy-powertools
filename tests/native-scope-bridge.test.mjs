import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { createNativeDeclarationCache, declaredNativeNames } from '../lib/native-cache.mjs';
import { exportClosedBundleScope, installClosedBundleHooks } from '../lib/native-scope-bridge.mjs';

test('declaredNativeNames captures function declarations inside Antigravity 2.39.0 Closure-IIFE and invalidates v1 cache', async () => {
  const bundle = `(function(){'use strict';var Wb=function(a,b){return b};function sjc(a){return a}function* genFn(x){yield x}let I={CascadeConfigSchema:{}};const lHc=(a,b)=>[];})();`;
  const names = declaredNativeNames(bundle);
  for (const expected of ['Wb', 'sjc', 'genFn', 'I', 'lHc']) {
    assert.ok(names.includes(expected), `expected ${expected} in declaredNativeNames`);
  }

  const dir = mkdtempSync(path.join(tmpdir(), 'agy-cache-v2-'));
  try {
    const key = createHash('sha256').update('linux:2.39.0').digest('hex');
    const cacheFile = path.join(dir, `${key}.json`);
    const oldNames = ['onlyOld'];
    writeFileSync(cacheFile, JSON.stringify({
      format: 1,
      version: '2.39.0',
      sourceHash: createHash('sha256').update(bundle).digest('hex'),
      names: oldNames,
      namesHash: createHash('sha256').update(JSON.stringify(oldNames)).digest('hex'),
      etag: '"v1-etag"'
    }));
    let sawConditionalHeader = false;
    const discover = createNativeDeclarationCache({
      directory: dir,
      request: async (_origin, headers = {}) => {
        if (headers['If-None-Match']) sawConditionalHeader = true;
        return { status: 200, headers: { etag: '"v2-etag"' }, source: bundle };
      }
    });
    const loadedNames = await discover('https://127.0.0.1:9999', { version: '2.39.0', cacheScope: 'linux' });
    assert.equal(sawConditionalHeader, false, 'v1 cache must be rejected without sending stale If-None-Match');
    assert.ok(loadedNames.includes('sjc'));
    const persisted = JSON.parse(readFileSync(cacheFile, 'utf8'));
    assert.equal(persisted.format, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('exportClosedBundleScope exports Closure-IIFE symbols via callFrame pause and falls back to [[Scopes]]', async () => {
  const vmSandbox = vm.createContext({});
  vm.runInContext(`
    (function() {
      var Wb = function(s, v) { return { $typeName: s.typeName, ...v }; };
      var tc = function(s, v) { return { ...v, $typeName: s.typeName }; };
      let I = { CascadeConfigSchema: { typeName: 'exa.cortex_pb.CascadeConfig' } };
      function sjc(a) { return a; }
      globalThis.createFileRoute = function(p) { return function() { return p; }; };
      globalThis.__evalInClosure = function(code) { return eval(code); };
    })();
  `, vmSandbox);

  const listeners = new Set();
  const cdpCalls = [];

  const fastClient = {
    onEvent(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async send(method, params = {}) {
      cdpCalls.push({ method, params });
      if (method === 'Runtime.evaluate') {
        const expr = String(params.expression || '');
        if (expr.includes('typeof globalThis.createFileRoute === "function"')) {
          return { result: { type: 'function', objectId: 'obj-route' } };
        }
        if (expr.startsWith('globalThis.createFileRoute(')) {
          setTimeout(() => {
            for (const fn of [...listeners]) {
              fn({
                method: 'Debugger.paused',
                params: {
                  hitBreakpoints: ['bp-77'],
                  callFrames: [{ callFrameId: 'cf-1', location: { scriptId: '77', lineNumber: 8 } }]
                }
              });
            }
          }, 5);
          return { result: { type: 'function', objectId: 'probe-res' } };
        }
      }
      if (method === 'Runtime.getProperties' && params.objectId === 'obj-route') {
        return { internalProperties: [{ name: '[[FunctionLocation]]', value: { value: { scriptId: '77', lineNumber: 8, columnNumber: 35 } } }] };
      }
      if (method === 'Debugger.setBreakpoint') {
        return { breakpointId: 'bp-77' };
      }
      if (method === 'Debugger.evaluateOnCallFrame') {
        const val = vmSandbox.__evalInClosure(params.expression);
        return { result: { type: typeof val, value: val } };
      }
      return {};
    }
  };

  const fastRes = await exportClosedBundleScope(fastClient, { declaredNames: ['Wb', 'tc', 'I', 'sjc', 'nonExistentSymbol'] });
  assert.equal(fastRes.ok, true);
  assert.equal(fastRes.mode, 'callFrame');
  assert.equal(fastRes.exported, 4);
  assert.equal(typeof vmSandbox.__agyScopeExports.Wb, 'function');
  assert.equal(typeof vmSandbox.__agyScopeExports.sjc, 'function');
  assert.equal(vmSandbox.__agyScopeExports.I.CascadeConfigSchema.typeName, 'exa.cortex_pb.CascadeConfig');
  assert.ok(cdpCalls.some(c => c.method === 'Debugger.enable' && c.params?.maxScriptsCacheSize === 1));
  assert.ok(cdpCalls.some(c => c.method === 'Debugger.removeBreakpoint' && c.params.breakpointId === 'bp-77'));
  assert.ok(cdpCalls.some(c => c.method === 'Debugger.disable'));

  // If Debugger.enable times out after V8 starts enabling it, finally must still run Debugger.disable
  const timeoutCalls = [];
  const timeoutClient = {
    onEvent() { return () => {}; },
    async send(method, params = {}) {
      timeoutCalls.push({ method, params });
      if (method === 'Runtime.evaluate') return { result: { type: 'function', objectId: 'obj-route' } };
      if (method === 'Runtime.getProperties') {
        return { internalProperties: [{ name: '[[FunctionLocation]]', value: { value: { scriptId: '77', lineNumber: 8 } } }] };
      }
      if (method === 'Debugger.enable') throw new Error('Debugger.enable 超时');
      return {};
    }
  };
  await assert.rejects(() => exportClosedBundleScope(timeoutClient, { declaredNames: ['Wb'] }), /Debugger\.enable 超时/);
  assert.ok(timeoutCalls.some(c => c.method === 'Debugger.disable'));

  // Fallback [[Scopes]] mode when declaredNames is empty
  let callFunctionArgs = null;
  const fallbackClient = {
    onEvent() { return () => {}; },
    async send(method, params = {}) {
      if (method === 'Runtime.evaluate') {
        const expr = String(params.expression || '');
        if (expr.includes('globalThis.__agyScopeExports = Object.create(null)')) {
          return { result: { type: 'object', objectId: 'target-exports' } };
        }
        return { result: { type: 'function', objectId: 'obj-route-2' } };
      }
      if (method === 'Runtime.getProperties' && params.objectId === 'obj-route-2') {
        return { internalProperties: [{ name: '[[Scopes]]', value: { objectId: 'scopes-arr' } }] };
      }
      if (method === 'Runtime.getProperties' && params.objectId === 'scopes-arr') {
        return {
          result: [
            { name: '0', value: { type: 'object', subtype: 'internal#scope', description: 'Closure', objectId: 'closure-scope-0' } }
          ]
        };
      }
      if (method === 'Runtime.getProperties' && params.objectId === 'closure-scope-0') {
        return {
          result: [
            { name: 'Wb', value: { type: 'function', objectId: 'remote-Wb' } },
            { name: 'I', value: { type: 'object', objectId: 'remote-I' } }
          ]
        };
      }
      if (method === 'Runtime.callFunctionOn' && params.objectId === 'target-exports') {
        callFunctionArgs = params.arguments;
        return {};
      }
      return {};
    }
  };

  const fbRes = await exportClosedBundleScope(fallbackClient, { declaredNames: [] });
  assert.equal(fbRes.ok, true);
  assert.equal(fbRes.mode, 'scopes');
  assert.equal(fbRes.exported, 2);
  assert.equal(callFunctionArgs?.length, 2);
});

test('installClosedBundleHooks wires delegating trampolines for closed-scope resolve, segment, and menu hooks', async () => {
  const ctx = vm.createContext({
    document: { querySelector: () => null },
    __agyNativeBindings: { names: { resolve: 'sjc', segment: 'Yyc', menu: 'lHc' } }
  });
  vm.runInContext(`
    (function() {
      let sjc = function(cfg) { return { ...cfg, baseResolved: true }; };
      let Yyc = function(arg) {
        return {
          leadingSteps: arg.leadingSteps || [],
          tailSteps: [],
          body: { type: 'collapsible', isActive: false, content: { groups: arg.groups || [] } }
        };
      };
      let lHc = function(id) { return [{ id: 'rename', target: id }, { id: 'split' }]; };
      globalThis.createFileRoute = function(p) { return function() { return p; }; };
      globalThis.__evalInClosure = function(code) { return eval(code); };
      globalThis.__callInsideClosure = {
        resolve: cfg => sjc(cfg),
        segment: arg => Yyc(arg),
        menu: (id, opts) => lHc(id, opts)
      };
    })();
  `, ctx);

  const listeners = new Set();
  const mockClient = {
    onEvent(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async send(method, params = {}) {
      if (method === 'Runtime.evaluate') {
        const expr = String(params.expression || '');
        if (expr.includes('typeof globalThis.createFileRoute === "function"')) {
          return { result: { type: 'function', objectId: 'route-fn' } };
        }
        if (expr.startsWith('globalThis.__agyScopeTrampolines[')) {
          const fn = vm.runInContext(expr, ctx);
          return fn ? { result: { type: 'function', objectId: `tramp:${expr}` } } : { result: { type: 'undefined' } };
        }
        if (expr.startsWith('globalThis.createFileRoute(')) {
          setTimeout(() => {
            for (const fn of [...listeners]) {
              fn({
                method: 'Debugger.paused',
                params: {
                  hitBreakpoints: ['bp-hook'],
                  callFrames: [{ callFrameId: 'cf-hook', location: { scriptId: '99', lineNumber: 12 }, scopeChain: [] }]
                }
              });
            }
          }, 5);
          return { result: { type: 'function', objectId: 'probe' } };
        }
        const value = vm.runInContext(expr, ctx);
        return { result: { type: typeof value, value } };
      }
      if (method === 'Runtime.getProperties' && params.objectId === 'route-fn') {
        return { internalProperties: [{ name: '[[FunctionLocation]]', value: { value: { scriptId: '99', lineNumber: 12, columnNumber: 0 } } }] };
      }
      if (method === 'Debugger.setBreakpoint') return { breakpointId: 'bp-hook' };
      if (method === 'Debugger.evaluateOnCallFrame') {
        const value = ctx.__evalInClosure(params.expression);
        return { result: { type: typeof value, value } };
      }
      return {};
    }
  };

  await exportClosedBundleScope(mockClient, { declaredNames: ['sjc', 'Yyc', 'lHc'] });
  const res = await installClosedBundleHooks(mockClient, ['sjc', 'Yyc', 'lHc']);
  assert.equal(res.ok, true);
  assert.deepEqual(res.hooked, ['sjc', 'Yyc', 'lHc']);

  // Provide bridged protobuf schemas and run native-client.js inside the same context
  Object.assign(ctx, {
    I: {
      CascadeConfigSchema: { typeName: 'exa.cortex_pb.CascadeConfig' },
      CascadePlannerConfigSchema: { typeName: 'exa.cortex_pb.CascadePlannerConfig' },
      PromptSectionCustomizationConfigSchema: { typeName: 'exa.cortex_pb.PromptSectionCustomizationConfig' },
      PromptSectionSchema: { typeName: 'exa.cortex_pb.PromptSection' }
    },
    Wb: (schema, init = {}) => ({ $typeName: schema.typeName, ...init }),
    tc: (schema, val = {}) => ({ ...structuredClone(val), $typeName: schema.typeName })
  });
  vm.runInContext(readFileSync(new URL('../lib/native-client.js', import.meta.url), 'utf8'), ctx);
  ctx.__agyNativeAdapter.setStageUpdates(true);

  // Calling the actual closure-scoped sjc/Yyc inside the IIFE routes through the trampoline -> __agyScopeHooks!
  const resolvedCfg = ctx.__callInsideClosure.resolve({});
  assert.equal(resolvedCfg.baseResolved, true);
  assert.equal(resolvedCfg.plannerConfig.$typeName, 'exa.cortex_pb.CascadePlannerConfig');
  assert.equal(resolvedCfg.plannerConfig.promptSectionCustomizationConfig.$typeName, 'exa.cortex_pb.PromptSectionCustomizationConfig');
  assert.equal(resolvedCfg.plannerConfig.promptSectionCustomizationConfig.appendPromptSections[0].title, 'powertools_stage_updates');

  const step = { type: 'step', step: { step: { case: 'plannerResponse', value: { response: 'Checking files...' } } } };
  const folded = ctx.__callInsideClosure.segment({ groups: [], leadingSteps: [step] });
  assert.equal(folded.leadingSteps.length, 0);
  assert.equal(folded.body.content.groups.length, 1);

  ctx.__agyNativeAdapter.dispose();
  assert.equal(ctx.__agyScopeHooks.sjc, ctx.__agyScopeOriginals.sjc);
  assert.equal(ctx.__agyScopeHooks.Yyc, ctx.__agyScopeOriginals.Yyc);
});

test('degraded protobuf bindings never inject typeless PromptSectionCustomizationConfig into sendUserCascadeMessage', async () => {
  const bindingsCode = readFileSync(new URL('../lib/native-bindings.js', import.meta.url), 'utf8');
  const clientCode = readFileSync(new URL('../lib/native-client.js', import.meta.url), 'utf8');

  // Strict @bufbuild/protobuf v2 validator reproducing Antigravity 2.39.0's exact error message
  function validateCascadeConfigProto(cascadeConfig) {
    if (cascadeConfig === undefined) return;
    const psConfig = cascadeConfig?.plannerConfig?.promptSectionCustomizationConfig;
    if (psConfig !== undefined && psConfig?.$typeName !== 'exa.cortex_pb.PromptSectionCustomizationConfig') {
      throw new Error(
        `Cannot use field exa.cortex_pb.PromptSectionCustomizationConfig.remove_prompt_sections with message ${psConfig?.$typeName}`
      );
    }
  }

  const sentPayloads = [];
  const service = {
    forkConversation() {},
    async sendUserCascadeMessage(payload) {
      validateCascadeConfigProto(payload?.cascadeConfig);
      sentPayloads.push(payload);
      return { ok: true };
    }
  };
  const element = { '__reactFiber$fixture': { tag: 10, type: {}, memoizedProps: { value: service }, return: null } };

  const degradedCtx = vm.createContext({
    document: { querySelector: () => element },
    __agyDeclaredNames: []
  });
  vm.runInContext(bindingsCode, degradedCtx);
  const resolved = degradedCtx.__agyResolveNativeBindings();
  assert.ok(resolved.degraded.includes('I'));
  assert.ok(resolved.degraded.includes('Wb'));
  assert.equal(resolved.bindings.Wb.__agyFallback, true);
  assert.equal(resolved.bindings.tc.__agyFallback, true);

  Object.assign(degradedCtx, resolved.bindings);
  vm.runInContext(clientCode, degradedCtx);

  const adapter = degradedCtx.__agyNativeAdapter;
  adapter.setEnabled(true);
  adapter.setStageUpdates(true);
  assert.equal(adapter.canConfigureCascadeProto(), false);

  // Sending a chat message with stageUpdates=true MUST NOT crash or mutate cascadeConfig with typeless {}!
  await assert.doesNotReject(() => service.sendUserCascadeMessage({ cascadeId: 'chat-239', items: [{ text: 'hello' }] }));
  assert.equal(sentPayloads.length, 1);
  assert.equal(sentPayloads[0].cascadeConfig, undefined);
});

test('retrieveUserQuotaSummary supports Antigravity 2.39.0 core.cloudCodeService(boolean) and Redux modelQuotaApi fallbacks', async () => {
  const clientCode = readFileSync(new URL('../lib/native-client.js', import.meta.url), 'utf8');
  const cloudCalls = [];
  const conversationSvc = {
    forkConversation() {},
    sendUserCascadeMessage() {}
  };
  const cloudCodeSvc = {
    async retrieveUserQuotaSummary(forceRefresh) {
      cloudCalls.push(forceRefresh);
      assert.equal(typeof forceRefresh, 'boolean', '2.39.0 cloudCodeService expects a strict boolean argument');
      return { response: { groups: [{ groupName: 'Claude', buckets: [{ remainingFraction: 0.75 }] }] } };
    }
  };
  const reduxStore = {
    getState: () => ({
      modelQuotaApi: {
        queries: {
          all: {
            data: { groups: [{ groupName: 'Gemini', buckets: [{ remainingFraction: 0.9 }] }] }
          }
        }
      }
    }),
    dispatch() {}
  };

  let activeCloudSvc = cloudCodeSvc;
  const makeRoot = () => ({
    '__reactFiber$root': {
      tag: 10,
      type: { id: 'core' },
      memoizedProps: { value: { core: { conversationService: conversationSvc, cloudCodeService: activeCloudSvc }, store: reduxStore } },
      return: null
    }
  });

  const ctx = vm.createContext({
    document: { querySelector: () => makeRoot() }
  });
  vm.runInContext(clientCode, ctx);
  const adapter = ctx.__agyNativeAdapter;

  const reply1 = await adapter.retrieveUserQuotaSummary({});
  const reply2 = await adapter.retrieveUserQuotaSummary({ forceRefresh: true });
  assert.deepEqual(cloudCalls, [false, true]);
  assert.equal(reply1.response.groups[0].groupName, 'Claude');
  assert.equal(reply2.response.groups[0].groupName, 'Claude');

  // When cloudCodeService is also unavailable, falls back to Redux modelQuotaApi cache
  activeCloudSvc = null;
  const reply3 = await adapter.retrieveUserQuotaSummary({});
  assert.equal(reply3.response.groups[0].groupName, 'Gemini');
});
