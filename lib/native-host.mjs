import { readFileSync, statSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { devToolsPortFile } from './paths.mjs';
import { getAppDataDir } from './session-parser.mjs';
import { createNativeDeclarationCache, isLoopbackHubUrl } from './native-cache.mjs';
import { exportClosedBundleScope, installClosedBundleHooks } from './native-scope-bridge.mjs';
import { checkForUpdates, createUpdateCheckStore, projectInfo } from './updates.mjs';
import { startUpdate, updateStatus } from './update-manager.mjs';
export { declaredNativeNames } from './native-cache.mjs';
import { createSettingsStore } from './settings.mjs';
import { usageDashboard } from './analytics.mjs';
import { createPricingStore, estimateCost } from './pricing.mjs';
import { createQuotaTracker } from './quota.mjs';
import { estimateRequestsCost, summarizeSubagentSession } from './subagents.mjs';
import { copyLocalFile, discoverOpenWithApps, isRemoteSshEnvironment, openFileWithApp, openLocalFile, readLocalFileForAttach, resolveVerifiedLocalFilePath } from './launcher.mjs';
import { createRemoteTelemetryBridge, parseSshWindowTitle, resolveRemotePosixPath } from './ssh-remote.mjs';
import { createWslCdpBridge, isWslEnvironment } from './wsl.mjs';

export function pricedSession(parsed, rates, settings) {
  const requests = parsed.requests || [];
  const cost = list => estimateRequestsCost(list, rates, { pricingMode: settings.pricingMode || 'standard' });
  // Requests may arrive out of order. Turn ranges are chronological and disjoint.
  const indexed = requests.filter(r => Number.isInteger(r.stepIndex)).sort((a, b) => a.stepIndex - b.stepIndex);
  let next = 0;
  const turns = (parsed.turns || []).map(turn => {
    while (next < indexed.length && indexed[next].stepIndex < turn.stepIndexStart) next++;
    const start = next;
    while (next < indexed.length && indexed[next].stepIndex <= turn.stepIndexEnd) next++;
    return { ...turn, costUsd: next > start ? cost(indexed.slice(start, next)) : null };
  });
  return { ...parsed, turns, costUsd: cost(requests), settings };
}

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), 'native-ui.js');
const HUB_TITLE_RE = /(?:(?:^| - |\(\d+\) )Antigravity(?:\s*(?:\([^)]+\)|\[[^\]]+\]))?|(?:\s|^)(?:\((?:SSH|WSL):\s*[^)]+\)|\[(?:SSH|WSL):\s*[^\]]+\]))$/i;
const HUB_PATH_RE = /^\/(?:c\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}|powertools|customizations|automations|settings|projects|workspaces|chat)(?:\/|$)/;
const AUTH_SCREEN_PATH_RE = /^\/(?:onboarding|login|signin|welcome)(?:\/|$)/;
const loopbackPageUrl = target => {
  if (target?.type !== 'page') return null;
  try {
    const url = new URL(target.url);
    return isLoopbackHubUrl(url) ? url : null;
  } catch {
    return null;
  }
};
const matchesHub = (target, url) =>
  HUB_TITLE_RE.test(target.title || '') ||
  HUB_PATH_RE.test(url.pathname) ||
  AUTH_SCREEN_PATH_RE.test(url.pathname);
export const isHubTarget = target => {
  const url = loopbackPageUrl(target);
  return Boolean(url && matchesHub(target, url));
};

export function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    let sequence = 0;
    const listeners = new Set();
    const timeout = setTimeout(() => { socket.close(); reject(new Error('调试接口连接超时')); }, 4000);
    const close = () => {
      for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error('调试接口已断开')); }
      pending.clear();
    };
    socket.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('调试接口不可用')); });
    socket.addEventListener('close', close);
    socket.addEventListener('message', event => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      const p = pending.get(message.id);
      if (p) {
        clearTimeout(p.timer); pending.delete(message.id);
        if (message.error) p.reject(new Error(message.error.message)); else p.resolve(message.result);
      } else for (const listener of [...listeners]) listener(message);
    });
    socket.addEventListener('open', () => {
      clearTimeout(timeout);
      resolve({
        socket,
        onEvent: listener => {
          listeners.add(listener);
          return () => { listeners.delete(listener); };
        },
        send(method, params = {}) {
          if (socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('调试接口已断开'));
          return new Promise((resolve, reject) => {
            const id = ++sequence;
            const timeoutMs = ['Page.captureScreenshot', 'Runtime.evaluate', 'Runtime.getProperties', 'Runtime.callFunctionOn', 'Debugger.evaluateOnCallFrame', 'Debugger.enable', 'Debugger.setBreakpoint'].includes(method) ? 15000 : 5000;
            const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} 超时`)); }, timeoutMs);
            pending.set(id, { resolve, reject, timer });
            socket.send(JSON.stringify({ id, method, params }));
          });
        }
      });
    });
  });
}

export function findIdentifier(result, keys = ['conversationId', 'conversation_id', 'cascadeId', 'cascade_id']) {
  if (!result || typeof result !== 'object') return null;
  for (const key of keys) if (typeof result[key] === 'string' && result[key]) return result[key];
  for (const value of Object.values(result)) {
    if (value && typeof value === 'object') { const id = findIdentifier(value, keys); if (id) return id; }
  }
  return null;
}

const nativeDeclarations = createNativeDeclarationCache();
const pluginVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

function statStamp(filePath) {
  try {
    const st = statSync(filePath);
    return `${Math.trunc(st.mtimeMs)}:${st.size}`;
  } catch {
    return '0:0';
  }
}

export function conversationStateFilesStamp(conversationId, appDataDir = getAppDataDir()) {
  if (!conversationId || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(conversationId)) return '';
  const brainDir = join(appDataDir, 'brain', conversationId);
  const logsDir = join(brainDir, '.system_generated', 'logs');
  const dbBase = join(appDataDir, 'conversations', `${conversationId}.db`);
  return [
    statStamp(join(logsDir, 'transcript.jsonl')),
    statStamp(dbBase),
    statStamp(`${dbBase}-wal`),
    statStamp(join(logsDir, 'telemetry.jsonl')),
    statStamp(join(logsDir, 'powertools-telemetry.jsonl')),
    statStamp(join(brainDir, 'task.md'))
  ].join('|');
}

export function nativeSource(origin, declaredNames = []) {
  const dashboard = readFileSync(join(dirname(scriptPath), 'dashboard.mjs'), 'utf8').replaceAll('export function', 'function');
  const cache = readFileSync(join(dirname(scriptPath), 'cache.mjs'), 'utf8').replaceAll('export function', 'function');
  const bindings = readFileSync(join(dirname(scriptPath), 'native-bindings.js'), 'utf8');
  const aliases = ['B', 'HC', 'IC', 'JC', 'KC', 'GC', 'Uy', 'XP', 'UP', 'TP', 'VP', 'dq', 'k0', 'Sy', 'kT', 'lT', 'mT', 'nT', 'um', 'HU', 'I', 'tc', 'Wb', 'IJ', 'LN', 'VD', 'Wz', 'YF', 'MUa', 'Gy', 'Shd'];
  const sshPaste = readFileSync(join(dirname(scriptPath), 'native-ssh-paste.mjs'), 'utf8').replaceAll('export function', 'function');
  const scripts = [
    sshPaste,
    ...['native-client.js', 'calendar-vendor.js', 'native-panels.js', 'native-ui.js'].map(name =>
      readFileSync(join(dirname(scriptPath), name), 'utf8')
    )
  ].join('\n');
  return `if(location.origin===${JSON.stringify(origin)} && window===window.top && (globalThis.__agyPowertools?.version!==${JSON.stringify(pluginVersion)}||globalThis.__agyPowertools?.status?.healthy===false) && !globalThis.__agyNativeBootPending){\nglobalThis.__agyDefaultSettings=${JSON.stringify(createSettingsStore().get ? Object.assign({}, createSettingsStore().get()) : {})};\nglobalThis.__agyInitialSettings=${JSON.stringify(createSettingsStore().get())};\nglobalThis.__agyProject=${JSON.stringify(projectInfo())};\n(()=>{${dashboard}\n${cache}\nglobalThis.__agyDashboard={modelIdentity,timestampToMs,resolveWeeklyQuotaWindow,dateRange,summarizeRequests,subscriptionIdentity,cacheObservation,distributionModels,annotateCacheAnomalies};})();\n${bindings}\nglobalThis.__agyNativeBootPending=true;\n(function(){let routeWait=0;(function boot(){if(!document.head||!document.body||!globalThis.ReactDOM?.createRoot){setTimeout(boot,100);return;}if(!globalThis.createFileRoute&&routeWait<12){routeWait++;setTimeout(boot,100);return;}const finish=resolved=>{try{globalThis.__agyNativeBindings=resolved.bindings;globalThis.__agyNativeBindingNames=resolved.names;globalThis.__agyDegradedBindings=resolved.degraded||[];delete globalThis.__agyCompatibilityError;try{delete globalThis.__agyScopeExports;}catch{}(function({${aliases.join(',')}}){\n${scripts}\n})(resolved.bindings);}catch(error){globalThis.__agyCompatibilityError=error?.message||String(error);console.error(error);}};const tryResolve=()=>{globalThis.__agyPowertools?.dispose();return globalThis.__agyResolveNativeBindings(${JSON.stringify(declaredNames)});};const callBootHost=(method,extra={})=>new Promise((resolve,reject)=>{if(typeof globalThis.__agyPowertoolsHost!=='function'){reject(new Error('host unavailable'));return;}const reqId=-Math.floor(Math.random()*1e9+1);const prevRecv=globalThis.__agyPowertoolsReceive;let done=false;const cleanup=()=>{clearTimeout(timer);if(globalThis.__agyPowertoolsReceive===bootRecv)globalThis.__agyPowertoolsReceive=prevRecv;};const bootRecv=(id,payload)=>{if(id===reqId){if(done)return;done=true;cleanup();if(payload?.error)reject(new Error(payload.error));else resolve(payload);return;}if(typeof prevRecv==='function')return prevRecv(id,payload);};const timer=setTimeout(()=>{if(!done){done=true;cleanup();reject(new Error(method+' timeout'));}},15000);globalThis.__agyPowertoolsReceive=bootRecv;try{globalThis.__agyPowertoolsHost(JSON.stringify({id:reqId,method,...extra}));}catch(err){if(!done){done=true;cleanup();reject(err);}}});try{const first=tryResolve();if(!(first.degraded?.length>0)||typeof globalThis.__agyPowertoolsHost!=='function'||typeof globalThis.createFileRoute!=='function'||globalThis.__agyScopeOriginals){finish(first);delete globalThis.__agyNativeBootPending;return;}callBootHost('native.bridgeScope').then(async()=>{const bridged=tryResolve();const hookVars=[bridged.names.resolve,bridged.names.segment,bridged.names.menu].filter(Boolean);if(hookVars.length){try{await callBootHost('native.installScopeHooks',{names:hookVars});}catch{}}finish(bridged);}).catch(()=>{try{delete globalThis.__agyScopeExports;}catch{}finish(first);}).finally(()=>{delete globalThis.__agyNativeBootPending;});}catch(error){globalThis.__agyCompatibilityError=error.message;console.error(error);delete globalThis.__agyNativeBootPending;}})();})();\n}`;
}

const isTransientTimeoutError = error => {
  const name = error?.name || '';
  const code = error?.code || error?.cause?.code || '';
  return name === 'TimeoutError' || name === 'AbortError' || code === 'ABORT_ERR' || code === 'UND_ERR_HEADERS_TIMEOUT' || code === 'UND_ERR_BODY_TIMEOUT';
};

export function startNativeIntegration({
  parseSessionData,
  portFile,
  dataDir = join(homedir(), '.gemini', 'antigravity', 'plugin_data', 'agy-powertools'),
  onStatus = console.log,
  onMissingDebugPort,
  onDebugPortReady,
  connect = connectCdp,
  discover = nativeDeclarations,
  remoteTelemetry,
  wsl = isWslEnvironment(),
  createCdpBridge = createWslCdpBridge
}) {
  const settings = createSettingsStore(dataDir);
  const pricing = createPricingStore(dataDir);
  const quota = createQuotaTracker(dataDir);
  const updateChecks = createUpdateCheckStore(dataDir);
  const remote = remoteTelemetry ?? createRemoteTelemetryBridge({ onStatus: message => status(message) });
  let wslBridge = null, usingWslBridge = false;
  let openWithCache = null, openWithCachedAt = 0;
  const listOpenWithApps = () => {
    const nowMs = Date.now();
    if (!openWithCache || nowMs - openWithCachedAt > 60000) {
      openWithCache = discoverOpenWithApps().map(({ id, label, kind, icon }) => ({ id, label, kind, icon }));
      openWithCachedAt = nowMs;
    }
    return openWithCache;
  };
  const activePortFile = devToolsPortFile({ portFile });
  const clients = new Map();
  const localStateCache = new Map();
  let stateRevSeq = 0;
  let stopped = false, polling = false, lastStatus = '', debugPortReached = false, lastPageTargets = [];
  const status = message => { if (message !== lastStatus) { lastStatus = message; onStatus(`[native-ui] ${message}`); } };
  const broadcastSettings = async (excludeClient = null) => {
    const snap = JSON.stringify(settings.get());
    for (const c of clients.values()) {
      if (c === excludeClient) continue;
      try {
        await c.send('Runtime.evaluate', { expression: `globalThis.__agyPowertools?.syncSettings?.(${snap})` });
      } catch {}
    }
  };

  const attach = async target => {
    const client = await connect(target.webSocketDebuggerUrl);
    const origin = new URL(target.url).origin;
    const mainFrame = (await client.send('Page.getFrameTree')).frameTree.frame.id;
    const contexts = new Set();
    const resolveHost = async () => {
      if (client.sshHost) return client.sshHost;
      if (client.sshKind !== 'ssh') return '';
      try {
        const res = await client.send('Runtime.evaluate', {
          expression: `(async()=>{let sshHost='';const ssh=globalThis.sshRemote;if(ssh?.kind==='ssh'&&typeof ssh.getState==='function'){try{const st=await ssh.getState();if(typeof st?.currentHost==='string')sshHost=st.currentHost.trim();}catch{}}return{sshHost,title:typeof document!=='undefined'?document.title||'':''};})()`,
          awaitPromise: true,
          returnByValue: true
        });
        const v = res.result?.value;
        const found = (v && typeof v === 'object' && v.sshHost ? String(v.sshHost).trim() : '')
          || (v && typeof v === 'object' ? parseSshWindowTitle(v.title) : '');
        if (found) client.sshHost = found;
      } catch { /* Keep unresolved if renderer is navigating. */ }
      return client.sshHost || '';
    };
    clients.set(target.id, client);
    client.socket.addEventListener('close', () => { if (clients.get(target.id) === client) clients.delete(target.id); });
    client.onEvent(async event => {
      if (event.method === 'Runtime.executionContextCreated') {
        const context = event.params.context;
        if (context.origin === origin && context.auxData?.isDefault && context.auxData.frameId === mainFrame) contexts.add(context.id);
        return;
      }
      if (event.method === 'Runtime.executionContextDestroyed') { contexts.delete(event.params.executionContextId); return; }
      if (event.method === 'Runtime.executionContextsCleared') { contexts.clear(); return; }
      if (event.method !== 'Runtime.bindingCalled' || event.params.name !== '__agyPowertoolsHost') return;
      const contextId = event.params.executionContextId;
      if (!contexts.has(contextId)) return;
      let request;
      try { if (event.params.payload.length > 65536) return; request = JSON.parse(event.params.payload); } catch { return; }
      if (!Number.isInteger(request.id)) return;
      let reply;
      try {
        if (!settings.get().enabled && !['native.bridgeScope', 'native.installScopeHooks', 'settings.get', 'settings.set', 'settings.reset', 'update.check', 'update.autoCheck', 'update.dismiss', 'update.install', 'update.status'].includes(request.method)) {
          throw new Error('Powertools 已关闭');
        }
        if (request.method === 'native.bridgeScope') {
          const prev = client.scopeBridgeLock || Promise.resolve();
          const job = prev.catch(() => {}).then(() => exportClosedBundleScope(client, { contextId, declaredNames: client.declaredNames }));
          client.scopeBridgeLock = job;
          reply = await job;
        }
        else if (request.method === 'native.installScopeHooks') {
          const prev = client.scopeBridgeLock || Promise.resolve();
          const job = prev.catch(() => {}).then(() => installClosedBundleHooks(client, request.names, { contextId }));
          client.scopeBridgeLock = job;
          reply = await job;
        }
        else if (request.method === 'state') {
          const sshHost = await resolveHost();
          const currentSettings = settings.get();
          const pricingMode = currentSettings.pricingMode || 'standard';
          if (sshHost) {
            const parsed = await remote.state(sshHost, { conversationId: request.conversationId, execution: request.execution });
            reply = pricedSession(parsed, pricing.get().rates, currentSettings);
          } else {
            const cid = typeof request.conversationId === 'string' ? request.conversationId : '';
            const filesStamp = conversationStateFilesStamp(cid);
            const hasRealFiles = Boolean(filesStamp && filesStamp !== '0:0|0:0|0:0|0:0|0:0|0:0');
            const ex = request.execution && typeof request.execution === 'object' ? request.execution : null;
            const execStamp = ex ? JSON.stringify(ex) : '';
            const pricingState = pricing.get();
            const pricingStamp = `${pricingState.checkedAt || ''}:${JSON.stringify(pricingState.rates || [])}`;
            const fingerprint = hasRealFiles
              ? `${filesStamp}#${execStamp}#${pricingMode}#${pricingStamp}#${JSON.stringify(currentSettings)}`
              : '';
            const cached = hasRealFiles ? localStateCache.get(cid) : null;
            if (cached && cached.fingerprint === fingerprint) {
              if (request.knownRev === cached.rev) {
                reply = { unchanged: true, conversationId: cid, stateRev: cached.rev };
              } else {
                reply = { ...cached.payload, stateRev: cached.rev };
              }
            } else {
              const parsed = parseSessionData(cid, { includeSessions: false, strict: true, execution: request.execution });
              const payload = pricedSession(parsed, pricingState.rates, currentSettings);
              if (payload.progress?.status === 'running' && Number.isFinite(payload.progress.phaseElapsedMs)) {
                payload.progress = { ...payload.progress, phaseStartedAtMs: Date.now() - payload.progress.phaseElapsedMs };
              }
              const rev = ++stateRevSeq;
              if (hasRealFiles) {
                localStateCache.delete(cid);
                localStateCache.set(cid, { fingerprint, rev, payload });
                if (localStateCache.size > 16) localStateCache.delete(localStateCache.keys().next().value);
              }
              reply = { ...payload, stateRev: rev };
            }
          }
        }
        else if (request.method === 'subagents.stats') {
          const ids = Array.isArray(request.conversationIds)
            ? [...new Set(request.conversationIds.filter(id => typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(id)))].slice(0, 64)
            : [];
          const rates = pricing.get().rates;
          const pricingMode = settings.get().pricingMode || 'standard';
          const items = {};
          const sshHost = await resolveHost();
          const remoteSessions = sshHost && ids.length ? (await remote.subagents(sshHost, { conversationIds: ids }))?.sessions || {} : null;
          for (const id of ids) {
            try {
              const parsed = remoteSessions ? remoteSessions[id] : parseSessionData(id, { includeSessions: false, strict: true });
              const summary = summarizeSubagentSession(parsed, rates, { pricingMode });
              if (summary && (summary.telemetry?.stepCount > 0 || summary.telemetry?.requestCount > 0 || summary.contextWindow?.usedTokens > 0)) {
                items[id] = summary;
              }
            } catch { /* Skip unreadable or uninitialized subagent. */ }
          }
          reply = { items };
        }
        else if (request.method === 'settings.get') reply = settings.get();
        else if (request.method === 'settings.set') {
          reply = settings.set(request.settings);
          void broadcastSettings(client);
        }
        else if (request.method === 'settings.reset') {
          reply = settings.reset();
          void broadcastSettings(client);
        }
        else if (request.method === 'dashboard') {
          const sshHost = await resolveHost();
          const activeEmail = typeof request.accountKey === 'string' ? request.accountKey.trim().toLowerCase() : '';
          if (!sshHost && activeEmail) quota.recordAccount(activeEmail, Date.now());
          const data = sshHost
            ? await remote.dashboard(sshHost, { force: request.force === true })
            : usageDashboard(process.env.ANTIGRAVITY_APP_DATA_DIR || join(homedir(), '.gemini', 'antigravity'), { force: request.force === true });
          const prices = pricing.get();
          const pricingMode = settings.get().pricingMode || 'standard';
          reply = {
            ...data,
            isRemoteSsh: Boolean(sshHost),
            pricing: { ...prices, mode: pricingMode },
            quotaSamples: quota.samples(activeEmail),
            activeAccountEmail: activeEmail,
            requests: data.requests.map(r => ({ ...r, costUsd: estimateCost(r, prices.rates, { pricingMode }) })),
            errors: data.errors || []
          };
        }
        else if (request.method === 'update.check') {
          reply = await checkForUpdates({ currentVersion: pluginVersion });
          updateChecks.recordResult(reply, { currentVersion: pluginVersion, clientVersion: typeof request.clientVersion === 'string' ? request.clientVersion : '' });
        }
        else if (request.method === 'update.autoCheck') {
          reply = await updateChecks.autoCheck({
            currentVersion: pluginVersion,
            clientVersion: typeof request.clientVersion === 'string' ? request.clientVersion : '',
            force: request.force === true,
            autoEnabled: settings.get().autoCheckUpdates !== false
          });
        }
        else if (request.method === 'update.dismiss') {
          reply = updateChecks.dismiss(typeof request.version === 'string' ? request.version : '', pluginVersion);
        }
        else if (request.method === 'update.install') reply = await startUpdate({ currentVersion: pluginVersion, expectedVersion: request.version });
        else if (request.method === 'update.status') reply = updateStatus(undefined, pluginVersion);
        else if (request.method === 'pricing.refresh') reply = await pricing.refresh();
        else if (request.method === 'quota.observe') {
          reply = quota.observe(
            request.groups,
            usageDashboard(process.env.ANTIGRAVITY_APP_DATA_DIR || join(homedir(), '.gemini', 'antigravity'), { force: request.force !== false }).requests,
            pricing.get().rates,
            Date.now(),
            request.accountKey,
            { pricingMode: settings.get().pricingMode || 'standard' }
          );
        }
        else if (request.method === 'file.open') {
          if (!settings.get().fileContextMenu) throw new Error('文件右键菜单已关闭');
          if (await resolveHost()) throw new Error('SSH 远端文件暂不支持在本地直接打开，请使用“复制路径”');
          reply = await openLocalFile(request.uri, { action: 'open' });
        }
        else if (request.method === 'file.openWithList') {
          if (!settings.get().fileContextMenu) throw new Error('文件右键菜单已关闭');
          if (await resolveHost()) {
            reply = { ok: true, sshUnsupported: true, apps: [] };
          } else {
            reply = { ok: true, apps: listOpenWithApps() };
          }
        }
        else if (request.method === 'file.openWith') {
          if (!settings.get().fileContextMenu) throw new Error('文件右键菜单已关闭');
          if (await resolveHost()) throw new Error('SSH 远端文件暂不支持在本地直接打开，请使用“复制路径”');
          reply = await openFileWithApp(request.uri, request.appId, {
            line: request.line ?? null,
            column: request.column ?? null
          });
        }
        else if (request.method === 'file.reveal') {
          if (!settings.get().fileContextMenu) throw new Error('文件右键菜单已关闭');
          if (await resolveHost()) throw new Error('SSH 远端文件暂不支持在本地直接打开，请使用“复制路径”');
          reply = await openLocalFile(request.uri, { action: 'reveal' });
        }
        else if (request.method === 'file.copy') {
          if (!settings.get().fileContextMenu) throw new Error('文件右键菜单已关闭');
          if (await resolveHost()) throw new Error('SSH 远端文件暂不支持在本地直接打开，请使用“复制路径”');
          reply = await copyLocalFile(request.uri);
        }
        else if (request.method === 'file.path') {
          if (!settings.get().fileContextMenu) throw new Error('文件右键菜单已关闭');
          const sshHost = await resolveHost();
          reply = { ok: true, path: sshHost ? resolveRemotePosixPath(request.uri) : await resolveVerifiedLocalFilePath(request.uri) };
        }
        else if (request.method === 'file.attach') {
          if (!settings.get().fileContextMenu) throw new Error('文件右键菜单已关闭');
          const sshHost = await resolveHost();
          if (sshHost) {
            const remotePath = resolveRemotePosixPath(request.uri);
            const cleanUri = String(request.uri || '').trim();
            const name = remotePath.split('/').filter(Boolean).pop() || remotePath;
            reply = { ok: true, mode: 'mention', kind: request.isDirectory ? 'directory' : 'file', uri: cleanUri, path: remotePath, name, isDirectory: Boolean(request.isDirectory) };
          } else {
            reply = await readLocalFileForAttach(request.uri);
          }
        }
        else throw new Error('不支持的操作');
      } catch (error) { reply = { error: error.message }; }
      try {
        await client.send('Runtime.evaluate', {
          expression: `globalThis.__agyPowertoolsReceive?.(${JSON.stringify(request.id)},${JSON.stringify(reply)})`,
          contextId: event.params.executionContextId
        });
      } catch { /* Navigation invalidates the old context. */ }
    });
    await client.send('Runtime.enable');
    await client.send('Runtime.addBinding', { name: '__agyPowertoolsHost' });
    const agent = await client.send('Runtime.evaluate', {
      expression: `(async()=>{const ua=navigator.userAgent||'';const ssh=globalThis.sshRemote;let sshHost='';if(ssh?.kind==='ssh'&&typeof ssh.getState==='function'){try{const st=await ssh.getState();if(typeof st?.currentHost==='string')sshHost=st.currentHost.trim();}catch{}}const isHub=Boolean(/Antigravity\\//.test(ua)||globalThis.electronNative||globalThis.sshRemote||globalThis.createFileRoute);return{ua,isHub,sshKind:ssh?.kind||'',sshHost,title:typeof document!=='undefined'?document.title||'':''};})()`,
      awaitPromise: true,
      returnByValue: true
    });
    const probe = agent.result?.value;
    if (probe && typeof probe === 'object' && probe.isHub === false) {
      client.socket.close();
      clients.delete(target.id);
      return;
    }
    const ua = typeof probe === 'string' ? probe : (probe && typeof probe === 'object' ? String(probe.ua || '') : '');
    const version = ua.match(/Antigravity\/([0-9.]+)/)?.[1] || 'unknown';
    client.sshKind = probe && typeof probe === 'object' ? String(probe.sshKind || '') : '';
    client.sshHost = (probe && typeof probe === 'object' && probe.sshHost ? String(probe.sshHost).trim() : '')
      || parseSshWindowTitle(target.title)
      || (probe && typeof probe === 'object' ? parseSshWindowTitle(probe.title) : '');
    const fallbackFetch = async (_origin, reqHeaders = {}) => {
      const primaryUrl = new URL('/main.js', origin).href;
      const fetchInit = { headers: reqHeaders, mode: 'same-origin', redirect: 'error' };
      const slotKey = `__agyBundleTmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const CHUNK_CHARS = 512 * 1024;
      const MAX_CHARS = 32 * 1024 * 1024;
      try {
        const fetched = await client.send('Runtime.evaluate', {
          expression: `(async()=>{const origin=${JSON.stringify(origin)},init=${JSON.stringify(fetchInit)},slot=${JSON.stringify(slotKey)},maxChunk=${CHUNK_CHARS},maxTotal=${MAX_CHARS};const pack=async r=>{const headers={etag:r.headers.get('etag')||undefined,'last-modified':r.headers.get('last-modified')||undefined};if(!r.ok)return{status:r.status,source:'',headers};const text=await r.text();if(text.length>maxTotal)throw new Error('原生界面组件过大');if(text.length>maxChunk){globalThis[slot]=text;return{status:r.status,chunked:true,length:text.length,headers};}return{status:r.status,source:text,headers};};const tryUrl=async u=>pack(await fetch(u,init));const primary=await tryUrl(${JSON.stringify(primaryUrl)}).catch(()=>({status:0,source:'',headers:{}}));if(primary.status===200||primary.status===304)return primary;if(typeof document==='undefined'||location.origin!==origin)return primary;const scripts=[...(document.scripts||[])].map(s=>s?.src||'').filter(s=>{try{const u=new URL(s,origin);return u.origin===origin&&/\\.m?js(?:\\?|$)/i.test(u.pathname);}catch{return false;}});for(const src of scripts){try{const res=await tryUrl(src);if(res.status===200&&(res.chunked||res.source.length>1024))return res;}catch{}}return primary;})()`,
          awaitPromise: true, returnByValue: true
        });
        const meta = fetched?.result?.value;
        if (fetched.exceptionDetails || !meta) throw new Error('页面上下文读取原生界面组件失败');
        if (!meta.chunked) return meta;
        const total = Number(meta.length) || 0;
        if (total <= 0 || total > MAX_CHARS) throw new Error('原生界面组件大小异常');
        const parts = [];
        for (let offset = 0; offset < total; offset += CHUNK_CHARS) {
          const piece = await client.send('Runtime.evaluate', {
            expression: `typeof globalThis[${JSON.stringify(slotKey)}]==='string'?globalThis[${JSON.stringify(slotKey)}].slice(${offset},${offset + CHUNK_CHARS}):null`,
            returnByValue: true
          });
          if (piece.exceptionDetails || typeof piece?.result?.value !== 'string') {
            throw new Error('页面上下文分段读取原生界面组件失败');
          }
          parts.push(piece.result.value);
        }
        return { status: meta.status, source: parts.join(''), headers: meta.headers || {} };
      } finally {
        await client.send('Runtime.evaluate', {
          expression: `try{delete globalThis[${JSON.stringify(slotKey)}];}catch{}`,
          silent: true
        }).catch(() => {});
      }
    };
    const isRemoteTarget = Boolean(client.sshHost || client.sshKind === 'ssh');
    try {
      client.declaredNames = await discover(origin, {
        version,
        fallbackFetch,
        ...(isRemoteTarget ? { cacheScope: 'ssh', preferFallback: true } : usingWslBridge ? { preferFallback: true } : {})
      });
    } catch {
      // Never block Powertools startup if Antigravity changes bundle layout;
      // globalThis descriptors + React Fiber + self-contained fallbacks keep all core features alive.
      client.declaredNames = [];
    }
    const source = nativeSource(origin, client.declaredNames);
    client.origin = origin;
    client.endpoint = target.webSocketDebuggerUrl;
    await client.send('Page.enable');
    const installed = await client.send('Page.addScriptToEvaluateOnNewDocument', { source });
    client.scriptId = installed.identifier;
    const result = await client.send('Runtime.evaluate', { expression: source });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    status('已接入原生输入框');
  };

  const hasEnvProxy = () => Boolean(
    process.env.HTTP_PROXY || process.env.http_proxy || process.env.ALL_PROXY || process.env.all_proxy
  );
  const fetchLoopbackJsonDirect = (url, timeoutMs) => new Promise((resolve, reject) => {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' || !isLoopbackHubUrl(parsed)) {
      reject(new Error('只支持本机调试接口'));
      return;
    }
    const req = httpGet(parsed, { agent: false, signal: AbortSignal.timeout(timeoutMs) }, res => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        reject(new Error(`调试接口返回异常 (${res.statusCode})`));
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        body += chunk;
        if (body.length > 8 * 1024 * 1024) req.destroy(new Error('调试接口返回过大'));
      });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
      res.on('error', reject);
    });
    req.on('error', reject);
  });
  const fetchJsonList = async (url, timeoutMs) => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok === false) throw new Error(`调试接口返回异常 (${res.status})`);
      return await res.json();
    } catch (fetchErr) {
      if (!hasEnvProxy()) throw fetchErr;
      try {
        return await fetchLoopbackJsonDirect(url, timeoutMs);
      } catch {
        throw fetchErr;
      }
    }
  };

  const skipRemoteCdpPoll = !portFile && !process.env.ANTIGRAVITY_CDP_PORT_FILE && isRemoteSshEnvironment({ wsl });
  const poll = async () => {
    if (stopped || polling) return;
    if (skipRemoteCdpPoll) {
      status('SSH 远端模式已就绪');
      return;
    }
    polling = true;
    try {
      const port = Number(readFileSync(activePortFile, 'utf8').split('\n')[0]);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('调试端口不可用');
      let targets;
      let directErr = null;
      if (!usingWslBridge) {
        try {
          targets = await fetchJsonList(`http://127.0.0.1:${port}/json/list`, wsl ? 1500 : 5000);
        } catch (err) {
          directErr = err;
          if (!wsl) throw err;
        }
      }
      if (!targets && wsl) {
        try {
          if (!wslBridge) wslBridge = createCdpBridge();
          const ep = await wslBridge.endpointFor(port);
          const rawTargets = await fetchJsonList(`http://${ep.host}:${ep.port}/json/list`, 5000);
          if (!Array.isArray(rawTargets)) throw new Error('调试接口返回格式异常');
          targets = wslBridge.rewriteTargets(rawTargets, port);
          usingWslBridge = true;
        } catch (bridgeErr) {
          usingWslBridge = false;
          throw directErr || bridgeErr;
        }
      }
      if (!Array.isArray(targets)) throw new Error('调试接口返回格式异常');
      debugPortReached = true;
      try { onDebugPortReady?.(); } catch {}
      const hubs = [];
      lastPageTargets = [];
      for (const target of targets) {
        const url = loopbackPageUrl(target);
        if (!url) continue;
        const matched = matchesHub(target, url) || clients.get(target.id)?.origin === url.origin;
        if (matched) hubs.push(target);
        lastPageTargets.push({ title: String(target.title || ''), matched });
      }
      for (const target of hubs) {
        let client = clients.get(target.id);
        try {
          if (client && (client.origin !== new URL(target.url).origin || client.endpoint !== target.webSocketDebuggerUrl)) {
            client.socket.close(); clients.delete(target.id); client = null;
          }
          if (!client) await attach(target);
          else {
            const result = await client.send('Runtime.evaluate', {
              expression: `location.origin===${JSON.stringify(client.origin)} && (!globalThis.__agyPowertools||globalThis.__agyPowertools.status?.healthy===false) && !globalThis.__agyCompatibilityError && !globalThis.__agyNativeBootPending && !globalThis.__agyPowertoolsPending && document.readyState!=='loading'`,
              returnByValue: true
            });
            if (result.result?.value === true) {
              const restored = await client.send('Runtime.evaluate', { expression: nativeSource(client.origin, client.declaredNames) });
              if (restored.exceptionDetails) throw new Error(restored.exceptionDetails.text);
              status('已恢复原生输入框控件');
            }
          }
        } catch (error) { clients.get(target.id)?.socket.close(); clients.delete(target.id); status(error.message); }
      }
      const ids = new Set(hubs.map(t => t.id));
      for (const [id, client] of clients) if (!ids.has(id)) { client.socket.close(); clients.delete(id); }
      if (!hubs.length) status('等待 Antigravity 窗口');
    } catch (error) {
      status('等待 Antigravity 本地调试接口');
      if (!debugPortReached && !clients.size && !isTransientTimeoutError(error)) {
        try { onMissingDebugPort?.(); } catch {}
      }
    }
    finally { polling = false; }
  };
  const timer = setInterval(poll, 4000);
  const initialPoll = poll();
  const stop = async ({ purge = false } = {}) => {
    stopped = true; clearInterval(timer);
    for (const client of clients.values()) {
      try {
        await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: client.scriptId });
        if (purge) await client.send('Runtime.evaluate', { expression: `(async()=>{if(location.pathname==='/powertools')await globalThis.__agyNativeAdapter?.router()?.navigate({to:'/customizations'});})()`, awaitPromise: true });
        await client.send('Runtime.evaluate', { expression: 'globalThis.__agyPowertools?.dispose()' });
      } catch {}
      client.socket.close();
    }
    clients.clear();
    await wslBridge?.close?.();
    wslBridge = null;
    await remote?.close?.();
  };
  stop.fork = async (conversationId, stepIndex = -1) => {
    for (const client of clients.values()) {
      const result = await client.send('Runtime.evaluate', {
        expression: `globalThis.__agyNativeAdapter.fork(${JSON.stringify(conversationId)},${JSON.stringify(stepIndex)})`,
        awaitPromise: true, returnByValue: true
      });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    }
    throw new Error('请先打开 Antigravity 会话窗口');
  };
  stop.ready = initialPoll;
  stop.check = poll;
  stop.syncSettings = () => broadcastSettings(null);
  stop.health = async () => {
    await initialPoll;
    let compatibilityError = '', clientVersion = '', anyHealthy = false;
    const windows = [];
    for (const client of clients.values()) {
      try {
        const result = await client.send('Runtime.evaluate', {
          expression: `({version:globalThis.__agyPowertools?.version,healthy:globalThis.__agyPowertools?.status?.healthy,mounted:globalThis.__agyPowertools?.status?.mounted,conversationId:globalThis.__agyPowertools?.status?.conversationId||'',compatibilityError:globalThis.__agyCompatibilityError||'',clientVersion:navigator.userAgent.match(/Antigravity\\/([0-9.]+)/)?.[1]||''})`,
          returnByValue: true
        });
        const v = result.result?.value;
        if (v?.clientVersion && !clientVersion) clientVersion = String(v.clientVersion);
        const winHealthy = Boolean(v?.version === pluginVersion && v?.healthy);
        if (winHealthy) anyHealthy = true;
        else if (v?.compatibilityError && !compatibilityError) compatibilityError = String(v.compatibilityError);
        windows.push({
          sshHost: client.sshHost || null,
          healthy: winHealthy,
          mounted: Number(v?.mounted) || 0,
          conversationId: String(v?.conversationId || '')
        });
      } catch {}
    }
    return { healthy: anyHealthy, compatibilityError: anyHealthy ? '' : compatibilityError, clientVersion, connected: clients.size > 0, debugPortReached, windows, pageTargets: lastPageTargets };
  };
  return stop;
}
