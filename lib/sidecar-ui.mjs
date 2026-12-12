import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function findPreloadJs(env) {
  const candidates = [
    env.ANTIGRAVITY_APP_DATA_DIR && join(env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js')
  ].filter(Boolean);
  for (const path of candidates) {
    if (existsSync(path)) {
      try { return readFileSync(path, 'utf8'); } catch {}
    }
  }
  return '';
}

function readJsonBody(req, maxBytes = 4096) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > maxBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); }
      catch { reject(new Error('请求格式无效')); }
    });
    req.on('error', reject);
  });
}

export function renderAuxPaneHtml({ version = '' } = {}) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Powertools</title>
  <script src="/preload.js"></script>
  <style>
    :root {
      color-scheme: light dark;
    }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    body {
      margin: 0;
      padding: 16px;
      background: var(--background, #fafafa);
      color: var(--foreground, #1f2328);
      font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .card {
      border: 1px solid var(--border, rgba(127, 127, 127, 0.22));
      background: var(--card, rgba(127, 127, 127, 0.05));
      border-radius: 12px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 500;
      color: var(--muted-foreground, #667085);
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #f59e0b;
      flex-shrink: 0;
    }
    .dot[data-healthy="true"] {
      background: #16a34a;
    }
    .dot[data-state="incompatible"] {
      background: #dc2626;
    }
    h1 {
      margin: 0;
      font-size: 14px;
      font-weight: 600;
      line-height: 1.45;
    }
    p {
      margin: 0;
      font-size: 12px;
      color: var(--muted-foreground, #667085);
      line-height: 1.55;
    }
    button, a.btn {
      appearance: none;
      border: 0;
      border-radius: 8px;
      padding: 8px 14px;
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      background: var(--primary, #2563eb);
      color: var(--primary-foreground, #ffffff);
      transition: opacity 120ms ease;
      align-self: flex-start;
    }
    button:hover:not(:disabled), a.btn:hover { opacity: 0.9; }
    button:disabled { opacity: 0.6; cursor: default; }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    button.secondary, a.btn.secondary {
      background: var(--secondary, rgba(127, 127, 127, 0.14));
      color: var(--foreground, #1f2328);
    }
    .cmd-box {
      font: 11px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--secondary, rgba(127, 127, 127, 0.1));
      color: var(--foreground, #1f2328);
      word-break: break-all;
      user-select: all;
    }
    .meta {
      font-size: 11px;
      color: var(--muted-foreground, #667085);
      font-variant-numeric: tabular-nums;
      line-height: 1.5;
    }
    .toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 10px;
      background: var(--secondary, rgba(127, 127, 127, 0.08));
      border: 1px solid var(--border, rgba(127, 127, 127, 0.16));
      cursor: pointer;
    }
    .toggle-row-text { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    .toggle-row-title { font-size: 12px; font-weight: 600; color: var(--foreground, #1f2328); }
    .toggle-row-desc { font-size: 11px; line-height: 1.45; color: var(--muted-foreground, #667085); }
    .toggle-row input[type=checkbox] {
      appearance: none;
      -webkit-appearance: none;
      position: relative;
      width: 36px;
      height: 20px;
      margin: 0;
      border-radius: 999px;
      border: 1px solid rgba(127, 127, 127, 0.28);
      background: rgba(127, 127, 127, 0.28);
      flex: none;
      cursor: pointer;
      transition: background 140ms ease, border-color 140ms ease, opacity 120ms ease;
    }
    .toggle-row input[type=checkbox]::after {
      content: "";
      position: absolute;
      top: 2px;
      left: 2px;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.24);
      transition: transform 140ms cubic-bezier(.22, 1, .36, 1);
    }
    .toggle-row input[type=checkbox]:checked {
      background: var(--primary, #2563eb);
      border-color: var(--primary, #2563eb);
    }
    .toggle-row input[type=checkbox]:checked::after {
      transform: translateX(16px);
    }
    .toggle-row input[type=checkbox]:disabled {
      opacity: 0.55;
      cursor: default;
    }
    .update-box {
      border-top: 1px solid var(--border, rgba(127, 127, 127, 0.18));
      padding-top: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .update-notes {
      margin: 0;
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--secondary, rgba(127, 127, 127, 0.08));
      color: var(--muted-foreground, #667085);
      font: 11px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      max-height: 140px;
      overflow: auto;
    }
  </style>
</head>
<body>
  <section class="card" id="root">
    <div class="badge"><span class="dot" id="dot"></span><span id="state-text">Agy Powertools ${version}</span></div>
    <h1 id="title"></h1>
    <p id="desc"></p>
    <label class="toggle-row" id="powertools-enabled-row" hidden>
      <span class="toggle-row-text">
        <span class="toggle-row-title" id="powertools-enabled-title"></span>
        <span class="toggle-row-desc" id="powertools-enabled-desc"></span>
      </span>
      <input type="checkbox" id="powertools-enabled-toggle" />
    </label>
    <label class="toggle-row" id="mac-auto-relaunch-row" hidden>
      <span class="toggle-row-text">
        <span class="toggle-row-title" id="mac-auto-relaunch-title"></span>
        <span class="toggle-row-desc" id="mac-auto-relaunch-desc"></span>
      </span>
      <input type="checkbox" id="mac-auto-relaunch-toggle" />
    </label>
    <div class="cmd-box" id="compat-box" hidden></div>
    <div class="actions" id="primary-actions" hidden>
      <button type="button" id="relaunch-btn" hidden></button>
      <button type="button" id="copy-cmd-btn" class="secondary" hidden></button>
      <button type="button" id="copy-diag-btn" class="secondary" hidden></button>
    </div>
    <div class="cmd-box" id="cmd-box" hidden></div>
    <div class="meta" id="feedback" hidden></div>
    <div class="update-box" id="update-box">
      <div class="actions">
        <button type="button" id="check-update-btn" class="secondary"></button>
        <button type="button" id="install-update-btn" hidden></button>
        <a id="download-link" class="btn secondary" target="_blank" rel="noopener noreferrer" hidden></a>
      </div>
      <div class="meta" id="update-feedback" hidden></div>
      <pre class="update-notes" id="update-notes" hidden></pre>
    </div>
  </section>
  <script>
    (() => {
      const params = new URLSearchParams(location.search);
      const token = params.get('token') || '';
      const dot = document.getElementById('dot');
      const title = document.getElementById('title');
      const desc = document.getElementById('desc');
      const enabledRow = document.getElementById('powertools-enabled-row');
      const enabledTitle = document.getElementById('powertools-enabled-title');
      const enabledDesc = document.getElementById('powertools-enabled-desc');
      const enabledToggle = document.getElementById('powertools-enabled-toggle');
      const macAutoRow = document.getElementById('mac-auto-relaunch-row');
      const macAutoTitle = document.getElementById('mac-auto-relaunch-title');
      const macAutoDesc = document.getElementById('mac-auto-relaunch-desc');
      const macAutoToggle = document.getElementById('mac-auto-relaunch-toggle');
      const compatBox = document.getElementById('compat-box');
      const primaryActions = document.getElementById('primary-actions');
      const btn = document.getElementById('relaunch-btn');
      const copyBtn = document.getElementById('copy-cmd-btn');
      const copyDiagBtn = document.getElementById('copy-diag-btn');
      const cmdBox = document.getElementById('cmd-box');
      const feedback = document.getElementById('feedback');
      const updateBox = document.getElementById('update-box');
      const checkBtn = document.getElementById('check-update-btn');
      const installBtn = document.getElementById('install-update-btn');
      const downloadLink = document.getElementById('download-link');
      const updateFeedback = document.getElementById('update-feedback');
      const updateNotes = document.getElementById('update-notes');

      let manualCommand = '';
      let lastCompatError = '';
      let lastClientVersion = '';
      let autoCheckedCompat = false;
      let busy = false;
      let checkingUpdate = false;
      let installingUpdate = false;
      let availableUpdate = null;
      let lastManualCheckAt = 0;
      let relaunchTimer = null;
      let updatePollTimer = null;

      const t = {
        upgradeTitle: '需要重启 Antigravity 以启用 Powertools 插件',
        upgradeDesc: '当前客户端未开启本地调试端口（首次安装、客户端升级或从无参数快捷方式启动时会出现）。后台已尝试自动修复常用快捷方式，点击下方按钮可带参数重启；若无法自动重启，请完全退出客户端后从快捷方式或终端手动启动。',
        waitingTitle: '调试端口已开启，正在等待 Antigravity 主窗口接入',
        waitingDesc: '本地调试接口已就绪，正在扫描并挂载 Antigravity 主界面（通常只需 1-3 秒）。若长时间未就绪，请确认已打开主会话窗口，或点击下方按钮重新启动客户端。',
        compatTitle: ver => ver ? ('检测到 Antigravity ' + ver + ' 与当前插件暂不兼容') : '检测到 Antigravity 升级导致当前插件暂不兼容',
        compatDesc: '客户端升级后部分原生界面组件发生变化，左侧栏 Powertools 入口暂时无法挂载。无需手动重装，可直接在此处检查并一键更新到适配版本。',
        activeTitle: 'Powertools 运行正常',
        activeDesc: '原生输入框圆环、紧凑排版、原位消息编辑与左侧栏 Powertools 面板均已启用。更多细项可在左侧栏 Powertools -> 设置中调整。',
        disabledTitle: 'Powertools 当前已暂停',
        disabledDesc: '所有界面增强已暂停，直接打开下方「启用 Powertools」总开关即可立即恢复运行。',
        sshTitle: '当前处于 SSH 远端模式',
        sshDesc: '远端主机上没有本地 Antigravity 桌面调试接口，远端服务无法直接接管本地客户端界面。请在本地桌面端安装 Powertools，开启本地客户端后即可自动增强远程 SSH 窗口并实时同步远端会话统计。',
        enabledTitle: '启用 Powertools',
        enabledDesc: '插件总开关；关闭后暂停所有界面增强并保留已存设置，重新开启后立即恢复。',
        relaunch: '立即重启启用',
        relaunching: '正在重启 Antigravity…',
        relaunchSent: '已触发后台重启，正在关闭并重新打开 Antigravity，请稍候…',
        relaunchTimeout: '等待重启超时，请完全退出 Antigravity（含系统托盘）后从桌面/开始菜单快捷方式重新打开，或在终端运行下方命令。',
        relaunchFailed: '自动重启失败，请完全退出 Antigravity 后手动重新打开，或在终端运行下方命令。',
        macAutoRelaunchTitle: '冷启动自动带参重启',
        macAutoRelaunchDesc: '打开未携带调试端口的 Antigravity 时（如客户端升级后首次启动），自动修复快捷方式并带参重启一次启用插件（内置防死循环保护）；关闭后可点击上方按钮手动重启。',
        copyCmd: '复制启动命令',
        copiedCmd: '已复制命令',
        copyDiag: '复制诊断信息',
        copiedDiag: '已复制诊断信息',
        checkUpdate: '检查插件更新',
        checkingUpdate: '正在检查更新…',
        installUpdate: ver => ver ? ('立即更新到 v' + ver) : '立即更新',
        updating: '正在更新…',
        openDownload: '打开下载页',
        upToDate: '已是最新版本',
        upToDateCompat: '已是当前最新版本（如刚升级 Antigravity，请稍候适配版发布后再次检查）',
        available: ver => '发现新版 v' + ver + '，点击下方按钮即可一键校验更新。',
        checkFailed: '检查更新失败，请检查网络连接或稍后重试。',
        rateLimited: '检查次数过多，请稍后重试。',
        noRelease: '暂未检测到可用正式版本。',
        progress: {
          preparing: '正在准备更新…',
          downloading: '正在下载安装包…',
          verifying: '正在校验 SHA-256…',
          installing: '正在安装并启动新版本…',
          completed: '更新完成，插件正在重新接入窗口…',
          'rolled-back': '更新启动失败，已自动回滚至旧版本。',
          failed: '更新失败，请稍后重试。'
        }
      };

      function authUrl(path) {
        return path + (token ? '?token=' + encodeURIComponent(token) : '');
      }
      function authHeaders(json) {
        const headers = {};
        if (json) headers['Content-Type'] = 'application/json';
        if (token) headers['x-sidecar-token'] = token;
        return headers;
      }
      function isSafeHttps(url) {
        return typeof url === 'string' && /^https:\\/\\//i.test(url);
      }

      function syncPrimaryActions() {
        primaryActions.hidden = btn.hidden && copyBtn.hidden && copyDiagBtn.hidden;
      }

      function showManualCommand() {
        if (!manualCommand) return;
        cmdBox.hidden = false;
        cmdBox.textContent = manualCommand;
        copyBtn.hidden = false;
        copyBtn.textContent = t.copyCmd;
        syncPrimaryActions();
      }

      function renderUpdateControls() {
        checkBtn.disabled = checkingUpdate || installingUpdate;
        checkBtn.textContent = checkingUpdate ? t.checkingUpdate : t.checkUpdate;
        if (availableUpdate && availableUpdate.status === 'available' && availableUpdate.canInstall) {
          installBtn.hidden = false;
          installBtn.disabled = installingUpdate || checkingUpdate;
          installBtn.textContent = installingUpdate ? t.updating : t.installUpdate(availableUpdate.version);
        } else {
          installBtn.hidden = true;
        }
        if (availableUpdate && availableUpdate.status === 'available' && isSafeHttps(availableUpdate.releaseUrl)) {
          downloadLink.hidden = false;
          downloadLink.href = availableUpdate.releaseUrl;
          downloadLink.textContent = t.openDownload;
        } else {
          downloadLink.hidden = true;
        }
        if (availableUpdate && availableUpdate.status === 'available' && availableUpdate.notes) {
          updateNotes.hidden = false;
          updateNotes.textContent = availableUpdate.notes;
        } else {
          updateNotes.hidden = true;
        }
      }

      function applyUpdateProgress(st, fromPoll = false) {
        if (!st || !st.status || st.status === 'idle') return;
        const active = ['preparing', 'downloading', 'verifying', 'installing'].includes(st.status);
        if (fromPoll && !active && lastManualCheckAt && (!st.at || st.at < lastManualCheckAt)) return;
        const baseMsg = t.progress[st.status];
        if (baseMsg) {
          updateFeedback.hidden = false;
          updateFeedback.textContent = (st.error && (st.status === 'failed' || st.status === 'rolled-back'))
            ? (baseMsg + ' (' + st.error + ')')
            : baseMsg;
        }
        installingUpdate = active;
        if (!active && updatePollTimer) {
          clearInterval(updatePollTimer);
          updatePollTimer = null;
        }
        renderUpdateControls();
      }

      async function checkUpdates() {
        if (checkingUpdate || installingUpdate) return;
        checkingUpdate = true;
        lastManualCheckAt = Date.now();
        renderUpdateControls();
        try {
          const res = await fetch(authUrl('/api/update/check'), { method: 'POST', headers: authHeaders(true), body: '{}' });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'failed');
          availableUpdate = data;
          updateFeedback.hidden = false;
          if (data.status === 'available') updateFeedback.textContent = t.available(data.version || '');
          else if (data.status === 'current') updateFeedback.textContent = lastCompatError ? t.upToDateCompat : t.upToDate;
          else if (data.status === 'rate-limited') updateFeedback.textContent = t.rateLimited;
          else if (data.status === 'no-release') updateFeedback.textContent = t.noRelease;
          else updateFeedback.textContent = t.checkFailed;
        } catch {
          availableUpdate = null;
          updateFeedback.hidden = false;
          updateFeedback.textContent = t.checkFailed;
        } finally {
          checkingUpdate = false;
          renderUpdateControls();
        }
      }

      async function installUpdate() {
        if (installingUpdate || checkingUpdate || !availableUpdate?.canInstall) return;
        installingUpdate = true;
        updateFeedback.hidden = false;
        updateFeedback.textContent = t.progress.preparing;
        renderUpdateControls();
        try {
          const res = await fetch(authUrl('/api/update/install'), {
            method: 'POST',
            headers: authHeaders(true),
            body: JSON.stringify({ version: availableUpdate.version })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'failed');
          applyUpdateProgress(data);
          clearInterval(updatePollTimer);
          updatePollTimer = setInterval(async () => {
            try {
              const sr = await fetch(authUrl('/api/update/status'), { headers: authHeaders(false) });
              if (sr.ok) applyUpdateProgress(await sr.json());
            } catch {}
          }, 900);
        } catch (err) {
          installingUpdate = false;
          updateFeedback.hidden = false;
          updateFeedback.textContent = err && err.message && err.message !== 'failed' ? err.message : t.progress.failed;
          renderUpdateControls();
        }
      }

      function applyStatus(data) {
        if (typeof data.manualCommand === 'string') manualCommand = data.manualCommand;
        lastCompatError = typeof data.compatibilityError === 'string' ? data.compatibilityError : '';
        lastClientVersion = typeof data.clientVersion === 'string' ? data.clientVersion : '';
        const healthy = Boolean(data.healthy);
        const enabled = data.enabled !== false;
        const isCompatFail = enabled && !healthy && Boolean(lastCompatError);
        dot.dataset.healthy = String(enabled && healthy);
        dot.dataset.state = isCompatFail ? 'incompatible' : ((enabled && healthy) ? 'healthy' : 'warning');

        const isLocalMode = data.mode !== 'ssh-remote';
        enabledRow.hidden = !isLocalMode;
        if (isLocalMode) {
          enabledTitle.textContent = t.enabledTitle;
          enabledDesc.textContent = t.enabledDesc;
          if (!enabledToggle.disabled) enabledToggle.checked = enabled;
        }

        const showAuto = enabled && isLocalMode;
        macAutoRow.hidden = !showAuto;
        if (showAuto) {
          macAutoTitle.textContent = t.macAutoRelaunchTitle;
          macAutoDesc.textContent = t.macAutoRelaunchDesc;
          if (!macAutoToggle.disabled) {
            macAutoToggle.checked = (typeof data.autoRelaunch === 'boolean' ? data.autoRelaunch : data.macAutoRelaunch) !== false;
          }
        }

        if (!enabled) {
          title.textContent = t.disabledTitle;
          desc.textContent = t.disabledDesc;
          compatBox.hidden = true;
          copyDiagBtn.hidden = true;
          btn.hidden = true;
          copyBtn.hidden = true;
          cmdBox.hidden = true;
          feedback.hidden = true;
          updateBox.hidden = false;
        } else if (data.mode === 'ssh-remote') {
          title.textContent = t.sshTitle;
          desc.textContent = t.sshDesc;
          compatBox.hidden = true;
          copyDiagBtn.hidden = true;
          btn.hidden = true;
          copyBtn.hidden = true;
          cmdBox.hidden = true;
          feedback.hidden = true;
          updateBox.hidden = true;
        } else if (healthy) {
          title.textContent = t.activeTitle;
          desc.textContent = t.activeDesc;
          compatBox.hidden = true;
          copyDiagBtn.hidden = true;
          btn.hidden = true;
          copyBtn.hidden = true;
          cmdBox.hidden = true;
          feedback.hidden = true;
          updateBox.hidden = false;
        } else if (isCompatFail) {
          title.textContent = t.compatTitle(lastClientVersion);
          desc.textContent = t.compatDesc;
          compatBox.hidden = false;
          compatBox.textContent = lastCompatError;
          copyDiagBtn.hidden = false;
          copyDiagBtn.textContent = t.copyDiag;
          btn.hidden = true;
          copyBtn.hidden = true;
          cmdBox.hidden = true;
          feedback.hidden = true;
          updateBox.hidden = false;
          if (!autoCheckedCompat) {
            autoCheckedCompat = true;
            void checkUpdates();
          }
        } else {
          const portReady = Boolean(data.debugPortReached);
          title.textContent = portReady ? t.waitingTitle : t.upgradeTitle;
          desc.textContent = portReady ? t.waitingDesc : t.upgradeDesc;
          compatBox.hidden = true;
          copyDiagBtn.hidden = true;
          btn.hidden = false;
          if (!busy) btn.textContent = t.relaunch;
          if (manualCommand && !copyBtn.hidden) copyBtn.textContent = t.copyCmd;
          updateBox.hidden = false;
        }
        if (data.update && data.update.status && data.update.status !== 'idle') applyUpdateProgress(data.update, true);
        syncPrimaryActions();
        renderUpdateControls();
      }

      async function poll() {
        try {
          const res = await fetch(authUrl('/api/status'), { headers: authHeaders(false) });
          if (res.ok) applyStatus(await res.json());
        } catch {}
      }

      copyBtn.addEventListener('click', async () => {
        if (!manualCommand) return;
        try {
          await navigator.clipboard.writeText(manualCommand);
          copyBtn.textContent = t.copiedCmd;
          setTimeout(() => { copyBtn.textContent = t.copyCmd; }, 1600);
        } catch {}
      });

      copyDiagBtn.addEventListener('click', async () => {
        if (!lastCompatError) return;
        const text = 'Agy Powertools ' + ${JSON.stringify(version)} + (lastClientVersion ? ' | Antigravity ' + lastClientVersion : '') + '\\n' + lastCompatError;
        try {
          await navigator.clipboard.writeText(text);
          copyDiagBtn.textContent = t.copiedDiag;
          setTimeout(() => { copyDiagBtn.textContent = t.copyDiag; }, 1600);
        } catch {}
      });

      checkBtn.addEventListener('click', () => { void checkUpdates(); });
      installBtn.addEventListener('click', () => { void installUpdate(); });
      enabledToggle.addEventListener('change', async () => {
        const next = Boolean(enabledToggle.checked);
        enabledToggle.disabled = true;
        try {
          const res = await fetch(authUrl('/api/settings'), { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ enabled: next }) });
          if (!res.ok) {
            enabledToggle.checked = !next;
          } else {
            await poll();
          }
        } catch {
          enabledToggle.checked = !next;
        } finally {
          enabledToggle.disabled = false;
        }
      });
      macAutoToggle.addEventListener('change', async () => {
        const next = Boolean(macAutoToggle.checked);
        macAutoToggle.disabled = true;
        try {
          const res = await fetch(authUrl('/api/settings'), { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ autoRelaunch: next, macAutoRelaunch: next }) });
          if (!res.ok) macAutoToggle.checked = !next;
        } catch {
          macAutoToggle.checked = !next;
        } finally {
          macAutoToggle.disabled = false;
        }
      });

      btn.addEventListener('click', async () => {
        if (busy) return;
        busy = true;
        btn.disabled = true;
        btn.textContent = t.relaunching;
        feedback.hidden = false;
        feedback.textContent = t.relaunchSent;
        clearTimeout(relaunchTimer);
        relaunchTimer = setTimeout(() => {
          busy = false;
          btn.disabled = false;
          btn.textContent = t.relaunch;
          feedback.textContent = t.relaunchTimeout;
          showManualCommand();
        }, 15000);
        try {
          const res = await fetch(authUrl('/api/relaunch'), { method: 'POST', headers: authHeaders(true), body: '{}' });
          const payload = await res.json().catch(() => ({}));
          if (!res.ok || payload.scheduled === false) throw new Error(payload.error || 'failed');
        } catch (err) {
          clearTimeout(relaunchTimer);
          busy = false;
          btn.disabled = false;
          btn.textContent = t.relaunch;
          feedback.textContent = err && err.message && err.message !== 'failed' ? t.relaunchFailed + ' (' + err.message + ')' : t.relaunchFailed;
          showManualCommand();
        }
      });

      applyStatus({ healthy: false, enabled: true });
      void poll();
      setInterval(poll, 3000);
    })();
  </script>
</body>
</html>`;
}

export function startSidecarWebUi({
  port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || 0),
  token = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '',
  version = '',
  getStatus,
  onRelaunch,
  onSetSettings,
  onCheckUpdate,
  onInstallUpdate,
  onUpdateStatus,
  env = process.env
} = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.resolve(async () => {});
  }
  const preloadJs = findPreloadJs(env);
  const authorized = (req, url) => {
    if (url.pathname === '/preload.js') return true;
    if (!token) return true;
    return (req.headers['x-sidecar-token'] || url.searchParams.get('token')) === token;
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    if (req.method !== 'GET' && !authorized(req, url)) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/preload.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(preloadJs);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderAuxPaneHtml({ version }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/status') {
      if (!authorized(req, url)) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      const current = (await getStatus?.()) || { healthy: false, enabled: true };
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ version, ...current }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/update/status') {
      if (!authorized(req, url)) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      try {
        const status = (await onUpdateStatus?.()) || { status: 'idle' };
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(status));
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/update/check') {
      try {
        const result = (await onCheckUpdate?.()) || { status: 'error' };
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/update/install') {
      try {
        const body = await readJsonBody(req);
        const result = await onInstallUpdate?.({ version: body?.version });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result || { status: 'preparing' }));
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/settings') {
      try {
        const body = await readJsonBody(req);
        const hasEnabled = typeof body?.enabled === 'boolean';
        const nextAuto = typeof body?.autoRelaunch === 'boolean' ? body.autoRelaunch : body?.macAutoRelaunch;
        const hasAuto = typeof nextAuto === 'boolean';
        if (!hasEnabled && !hasAuto) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'invalid settings patch' }));
          return;
        }
        const patch = {
          ...(hasEnabled ? { enabled: body.enabled } : {}),
          ...(hasAuto ? { autoRelaunch: nextAuto, macAutoRelaunch: nextAuto } : {})
        };
        const saved = await onSetSettings?.(patch);
        const resolvedAuto = saved?.autoRelaunch ?? saved?.macAutoRelaunch ?? nextAuto;
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          ok: true,
          ...(hasEnabled || typeof saved?.enabled === 'boolean' ? { enabled: saved?.enabled ?? body.enabled } : {}),
          ...(hasAuto || typeof resolvedAuto === 'boolean' ? { autoRelaunch: resolvedAuto, macAutoRelaunch: resolvedAuto } : {})
        }));
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/relaunch') {
      try {
        const result = await onRelaunch?.();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, ...result }));
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolve(() => new Promise(done => server.close(() => done())));
    });
  });
}
