import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, utimesSync, symlinkSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { EventEmitter } from 'node:events';
import { pathToFileURL } from 'node:url';
import {
  injectDebugArg,
  removeDebugArg,
  patchDesktopEntry,
  unpatchDesktopEntry,
  configureLaunchers,
  restoreLaunchers,
  resolveAntigravityExecutable,
  manualLaunchCommand,
  shouldPromptPostUpdate,
  shouldAutoRelaunchMac,
  maybeAutoRelaunchMac,
  recordDebugPortReady,
  scheduleRelaunchWithDebugPort,
  hasMacDesktopAncestor,
  isRemoteSshEnvironment,
  resolveLocalFilePath,
  resolveVerifiedLocalFilePath,
  isWindowsRunnableFile,
  openLocalFile,
  copyLocalFile,
  readLocalFileForAttach,
  parseFileUriAnchor,
  discoverOpenWithApps,
  openFileWithApp
} from '../lib/launcher.mjs';
import { startSidecarWebUi, renderAuxPaneHtml } from '../lib/sidecar-ui.mjs';

test('injectDebugArg and removeDebugArg preserve user arguments and avoid duplicates', () => {
  assert.equal(injectDebugArg(''), '--remote-debugging-port=0');
  assert.equal(injectDebugArg('--wsl-distro=Ubuntu'), '--wsl-distro=Ubuntu --remote-debugging-port=0');
  assert.equal(injectDebugArg('--remote-debugging-port=9222'), '--remote-debugging-port=9222');
  assert.equal(removeDebugArg('--remote-debugging-port=0'), '');
  assert.equal(removeDebugArg('--wsl-distro=Ubuntu --remote-debugging-port=0 --flag'), '--wsl-distro=Ubuntu --flag');
  assert.equal(removeDebugArg('--remote-debugging-port=9222'), '--remote-debugging-port=9222');
});

test('Linux desktop launcher override patches and restores cleanly in sandbox', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-launcher-linux-'));
  try {
    const home = join(root, 'home'), dataDir = join(root, 'data'), sysApps = join(root, 'sys-apps');
    mkdirSync(sysApps, { recursive: true });
    writeFileSync(join(sysApps, 'antigravity.desktop'), '[Desktop Entry]\nName=Antigravity\nExec=/opt/Antigravity/antigravity %U\nType=Application\n');
    const created = configureLaunchers({ home, dataDir, platform: 'linux', sandbox: true, systemApplicationsDir: sysApps });
    const userFile = join(home, '.local', 'share', 'applications', 'antigravity.desktop');
    assert.equal(created.updated.length, 1);
    assert.equal(created.macApp, undefined);
    assert.equal(created.iconConfigured, undefined);
    assert.equal(existsSync(join(home, 'Applications', 'Antigravity (Powertools).app')), false);
    assert.match(readFileSync(userFile, 'utf8'), /Exec=\/opt\/Antigravity\/antigravity --remote-debugging-port=0 %U/);

    const restored = restoreLaunchers({ home, dataDir, platform: 'linux', sandbox: true });
    assert.equal(restored.restored.length, 1);
    assert.equal(existsSync(userFile), false);

    mkdirSync(join(home, '.local', 'share', 'applications'), { recursive: true });
    writeFileSync(userFile, '[Desktop Entry]\nExec="/opt/Antigravity App/antigravity" --ozone-platform=wayland %U\n');
    configureLaunchers({ home, dataDir, platform: 'linux', sandbox: true });
    assert.match(readFileSync(userFile, 'utf8'), /Exec="\/opt\/Antigravity App\/antigravity" --remote-debugging-port=0 --ozone-platform=wayland %U/);
    restoreLaunchers({ home, dataDir, platform: 'linux', sandbox: true });
    assert.equal(readFileSync(userFile, 'utf8'), '[Desktop Entry]\nExec="/opt/Antigravity App/antigravity" --ozone-platform=wayland %U\n');
    assert.equal(patchDesktopEntry('[Desktop Entry]\nExec=/usr/bin/firefox %u\n').changed, false);
    assert.equal(unpatchDesktopEntry('[Desktop Entry]\nExec=/usr/bin/firefox %u\n').changed, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('macOS removes legacy duplicate launcher app, auto-relaunches with circuit breaker, and respects opt-out', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-launcher-mac-'));
  try {
    const home = join(root, 'home'), dataDir = join(root, 'data');
    const legacyApp = join(home, 'Applications', 'Antigravity (Powertools).app');
    mkdirSync(join(legacyApp, 'Contents', 'MacOS'), { recursive: true });
    writeFileSync(join(legacyApp, 'Contents', 'MacOS', 'launcher'), '#!/bin/sh\n', 'utf8');

    // configureLaunchers on macOS no longer creates a duplicate .app and cleans up legacy ones
    const res = configureLaunchers({ home, dataDir, platform: 'darwin', sandbox: true });
    assert.deepEqual(res.updated, []);
    assert.deepEqual(res.removedLegacyMacApps, [legacyApp]);
    assert.equal(existsSync(legacyApp), false);

    // Second run stays clean without creating any wrapper app
    const res2 = configureLaunchers({ home, dataDir, platform: 'darwin', sandbox: true });
    assert.deepEqual(res2.removedLegacyMacApps, []);
    assert.equal(existsSync(legacyApp), false);

    // Auto-relaunch guards: disabled / non-interactive / same session / cooldown / 2x circuit breaker / reset
    const appBundle = join(root, 'Antigravity.app');
    const lsExe = join(appBundle, 'Contents', 'Resources', 'bin', 'language_server');
    mkdirSync(join(appBundle, 'Contents', 'Resources', 'bin'), { recursive: true });
    writeFileSync(lsExe, '');

    const now = 1_700_000_000_000;
    const baseEnv = { ANTIGRAVITY_AGENTAPI_EXE: lsExe, ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5001' };
    assert.equal(shouldAutoRelaunchMac({ dataDir, platform: 'darwin', env: baseEnv, enabled: true, macAutoRelaunch: false, now }).reason, 'disabled');
    assert.equal(shouldAutoRelaunchMac({ dataDir, platform: 'win32', env: baseEnv, enabled: true, macAutoRelaunch: true, now }).reason, 'not-darwin');
    assert.equal(shouldAutoRelaunchMac({ dataDir, platform: 'darwin', env: {}, enabled: true, macAutoRelaunch: true, now }).reason, 'non-interactive');

    let launches = 0;
    const fakeRelaunch = () => { launches++; return { scheduled: true }; };
    const first = maybeAutoRelaunchMac({ dataDir, home, platform: 'darwin', env: baseEnv, enabled: true, macAutoRelaunch: true, now, relaunch: fakeRelaunch });
    assert.equal(first.relaunched, true);
    assert.equal(launches, 1);

    // Same session blocked
    const sameSession = maybeAutoRelaunchMac({ dataDir, home, platform: 'darwin', env: baseEnv, enabled: true, macAutoRelaunch: true, now: now + 5000, relaunch: fakeRelaunch });
    assert.equal(sameSession.relaunched, false);
    assert.equal(sameSession.reason, 'already-attempted-session');

    // New session within 120s cooldown blocked
    const cool = maybeAutoRelaunchMac({ dataDir, home, platform: 'darwin', env: { ...baseEnv, ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5002' }, enabled: true, macAutoRelaunch: true, now: now + 30_000, relaunch: fakeRelaunch });
    assert.equal(cool.relaunched, false);
    assert.equal(cool.reason, 'cooldown');

    // Second consecutive attempt after cooldown succeeds, then 3rd trips circuit breaker
    const second = maybeAutoRelaunchMac({ dataDir, home, platform: 'darwin', env: { ...baseEnv, ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5002' }, enabled: true, macAutoRelaunch: true, now: now + 130_000, relaunch: fakeRelaunch });
    assert.equal(second.relaunched, true);
    assert.equal(launches, 2);

    const tripped = maybeAutoRelaunchMac({ dataDir, home, platform: 'darwin', env: { ...baseEnv, ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5003' }, enabled: true, macAutoRelaunch: true, now: now + 260_000, relaunch: fakeRelaunch });
    assert.equal(tripped.relaunched, false);
    assert.equal(tripped.reason, 'circuit-open');

    // Successful debug port connection resets circuit breaker
    recordDebugPortReady({ dataDir });
    const recovered = maybeAutoRelaunchMac({ dataDir, home, platform: 'darwin', env: { ...baseEnv, ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5004' }, enabled: true, macAutoRelaunch: true, now: now + 390_000, relaunch: fakeRelaunch });
    assert.equal(recovered.relaunched, true);
    assert.equal(launches, 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Windows .lnk shortcuts targeting Antigravity.exe are updated and restored without touching unrelated shortcuts', { skip: process.platform !== 'win32' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-launcher-win-'));
  try {
    const home = join(root, 'home'), dataDir = join(root, 'data');
    const desktop = join(home, 'Desktop');
    mkdirSync(desktop, { recursive: true });
    const fakeAgy = join(root, 'Antigravity.exe'), fakeOther = join(root, 'Other.exe');
    writeFileSync(fakeAgy, ''); writeFileSync(fakeOther, '');
    const agyLnk = join(desktop, 'Antigravity.lnk'), otherLnk = join(desktop, 'Other.lnk');
    spawnSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      `$ws = New-Object -ComObject WScript.Shell; $s1 = $ws.CreateShortcut($env:L1); $s1.TargetPath = $env:T1; $s1.Arguments = '--wsl-distro=Ubuntu'; $s1.Save(); $s2 = $ws.CreateShortcut($env:L2); $s2.TargetPath = $env:T2; $s2.Save()`
    ], { env: { ...process.env, L1: agyLnk, T1: fakeAgy, L2: otherLnk, T2: fakeOther }, windowsHide: true });

    const configured = configureLaunchers({ home, dataDir, platform: 'win32', sandbox: true });
    assert.deepEqual(configured.updated, [agyLnk]);
    const readArgs = lnk => spawnSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command', `(New-Object -ComObject WScript.Shell).CreateShortcut($env:L).Arguments`
    ], { env: { ...process.env, L: lnk }, encoding: 'utf8', windowsHide: true }).stdout.trim();
    assert.equal(readArgs(agyLnk), '--wsl-distro=Ubuntu --remote-debugging-port=0');
    assert.equal(readArgs(otherLnk), '');

    const second = configureLaunchers({ home, dataDir, platform: 'win32', sandbox: true });
    assert.deepEqual(second.updated, []);

    const restored = restoreLaunchers({ home, dataDir, platform: 'win32', sandbox: true });
    assert.deepEqual(restored.restored, [agyLnk]);
    assert.equal(readArgs(agyLnk), '--wsl-distro=Ubuntu');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('executable discovery, post-update prompt guards, and relaunch scheduling prevent loops', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-relaunch-'));
  try {
    const appRoot = join(root, 'Programs', 'antigravity');
    const binDir = join(appRoot, 'resources', 'bin');
    mkdirSync(binDir, { recursive: true });
    const exe = join(appRoot, 'Antigravity.exe'), lsExe = join(binDir, 'language_server.exe');
    writeFileSync(exe, ''); writeFileSync(lsExe, '');
    assert.equal(resolveAntigravityExecutable({ platform: 'win32', env: { ANTIGRAVITY_AGENTAPI_EXE: lsExe }, home: root, execPath: '' }), exe);
    assert.equal(resolveAntigravityExecutable({ platform: 'win32', env: {}, home: root, execPath: exe }), exe);
    assert.equal(manualLaunchCommand({ platform: 'win32', env: {}, home: root, execPath: exe }), `"${exe}" --remote-debugging-port=0`);

    const installDir = join(root, 'installed'), dataDir = join(root, 'data');
    mkdirSync(installDir, { recursive: true }); mkdirSync(dataDir, { recursive: true });
    const receipt = join(installDir, '.agy-install.json');
    writeFileSync(receipt, '{}');
    const now = Date.now();
    assert.equal(shouldPromptPostUpdate({ dataDir, installDir, env: {}, now }).reason, 'non-interactive');
    assert.equal(shouldPromptPostUpdate({ dataDir, installDir, env: { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5000', ELECTRON_OZONE_PLATFORM_HINT: 'headless' }, now }).reason, 'non-interactive');
    assert.equal(shouldPromptPostUpdate({ dataDir, installDir, env: { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5000' }, now }).reason, 'fresh-install');

    const oldDate = new Date(now - 5 * 60 * 1000);
    utimesSync(receipt, oldDate, oldDate);
    assert.equal(shouldPromptPostUpdate({ dataDir, installDir, env: { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5000' }, now }).prompt, true);

    const spawned = [];
    const res = scheduleRelaunchWithDebugPort({
      dataDir,
      home: root,
      platform: 'win32',
      env: { ANTIGRAVITY_AGENTAPI_EXE: lsExe, ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5000', ELECTRON_RUN_AS_NODE: '1' },
      spawnProcess(cmd, args, opts) { spawned.push({ cmd, args, opts }); return { unref() {} }; }
    });
    assert.equal(res.scheduled, true);
    assert.equal(spawned.length, 1);
    assert.equal(spawned[0].opts.env.ELECTRON_RUN_AS_NODE, undefined);
    assert.equal(spawned[0].opts.env.AGY_RELAUNCH_TARGET, exe);
    assert.ok(spawned[0].opts.env.AGY_RELAUNCH_SCRIPT.endsWith('relaunch-antigravity.ps1'));
    assert.ok(existsSync(spawned[0].opts.env.AGY_RELAUNCH_SCRIPT));
    assert.equal(spawned[0].args.includes('-EncodedCommand'), false);
    if (res.launchMethod === 'explorer-lnk') {
      assert.match(spawned[0].cmd, /explorer\.exe$/i);
      assert.ok(spawned[0].args[0].endsWith('relaunch-antigravity.lnk'));
    } else {
      assert.ok(spawned[0].args.includes('-File'));
    }
    const psBody = readFileSync(spawned[0].opts.env.AGY_RELAUNCH_SCRIPT, 'utf8');
    assert.equal(psBody.includes('FindWindowSW'), false);
    assert.equal(psBody.includes('CreateProcessW'), false);
    assert.ok(psBody.includes('Start-Sleep -Milliseconds 350'));
    assert.ok(psBody.includes('--remote-debugging-port=0'));
    assert.ok(psBody.includes('Remove-Item -LiteralPath $PSCommandPath'));
    assert.equal(shouldPromptPostUpdate({ dataDir, installDir, env: { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5000' }, now: now + 1000 }).prompt, false);
    assert.equal(shouldPromptPostUpdate({ dataDir, installDir, env: { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:6000' }, now: now + 1000 }).reason, 'cooldown');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('macOS relaunch script waits for ancestor Antigravity process without pgrep -f and passes debug port', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-relaunch-mac-'));
  try {
    const appBundle = join(root, 'Antigravity.app');
    const binDir = join(appBundle, 'Contents', 'Resources', 'bin');
    mkdirSync(binDir, { recursive: true });
    const lsExe = join(binDir, 'language_server');
    writeFileSync(lsExe, '');

    const spawned = [];
    const res = scheduleRelaunchWithDebugPort({
      dataDir: join(root, 'data'),
      home: root,
      platform: 'darwin',
      env: { ANTIGRAVITY_AGENTAPI_EXE: lsExe, ELECTRON_RUN_AS_NODE: '1' },
      spawnProcess(cmd, args, opts) { spawned.push({ cmd, args, opts }); return { unref() {} }; }
    });

    assert.equal(res.scheduled, true);
    assert.equal(res.target, appBundle);
    assert.equal(spawned.length, 1);
    assert.equal(spawned[0].cmd, 'sh');
    assert.equal(spawned[0].args[0], '-c');
    assert.equal(spawned[0].opts.detached, true);
    assert.equal(spawned[0].opts.env.ELECTRON_RUN_AS_NODE, undefined);
    assert.equal(spawned[0].opts.env.AGY_RELAUNCH_TARGET, appBundle);

    const script = spawned[0].args[1];
    assert.ok(script.includes("trap '' HUP TERM"));
    assert.ok(script.includes('/bin/ps -axo args='));
    assert.ok(!script.includes('pgrep -f'));
    assert.ok(!script.includes('osascript'));
    assert.ok(script.includes('/usr/bin/open -n -a "$target" --args --remote-debugging-port=0 >/dev/null 2>&1'));
    assert.ok(!script.includes('--remote-debugging-port=0 >/dev/null 2>&1 &'));

    if (process.platform !== 'win32') {
      const check = spawnSync('sh', ['-n', '-c', script], { encoding: 'utf8' });
      assert.equal(check.status, 0, check.stderr);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Linux relaunch script protects against HUP/TERM and matches executable via ps/awk without pgrep -f', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-relaunch-linux-'));
  try {
    const exe = join(root, 'antigravity');
    writeFileSync(exe, '');
    const spawned = [];
    const res = scheduleRelaunchWithDebugPort({
      dataDir: join(root, 'data'),
      home: root,
      platform: 'linux',
      env: { APPIMAGE: exe, ELECTRON_RUN_AS_NODE: '1' },
      spawnProcess(cmd, args, opts) { spawned.push({ cmd, args, opts }); return { unref() {} }; }
    });
    assert.equal(res.scheduled, true);
    assert.equal(res.target, exe);
    const script = spawned[0].args[1];
    assert.ok(script.includes("trap '' HUP TERM"));
    assert.ok(script.includes('ps -eo args='));
    assert.ok(!script.includes('pgrep -f'));
    assert.ok(script.includes('--remote-debugging-port=0'));
    if (process.platform !== 'win32') {
      const check = spawnSync('sh', ['-n', '-c', script], { encoding: 'utf8' });
      assert.equal(check.status, 0, check.stderr);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Sidecar Aux Pane Web UI serves post-update prompt copy, enforces token auth, and triggers relaunch', async () => {
  const freePort = await new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
  let relaunched = 0, checked = 0, installedVer = '', savedAutoRelaunch = true, savedEnabled = true;
  const close = await startSidecarWebUi({
    port: freePort,
    token: 'secret-token',
    version: '2.13.0',
    getStatus: async () => ({
      healthy: false,
      compatibilityError: 'Antigravity compatibility: um (missing)',
      clientVersion: '2.34.0',
      connected: true,
      enabled: savedEnabled,
      autoRelaunch: savedAutoRelaunch,
      macAutoRelaunch: savedAutoRelaunch
    }),
    onRelaunch: async () => { relaunched++; return { scheduled: true }; },
    onSetSettings: async patch => {
      if (typeof patch.enabled === 'boolean') savedEnabled = patch.enabled;
      if (typeof (patch.autoRelaunch ?? patch.macAutoRelaunch) === 'boolean') {
        savedAutoRelaunch = Boolean(patch.autoRelaunch ?? patch.macAutoRelaunch);
      }
      return { enabled: savedEnabled, autoRelaunch: savedAutoRelaunch, macAutoRelaunch: savedAutoRelaunch };
    },
    onCheckUpdate: async () => { checked++; return { status: 'available', version: '2.13.1', canInstall: true, releaseUrl: 'https://github.com/Mr47hsy/agy-powertools/releases/tag/v2.13.1' }; },
    onInstallUpdate: async ({ version }) => { installedVer = version; return { status: 'preparing', version }; },
    onUpdateStatus: async () => ({ status: installedVer ? 'installing' : 'idle', version: installedVer })
  });
  try {
    const html = renderAuxPaneHtml({ version: '2.13.0' });
    assert.ok(html.includes('需要重启 Antigravity 以启用 Powertools 插件'));
    assert.ok(html.includes('复制启动命令'));
    assert.ok(html.includes('检查插件更新'));
    assert.ok(html.includes('复制诊断信息'));
    assert.ok(html.includes('id="powertools-enabled-row"'));
    assert.ok(html.includes('id="powertools-enabled-toggle"'));
    assert.ok(html.includes('id="mac-auto-relaunch-row"'));
    assert.ok(html.includes('id="mac-auto-relaunch-toggle"'));
    assert.ok(html.includes("data.mode !== 'ssh-remote'"));
    assert.ok(!html.includes('Antigravity (Powertools).app'));
    assert.ok(html.includes('[hidden] { display: none !important; }'));
    assert.equal(html.includes('\u00b7'), false);
    const inlineScript = html.match(/<script>\s*([\s\S]*?)<\/script>/)?.[1];
    assert.ok(inlineScript);
    new Function(inlineScript);

    assert.equal((await fetch(`http://127.0.0.1:${freePort}/api/settings`, { method: 'POST', body: '{"autoRelaunch":false}' })).status, 401);
    const badSettings = await fetch(`http://127.0.0.1:${freePort}/api/settings`, {
      method: 'POST',
      headers: { 'x-sidecar-token': 'secret-token', 'Content-Type': 'application/json' },
      body: '{"other":1}'
    });
    assert.equal(badSettings.status, 400);
    const okSettings = await fetch(`http://127.0.0.1:${freePort}/api/settings`, {
      method: 'POST',
      headers: { 'x-sidecar-token': 'secret-token', 'Content-Type': 'application/json' },
      body: '{"autoRelaunch":false}'
    });
    assert.equal(okSettings.status, 200);
    assert.equal(savedAutoRelaunch, false);

    // Master enabled toggle works when paused and re-enables cleanly via Sidecar Web UI
    const pauseRes = await fetch(`http://127.0.0.1:${freePort}/api/settings`, {
      method: 'POST',
      headers: { 'x-sidecar-token': 'secret-token', 'Content-Type': 'application/json' },
      body: '{"enabled":false}'
    });
    assert.equal(pauseRes.status, 200);
    assert.equal(savedEnabled, false);
    assert.equal((await (await fetch(`http://127.0.0.1:${freePort}/api/status?token=secret-token`)).json()).enabled, false);
    const resumeRes = await fetch(`http://127.0.0.1:${freePort}/api/settings`, {
      method: 'POST',
      headers: { 'x-sidecar-token': 'secret-token', 'Content-Type': 'application/json' },
      body: '{"enabled":true}'
    });
    assert.equal(resumeRes.status, 200);
    assert.equal(savedEnabled, true);

    const unauth = await fetch(`http://127.0.0.1:${freePort}/api/status`);
    assert.equal(unauth.status, 401);

    const statusRes = await fetch(`http://127.0.0.1:${freePort}/api/status?token=secret-token`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.healthy, false);
    assert.equal(statusJson.version, '2.13.0');
    assert.equal(statusJson.compatibilityError, 'Antigravity compatibility: um (missing)');
    assert.equal(statusJson.clientVersion, '2.34.0');

    const badPost = await fetch(`http://127.0.0.1:${freePort}/api/relaunch`, { method: 'POST' });
    assert.equal(badPost.status, 401);
    assert.equal(relaunched, 0);

    const okPost = await fetch(`http://127.0.0.1:${freePort}/api/relaunch`, {
      method: 'POST',
      headers: { 'x-sidecar-token': 'secret-token' }
    });
    assert.equal(okPost.status, 200);
    assert.equal(relaunched, 1);

    assert.equal((await fetch(`http://127.0.0.1:${freePort}/api/update/check`, { method: 'POST' })).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${freePort}/api/update/install`, { method: 'POST' })).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${freePort}/api/update/status`)).status, 401);

    const checkRes = await fetch(`http://127.0.0.1:${freePort}/api/update/check`, {
      method: 'POST',
      headers: { 'x-sidecar-token': 'secret-token', 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(checkRes.status, 200);
    assert.equal((await checkRes.json()).version, '2.13.1');
    assert.equal(checked, 1);

    const installRes = await fetch(`http://127.0.0.1:${freePort}/api/update/install`, {
      method: 'POST',
      headers: { 'x-sidecar-token': 'secret-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: '2.13.1' })
    });
    assert.equal(installRes.status, 200);
    assert.equal(installedVer, '2.13.1');

    const updStatusRes = await fetch(`http://127.0.0.1:${freePort}/api/update/status?token=secret-token`);
    assert.equal(updStatusRes.status, 200);
    assert.equal((await updStatusRes.json()).status, 'installing');
  } finally {
    await close();
  }
});

test('resolveLocalFilePath and resolveVerifiedLocalFilePath verify non-global IPs via DNS without domain suffix hardcoding', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-file-uri-'));
  try {
    const file = join(dir, 'sample #1.md');
    writeFileSync(file, 'hello', 'utf8');
    const fileUri = `${pathToFileURL(file).href}#L10-L20`;
    assert.equal(resolveLocalFilePath(fileUri), file);
    // Unescaped '#' in directory/file names (e.g. project-C#/app.exe) must not be truncated as URL hash
    const hashDir = join(dir, 'project-C#');
    mkdirSync(hashDir);
    const hashFile = join(hashDir, 'app.exe');
    writeFileSync(hashFile, 'bin', 'utf8');
    const rawHashUri = pathToFileURL(hashFile).href.replaceAll('%23', '#');
    assert.equal(resolveLocalFilePath(rawHashUri), hashFile);
    assert.equal(resolveLocalFilePath(`${rawHashUri}#L10-L20`), hashFile);
    // Antigravity URI serializer encodes '/' and second '#' inside the fragment as %2F and %23
    const fragStart = rawHashUri.indexOf('#');
    const encodedFragUri = `${rawHashUri.slice(0, fragStart + 1)}${rawHashUri.slice(fragStart + 1).replaceAll('/', '%2F')}`;
    assert.equal(resolveLocalFilePath(encodedFragUri), hashFile);
    assert.equal(resolveLocalFilePath(`${encodedFragUri}%23L10-L20`), hashFile);
    const readmeInHashDir = join(hashDir, 'README.md');
    writeFileSync(readmeInHashDir, '# hi', 'utf8');
    const rawReadmeUri = pathToFileURL(readmeInHashDir).href.replaceAll('%23', '#');
    assert.equal(resolveLocalFilePath(`${rawReadmeUri}#installation`), readmeInHashDir);
    const readmeFragStart = rawReadmeUri.indexOf('#');
    const encodedReadmeUri = `${rawReadmeUri.slice(0, readmeFragStart + 1)}${rawReadmeUri.slice(readmeFragStart + 1).replaceAll('/', '%2F')}%23installation`;
    assert.equal(resolveLocalFilePath(encodedReadmeUri), readmeInHashDir);
    assert.throws(() => resolveLocalFilePath('https://example.com/a.md'), /仅支持本地文件链接/);
    assert.throws(() => resolveLocalFilePath('file://evil.example/share/a.md'), /仅支持本机或局域网文件路径/);
    assert.throws(() => resolveLocalFilePath('file://8.8.8.8/share/a.md', { platform: 'win32' }), /仅支持本机或局域网文件路径/);
    assert.throws(() => resolveLocalFilePath('file://192.168.1.10/share/a.md', { platform: 'darwin' }), /仅支持本机或局域网文件路径/);
    assert.equal(resolveLocalFilePath('file://192.168.1.10/share/%E4%BA%AE%E5%BA%A6%20%E5%AF%B9%E6%AF%94%E5%BA%A6.png', { platform: 'win32' }), '\\\\192.168.1.10\\share\\亮度 对比度.png');
    assert.equal(resolveLocalFilePath('file:////192.168.1.10/share/shot.png', { platform: 'win32' }), '\\\\192.168.1.10\\share\\shot.png');
    assert.equal(resolveLocalFilePath('file://100.64.1.2/media/clip.mp4', { platform: 'win32' }), '\\\\100.64.1.2\\media\\clip.mp4');
    assert.equal(resolveLocalFilePath('file://wsl.localhost/Ubuntu-24.04/home/dev/a.txt', { platform: 'win32' }), '\\\\wsl.localhost\\Ubuntu-24.04\\home\\dev\\a.txt');
    assert.equal(resolveLocalFilePath('file://wsl$/Ubuntu-24.04/home/dev/a.txt', { platform: 'win32' }), '\\\\wsl$\\Ubuntu-24.04\\home\\dev\\a.txt');
    assert.throws(() => resolveLocalFilePath(''), /文件路径无效/);

    // Async DNS-before-SMB verification allows any hostname resolving strictly to non-global IPs (custom split-DNS, Tailscale MagicDNS, NetBIOS)
    const dnsCalls = [];
    const fakeLookup = async host => {
      dnsCalls.push(host);
      if (host === 'nas') return [{ address: '192.168.1.20', family: 4 }];
      if (host === 'nas.mycompany.com') return [{ address: '10.20.30.40', family: 4 }];
      if (host === 'synology.tail1a2b.ts.net') return [{ address: '100.64.2.9', family: 4 }, { address: 'fd7a:115c:a1e0::1', family: 6 }];
      if (host === 'evil.example') return [{ address: '93.184.216.34', family: 4 }];
      if (host === 'dual.example') return [{ address: '192.168.1.10', family: 4 }, { address: '8.8.8.8', family: 4 }];
      throw new Error('ENOTFOUND');
    };
    assert.equal(await resolveVerifiedLocalFilePath('file://192.168.1.10/share/a.png', { platform: 'win32', lookup: fakeLookup }), '\\\\192.168.1.10\\share\\a.png');
    assert.equal(dnsCalls.length, 0); // Literal IPs skip DNS completely
    assert.equal(await resolveVerifiedLocalFilePath('file://nas/photos/test.png', { platform: 'win32', lookup: fakeLookup }), '\\\\nas\\photos\\test.png');
    assert.equal(await resolveVerifiedLocalFilePath('file://nas.mycompany.com/share/doc.pdf', { platform: 'win32', lookup: fakeLookup }), '\\\\nas.mycompany.com\\share\\doc.pdf');
    assert.equal(await resolveVerifiedLocalFilePath('file://synology.tail1a2b.ts.net/media/a.png', { platform: 'win32', lookup: fakeLookup }), '\\\\synology.tail1a2b.ts.net\\media\\a.png');
    await assert.rejects(() => resolveVerifiedLocalFilePath('file://evil.example/share/a.md', { platform: 'win32', lookup: fakeLookup }), /仅支持本机或局域网文件路径/);
    await assert.rejects(() => resolveVerifiedLocalFilePath('file://dual.example/share/a.md', { platform: 'win32', lookup: fakeLookup }), /仅支持本机或局域网文件路径/);
    await assert.rejects(() => resolveVerifiedLocalFilePath('file://unknown-host/share/a.md', { platform: 'win32', lookup: fakeLookup }), /无法解析局域网主机路径/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('openLocalFile dispatches platform commands and blocks runnable Windows files on open', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-open-file-'));
  try {
    const doc = join(dir, 'notes.md');
    const commaFile = join(dir, 'a,b.txt');
    const script = join(dir, 'run.js');
    writeFileSync(doc, '# hi', 'utf8');
    writeFileSync(commaFile, 'x', 'utf8');
    writeFileSync(script, 'console.log(1)', 'utf8');
    const calls = [];
    const fakeSpawn = (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      return { unref() {} };
    };

    await openLocalFile(pathToFileURL(doc).href, { action: 'open', platform: 'win32', spawnProcess: fakeSpawn });
    await openLocalFile(pathToFileURL(doc).href, { action: 'reveal', platform: 'win32', spawnProcess: fakeSpawn });
    await openLocalFile(pathToFileURL(commaFile).href, { action: 'reveal', platform: 'win32', spawnProcess: fakeSpawn });
    await openLocalFile(pathToFileURL(doc).href, { action: 'reveal', platform: 'darwin', spawnProcess: fakeSpawn });
    await openLocalFile(pathToFileURL(doc).href, { action: 'reveal', platform: 'linux', spawnProcess: fakeSpawn });
    await openLocalFile(pathToFileURL(script).href, { action: 'reveal', platform: 'win32', spawnProcess: fakeSpawn });

    assert.deepEqual(calls[0], { cmd: 'explorer.exe', args: [doc], opts: { detached: true, stdio: 'ignore' } });
    assert.deepEqual(calls[1], { cmd: 'explorer.exe', args: [`/select,"${doc}"`], opts: { detached: true, stdio: 'ignore', windowsVerbatimArguments: true } });
    assert.deepEqual(calls[2], { cmd: 'explorer.exe', args: [`/select,"${commaFile}"`], opts: { detached: true, stdio: 'ignore', windowsVerbatimArguments: true } });
    assert.deepEqual(calls[3], { cmd: 'open', args: ['-R', doc], opts: { detached: true, stdio: 'ignore' } });
    assert.deepEqual(calls[4], { cmd: 'xdg-open', args: [dir], opts: { detached: true, stdio: 'ignore' } });
    assert.deepEqual(calls[5], { cmd: 'explorer.exe', args: [`/select,"${script}"`], opts: { detached: true, stdio: 'ignore', windowsVerbatimArguments: true } });

    // Windows local drive paths with spaces and Unicode quote only the path after /select,
    await openLocalFile('file:///D:/work/2026%20%E9%A1%B9%E7%9B%AE%E5%BD%92%E6%A1%A3/demo-%E5%8E%9F%E5%9B%BE.gif', {
      action: 'reveal',
      platform: 'win32',
      spawnProcess: fakeSpawn,
      exists: () => true,
      stat: () => ({ isDirectory: () => false })
    });
    assert.deepEqual(calls[6], {
      cmd: 'explorer.exe',
      args: ['/select,"D:\\work\\2026 项目归档\\demo-原图.gif"'],
      opts: { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }
    });

    // Windows LAN UNC paths with spaces quote cleanly for explorer /select
    await openLocalFile('file://192.168.1.10/share/a%20b.png', {
      action: 'reveal',
      platform: 'win32',
      spawnProcess: fakeSpawn,
      exists: () => true,
      stat: () => ({ isDirectory: () => false })
    });
    assert.deepEqual(calls[7], {
      cmd: 'explorer.exe',
      args: ['/select,"\\\\192.168.1.10\\share\\a b.png"'],
      opts: { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }
    });

    // Drive roots open directly without /select
    await openLocalFile('file:///D:/', {
      action: 'reveal',
      platform: 'win32',
      spawnProcess: fakeSpawn,
      exists: () => true,
      stat: () => ({ isDirectory: () => true })
    });
    assert.deepEqual(calls[8], {
      cmd: 'explorer.exe',
      args: ['D:\\'],
      opts: { detached: true, stdio: 'ignore' }
    });

    assert.equal(isWindowsRunnableFile(script), true);
    assert.equal(isWindowsRunnableFile(doc), false);
    await assert.rejects(() => openLocalFile(pathToFileURL(script).href, { action: 'open', platform: 'win32', spawnProcess: fakeSpawn }), /可能直接执行/);
    await assert.rejects(() => openLocalFile(pathToFileURL(doc).href, { action: 'delete', spawnProcess: fakeSpawn }), /不支持的文件操作/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('copyLocalFile runs asynchronously across platforms with safe URI encoding', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-copy-file-'));
  try {
    const file = join(dir, 'shot #1.png');
    writeFileSync(file, 'png', 'utf8');
    const fileUri = pathToFileURL(file).href;
    const calls = [];
    const fakeSpawn = (cmd, args, opts) => {
      const child = new EventEmitter();
      child.stderr = new EventEmitter();
      let written = '';
      child.stdin = { on() {}, end(chunk) { written += String(chunk || ''); } };
      child.kill = () => {};
      const entry = { cmd, args, opts, get stdin() { return written; } };
      calls.push(entry);
      queueMicrotask(() => {
        if (cmd === 'wl-copy') child.emit('error', new Error('ENOENT'));
        else child.emit('close', 0);
      });
      return child;
    };

    await copyLocalFile(fileUri, { platform: 'win32', spawnProcess: fakeSpawn, env: {} });
    await copyLocalFile(fileUri, { platform: 'darwin', spawnProcess: fakeSpawn, env: {} });
    await copyLocalFile(fileUri, { platform: 'linux', spawnProcess: fakeSpawn, env: {} });

    assert.equal(calls[0].cmd, 'powershell.exe');
    assert.equal(calls[0].opts.env.AGY_CLIPBOARD_PATH, file);
    assert.equal(calls[1].cmd, 'osascript');
    assert.equal(calls[1].opts.env.AGY_CLIPBOARD_PATH, file);
    assert.equal(calls[2].cmd, 'wl-copy');
    assert.equal(calls[3].cmd, 'xclip');
    assert.equal(calls[3].stdin, `${pathToFileURL(file).href}\n`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('isRemoteSshEnvironment detects headless SSH remote hosts without false positives on local desktop (including macOS inherited SSH_* env)', () => {
  assert.equal(isRemoteSshEnvironment({ platform: 'linux', env: { SSH_CONNECTION: '1.2.3.4 22', ANTIGRAVITY_VSCODE_HOST: '1' } }), true);
  assert.equal(isRemoteSshEnvironment({ platform: 'linux', env: { ANTIGRAVITY_VSCODE_HOST: '1' } }), true);
  assert.equal(isRemoteSshEnvironment({ platform: 'linux', env: { SSH_CONNECTION: '1.2.3.4 22', DISPLAY: ':0' } }), false);
  assert.equal(isRemoteSshEnvironment({ platform: 'linux', env: { WAYLAND_DISPLAY: 'wayland-0' } }), false);
  assert.equal(isRemoteSshEnvironment({ platform: 'win32', env: { SSH_CONNECTION: '1.2.3.4 22' } }), false);
  assert.equal(isRemoteSshEnvironment({ platform: 'darwin', env: {} }), false);
  assert.equal(isRemoteSshEnvironment({ platform: 'darwin', env: { SSH_CONNECTION: '1.2.3.4 22' }, macDesktopAncestor: true }), false);
  assert.equal(isRemoteSshEnvironment({ platform: 'darwin', env: { SSH_CONNECTION: '1.2.3.4 22' }, macDesktopAncestor: false }), true);

  const procTable = new Map([
    [500, { status: 0, stdout: '400 /Applications/Antigravity.app/Contents/Resources/bin/language_server_macos_arm\n' }],
    [400, { status: 0, stdout: '1 /Applications/Antigravity.app/Contents/MacOS/Antigravity --remote-debugging-port=0\n' }]
  ]);
  assert.equal(hasMacDesktopAncestor({ pid: 500, readProcess: p => procTable.get(p) }), true);
  const headlessProcTable = new Map([
    [600, { status: 0, stdout: '550 /Users/dev/.antigravity-server/bin/language_server_macos_arm\n' }],
    [550, { status: 0, stdout: '1 /usr/sbin/sshd -i\n' }]
  ]);
  assert.equal(hasMacDesktopAncestor({ pid: 600, readProcess: p => headlessProcTable.get(p) }), false);

  const html = renderAuxPaneHtml({ version: '2.16.13' });
  assert.ok(html.includes('当前处于 SSH 远端模式'));
});

test('scheduleRelaunchWithDebugPort launches Antigravity with --remote-debugging-port=0 across Windows, macOS, and Linux without mutating shortcuts', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-relaunch-cross-'));
  try {
    const dataDir = join(root, 'data');
    mkdirSync(dataDir, { recursive: true });

    const winExe = join(root, 'AppData', 'Local', 'Programs', 'antigravity', 'Antigravity.exe');
    mkdirSync(join(root, 'AppData', 'Local', 'Programs', 'antigravity'), { recursive: true });
    writeFileSync(winExe, '');
    const winSpawned = [];
    const winRes = scheduleRelaunchWithDebugPort({
      dataDir,
      home: root,
      platform: 'win32',
      env: { LOCALAPPDATA: join(root, 'AppData', 'Local') },
      spawnProcess(cmd, args, opts) { winSpawned.push({ cmd, args, opts }); return { unref() {} }; }
    });
    assert.equal(winRes.scheduled, true);
    const psBody = readFileSync(winSpawned[0].opts.env.AGY_RELAUNCH_SCRIPT, 'utf8');
    assert.ok(psBody.includes('--remote-debugging-port=0'));
    assert.equal(psBody.includes('--proxy-server='), false);

    const macApp = join(root, 'Antigravity.app');
    mkdirSync(join(macApp, 'Contents', 'Resources', 'bin'), { recursive: true });
    const macLs = join(macApp, 'Contents', 'Resources', 'bin', 'language_server');
    writeFileSync(macLs, '');
    const macSpawned = [];
    const macRes = scheduleRelaunchWithDebugPort({
      dataDir,
      home: root,
      platform: 'darwin',
      env: { ANTIGRAVITY_AGENTAPI_EXE: macLs },
      spawnProcess(cmd, args, opts) { macSpawned.push({ cmd, args, opts }); return { unref() {} }; }
    });
    assert.equal(macRes.scheduled, true);
    assert.ok(macSpawned[0].args[1].includes('if bundle_alive; then exit 1; fi'));
    assert.ok(macSpawned[0].args[1].includes('/usr/bin/open -n -a "$target" --args --remote-debugging-port=0'));

    const linExe = join(root, 'antigravity');
    writeFileSync(linExe, '');
    const linSpawned = [];
    const linRes = scheduleRelaunchWithDebugPort({
      dataDir,
      home: root,
      platform: 'linux',
      env: { APPIMAGE: linExe },
      spawnProcess(cmd, args, opts) { linSpawned.push({ cmd, args, opts }); return { unref() {} }; }
    });
    assert.equal(linRes.scheduled, true);
    assert.ok(linSpawned[0].args[1].includes('--remote-debugging-port=0'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readLocalFileForAttach returns base64 media for images/PDFs, mentions for code/folders/oversized, and rejects missing or remote URIs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-attach-'));
  try {
    const imgPath = join(dir, 'sample.png');
    const imgBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    writeFileSync(imgPath, imgBytes);
    const pdfPath = join(dir, 'spec.pdf');
    writeFileSync(pdfPath, Buffer.from('%PDF-1.7\n'));
    const codePath = join(dir, 'index.mjs');
    writeFileSync(codePath, 'export const ok = true;\n');
    const subDir = join(dir, 'folder');
    mkdirSync(subDir);

    const imgRes = await readLocalFileForAttach(pathToFileURL(imgPath).href);
    assert.equal(imgRes.mode, 'media');
    assert.equal(imgRes.mimeType, 'image/png');
    assert.equal(imgRes.name, 'sample.png');
    assert.equal(imgRes.base64, imgBytes.toString('base64'));

    const pdfRes = await readLocalFileForAttach(pathToFileURL(pdfPath).href);
    assert.equal(pdfRes.mode, 'media');
    assert.equal(pdfRes.mimeType, 'application/pdf');

    const oversizedRes = await readLocalFileForAttach(pathToFileURL(imgPath).href, { maxMediaBytes: 4 });
    assert.equal(oversizedRes.mode, 'mention');
    assert.equal(oversizedRes.oversized, true);
    assert.equal(oversizedRes.base64, undefined);

    const codeRes = await readLocalFileForAttach(pathToFileURL(codePath).href);
    assert.equal(codeRes.mode, 'mention');
    assert.equal(codeRes.kind, 'file');
    assert.equal(codeRes.isDirectory, false);

    const dirRes = await readLocalFileForAttach(pathToFileURL(subDir).href);
    assert.equal(dirRes.mode, 'mention');
    assert.equal(dirRes.kind, 'directory');
    assert.equal(dirRes.isDirectory, true);

    await assert.rejects(() => readLocalFileForAttach(pathToFileURL(join(dir, 'missing.png')).href), /不存在/);
    await assert.rejects(() => readLocalFileForAttach('https://example.com/a.png'), /仅支持本地文件/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('parseFileUriAnchor, discoverOpenWithApps, and openFileWithApp detect installed local apps, jump to exact lines, open terminals in parent dir, and guard Windows .cmd', async () => {
  assert.deepEqual(parseFileUriAnchor('file:///repo/a.js#L42'), { line: 42, column: null });
  assert.deepEqual(parseFileUriAnchor('file:///repo/a.js#L18C7-L25'), { line: 18, column: 7 });
  assert.deepEqual(parseFileUriAnchor('file:///repo/a.js#L9:3'), { line: 9, column: 3 });
  assert.deepEqual(parseFileUriAnchor('file:///repo/README.md#overview'), { line: null, column: null });

  const wslResolved = resolveLocalFilePath('file://wsl.localhost/Ubuntu/home/dev/app.ts#L12', { platform: 'linux' });
  assert.equal(wslResolved, '/home/dev/app.ts');
  const encodedWinDrive = resolveLocalFilePath('file:///d%3A/repo/lib/launcher.mjs', { platform: 'win32' });
  assert.equal(encodedWinDrive, 'd:\\repo\\lib\\launcher.mjs');

  const dir = mkdtempSync(join(tmpdir(), 'agy-editor-'));
  try {
    const posixBin = '/mock/bin';
    const cursorBin = join(posixBin, 'cursor');
    const zedBin = join(posixBin, 'zed');
    const kittyBin = join(posixBin, 'kitty');
    const posixFile = '/workspace/main.mjs';
    const linuxExists = p => p === posixFile || p === cursorBin || p === zedBin || p === kittyBin;

    const linuxApps = discoverOpenWithApps({ platform: 'linux', env: { PATH: posixBin }, home: '/mock/home', exists: linuxExists, readdir: () => [] });
    assert.deepEqual(linuxApps.map(a => a.id), ['cursor', 'zed', 'default', 'explorer', 'kitty']);

    const calls = [];
    const fakeSpawn = (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      return { on() {}, unref() {} };
    };

    const uriWithLine = 'file:///workspace/main.mjs#L27C4';
    const resCursor = await openFileWithApp(uriWithLine, 'cursor', {
      platform: 'linux',
      env: { PATH: posixBin },
      home: '/mock/home',
      exists: linuxExists,
      readdir: () => [],
      stat: () => ({ isDirectory: () => false }),
      spawnProcess: fakeSpawn
    });
    assert.equal(resCursor.appId, 'cursor');
    assert.equal(resCursor.line, 27);
    assert.equal(resCursor.column, 4);
    assert.deepEqual(calls[0].args, ['-g', `${posixFile}:27:4`]);

    const resZed = await openFileWithApp(uriWithLine, 'zed', {
      platform: 'linux',
      env: { PATH: posixBin },
      home: '/mock/home',
      exists: linuxExists,
      readdir: () => [],
      stat: () => ({ isDirectory: () => false }),
      spawnProcess: fakeSpawn
    });
    assert.equal(resZed.appId, 'zed');
    assert.deepEqual(calls[1].args, [`${posixFile}:27:4`]);

    await openFileWithApp(uriWithLine, 'kitty', {
      platform: 'linux',
      env: { PATH: posixBin },
      home: '/mock/home',
      exists: linuxExists,
      readdir: () => [],
      stat: () => ({ isDirectory: () => false }),
      spawnProcess: fakeSpawn
    });
    assert.equal(calls[2].opts.cwd, '/workspace');

    await assert.rejects(
      () => openFileWithApp(uriWithLine, 'windsurf', {
        platform: 'linux',
        env: { PATH: posixBin },
        home: '/mock/home',
        exists: linuxExists,
        readdir: () => [],
        stat: () => ({ isDirectory: () => false }),
        spawnProcess: fakeSpawn
      }),
      /未在本机检测到/
    );

    // Windows .cmd fallback blocks shell metacharacters (&, |, %, etc.) to prevent cmd.exe injection
    const binDir = join(dir, 'bin');
    mkdirSync(binDir);
    const winCmd = join(binDir, 'code.cmd');
    writeFileSync(winCmd, '@echo off\r\n');
    const unsafeFile = join(dir, 'a&calc.js');
    writeFileSync(unsafeFile, '');
    await assert.rejects(
      () => openFileWithApp(pathToFileURL(unsafeFile).href, 'vscode', {
        platform: 'win32',
        env: { PATH: binDir },
        home: dir,
        exists: p => p === winCmd || p === unsafeFile,
        readdir: () => [],
        stat: () => ({ isDirectory: () => false }),
        spawnProcess: fakeSpawn
      }),
      /敏感字符/
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});


test('maybeAutoRelaunchColdStart auto-recovers missing --remote-debugging-port=0 across Windows, Linux, WSL2, and macOS with fresh-install grace and loop guards', async () => {
  const { maybeAutoRelaunchColdStart, shouldAutoRelaunchColdStart, recordDebugPortReady } = await import('../lib/launcher.mjs');
  const root = mkdtempSync(join(tmpdir(), 'agy-cold-auto-'));
  try {
    const dataDir = join(root, 'data');
    const installDir = join(root, 'ext');
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(installDir, { recursive: true });
    writeFileSync(join(installDir, '.agy-install.json'), '{}');
    let relaunchedCount = 0;
    const fakeRelaunch = () => { relaunchedCount++; return { scheduled: true }; };

    const winExe = join(root, 'Programs', 'antigravity', 'Antigravity.exe');
    mkdirSync(join(root, 'Programs', 'antigravity'), { recursive: true });
    writeFileSync(winExe, '');
    const env = { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:41001', LOCALAPPDATA: root };

    // 1. Fresh extension install within 90s grace period -> skips surprise relaunch
    const freshCheck = shouldAutoRelaunchColdStart({
      dataDir, installDir, home: root, platform: 'win32', env,
      enabled: true, autoRelaunch: true, now: Date.now() + 5_000
    });
    assert.equal(freshCheck.relaunch, false);
    assert.equal(freshCheck.reason, 'fresh-install');

    const settledNow = Date.now() + 600_000;

    // 2. Windows cold start without debug port -> relaunches once
    const rWin = maybeAutoRelaunchColdStart({
      dataDir, installDir, home: root, platform: 'win32', env,
      enabled: true, autoRelaunch: true, now: settledNow, relaunch: fakeRelaunch
    });
    assert.equal(rWin.relaunched, true);
    assert.equal(relaunchedCount, 1);

    // 3. Same LS session -> blocked by already-attempted-session
    const rSame = maybeAutoRelaunchColdStart({
      dataDir, installDir, home: root, platform: 'win32', env,
      enabled: true, autoRelaunch: true, now: settledNow + 500_000, relaunch: fakeRelaunch
    });
    assert.equal(rSame.relaunched, false);
    assert.equal(rSame.reason, 'already-attempted-session');

    // 4. New session within 120s cooldown -> blocked by cooldown
    const rCool = maybeAutoRelaunchColdStart({
      dataDir, installDir, home: root, platform: 'win32',
      env: { ...env, ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:41002' },
      enabled: true, autoRelaunch: true, now: settledNow + 30_000, relaunch: fakeRelaunch
    });
    assert.equal(rCool.relaunched, false);
    assert.equal(rCool.reason, 'cooldown');

    // 5. Second consecutive failure opens circuit breaker on 3rd attempt; recordDebugPortReady resets it
    maybeAutoRelaunchColdStart({
      dataDir, installDir, home: root, platform: 'win32',
      env: { ...env, ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:41003' },
      enabled: true, autoRelaunch: true, now: settledNow + 300_000, relaunch: fakeRelaunch
    });
    assert.equal(relaunchedCount, 2);
    const rCircuit = maybeAutoRelaunchColdStart({
      dataDir, installDir, home: root, platform: 'win32',
      env: { ...env, ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:41004' },
      enabled: true, autoRelaunch: true, now: settledNow + 600_000, relaunch: fakeRelaunch
    });
    assert.equal(rCircuit.relaunched, false);
    assert.equal(rCircuit.reason, 'circuit-open');

    recordDebugPortReady({ dataDir });

    // 6. Linux desktop cold start also auto-relaunches after reset, while headless SSH Linux never relaunches
    const linExe = join(root, 'antigravity-bin');
    writeFileSync(linExe, '');
    const rSsh = maybeAutoRelaunchColdStart({
      dataDir, installDir, home: root, platform: 'linux',
      env: { SSH_CONNECTION: '10.0.0.1 55111 10.0.0.2 22', APPIMAGE: linExe, ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:41005' },
      enabled: true, autoRelaunch: true, now: settledNow + 700_000, relaunch: fakeRelaunch
    });
    assert.equal(rSsh.relaunched, false);
    assert.equal(rSsh.reason, 'ssh-remote');

    const rLin = maybeAutoRelaunchColdStart({
      dataDir, installDir, home: root, platform: 'linux',
      env: { DISPLAY: ':0', APPIMAGE: linExe, ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:41006' },
      enabled: true, autoRelaunch: true, now: settledNow + 700_000, relaunch: fakeRelaunch
    });
    assert.equal(rLin.relaunched, true);
    assert.equal(relaunchedCount, 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('relaunch scripts escalate lingering POSIX processes to SIGKILL and resolve Linux symlinks cleanly', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-relaunch-harden-'));
  try {
    const dataDir = join(root, 'data');
    mkdirSync(dataDir, { recursive: true });

    const realExe = join(root, 'opt-antigravity');
    const symExe = join(root, 'bin-antigravity');
    writeFileSync(realExe, '');
    if (process.platform !== 'win32') symlinkSync(realExe, symExe);
    const linSpawned = [];
    const linRes = scheduleRelaunchWithDebugPort({
      dataDir,
      home: root,
      platform: 'linux',
      env: { APPIMAGE: process.platform !== 'win32' ? symExe : realExe },
      spawnProcess(cmd, args, opts) { linSpawned.push({ cmd, args, opts }); return { unref() {} }; }
    });
    assert.equal(linRes.scheduled, true);
    assert.equal(linSpawned[0].opts.env.AGY_RELAUNCH_REAL, realpathSync(realExe));
    const linScript = linSpawned[0].args[1];
    assert.ok(linScript.includes('index($0, " --type=") == 0 && index($0, " --import=") == 0'));
    assert.ok(linScript.includes('kill -KILL $rem_pids'));
    assert.ok(linScript.includes('unset AGY_RELAUNCH_TARGET AGY_RELAUNCH_REAL'));
    if (process.platform !== 'win32') {
      assert.equal(spawnSync('sh', ['-n', '-c', linScript], { encoding: 'utf8' }).status, 0);
    }

    const macApp = join(root, 'Antigravity.app');
    mkdirSync(join(macApp, 'Contents', 'Resources', 'bin'), { recursive: true });
    const macLs = join(macApp, 'Contents', 'Resources', 'bin', 'language_server');
    writeFileSync(macLs, '');
    const macSpawned = [];
    scheduleRelaunchWithDebugPort({
      dataDir,
      home: root,
      platform: 'darwin',
      env: { ANTIGRAVITY_AGENTAPI_EXE: macLs },
      spawnProcess(cmd, args, opts) { macSpawned.push({ cmd, args, opts }); return { unref() {} }; }
    });
    const macScript = macSpawned[0].args[1];
    assert.ok(macScript.includes('kill -KILL $pids'));
    if (process.platform !== 'win32') {
      assert.equal(spawnSync('sh', ['-n', '-c', macScript], { encoding: 'utf8' }).status, 0);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Windows relaunch uses zero-AMSI Explorer .lnk (no -EncodedCommand/DCOM/VBS), syncs onboarding app_storage.json post-exit, and parses cleanly in PowerShell 5.1 (Issues #53 & #59)', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-win-relaunch-53-'));
  try {
    const dataDir = join(root, 'data');
    mkdirSync(dataDir, { recursive: true });
    const winExe = join(root, 'AppData', 'Local', 'Programs', 'antigravity', 'Antigravity.exe');
    mkdirSync(join(root, 'AppData', 'Local', 'Programs', 'antigravity'), { recursive: true });
    writeFileSync(winExe, '');
    const appStoragePath = join(root, 'AppData', 'Roaming', 'Antigravity', 'app_storage.json');
    mkdirSync(join(root, 'AppData', 'Roaming', 'Antigravity'), { recursive: true });
    writeFileSync(appStoragePath, JSON.stringify({ 'agy.onboarding.lastLoginUsername': 'old@example.com', 'agy.onboarding.lastLoginIsGcpTos': 'false' }));

    const spawned = [];
    const helperCalls = [];
    const res = scheduleRelaunchWithDebugPort({
      dataDir,
      home: root,
      platform: 'win32',
      env: { LOCALAPPDATA: join(root, 'AppData', 'Local') },
      onboardingSync: { email: 'bob@example.com', isGcpTos: true },
      appStoragePath,
      runPowerShellFile(exe, args, opts) {
        helperCalls.push({ exe, args, opts });
        writeFileSync(opts.env.AGY_RELAUNCH_LNK, 'LNK');
        return { status: 0, stdout: '', stderr: '' };
      },
      spawnProcess(cmd, args, opts) { spawned.push({ cmd, args, opts }); return { unref() {} }; }
    });
    assert.equal(res.scheduled, true);
    assert.equal(res.launchMethod, 'explorer-lnk');
    assert.ok(res.scriptPath);
    assert.equal(helperCalls.length, 1);
    assert.ok(helperCalls[0].args.includes('-File'));
    assert.equal(helperCalls[0].args.includes('-EncodedCommand'), false);
    assert.match(spawned[0].cmd, /explorer\.exe$/i);
    assert.ok(spawned[0].args[0].endsWith('relaunch-antigravity.lnk'));

    const psBody = readFileSync(spawned[0].opts.env.AGY_RELAUNCH_SCRIPT, 'utf8');
    assert.equal(psBody.includes('9BA05972-F6A8-11CF-A442-00A0C90A8F39'), false);
    assert.equal(psBody.includes('CreateProcessW'), false);
    assert.equal(psBody.includes('WScript.Shell'), false);
    assert.ok(psBody.includes("Set-Content -LiteralPath $ackPath -Value ('STARTED ' + $PID)"));
    assert.ok(psBody.includes('Remove-Item Env:ELECTRON_RUN_AS_NODE,Env:NODE_OPTIONS,Env:ANTIGRAVITY_LS_ADDRESS'));
    assert.ok(psBody.includes('System.Diagnostics.ProcessStartInfo'));
    assert.ok(psBody.includes('$psi.UseShellExecute = $false'));
    assert.ok(psBody.includes('$psi.CreateNoWindow = $true'));
    assert.ok(psBody.includes('Start-AgyDetached $target $argLine $targetDir'));
    assert.ok(psBody.includes('agy.onboarding.lastLoginUsername'));
    assert.ok(psBody.includes("'bob@example.com'"));
    assert.ok(psBody.includes('agy.onboarding.lastLoginIsGcpTos'));
    assert.ok(psBody.includes("'true'"));
    assert.ok(psBody.includes('Remove-Item -LiteralPath $lnkPath -Force'));
    assert.equal(psBody.includes('conhost.exe'), false);

    const fallbackSpawned = [];
    const fallbackRes = scheduleRelaunchWithDebugPort({
      dataDir,
      home: root,
      platform: 'win32',
      env: { LOCALAPPDATA: join(root, 'AppData', 'Local') },
      runPowerShellFile: () => ({ status: 1, stdout: '', stderr: 'denied' }),
      spawnProcess(cmd, args, opts) { fallbackSpawned.push({ cmd, args, opts }); return { unref() {} }; }
    });
    assert.equal(fallbackRes.launchMethod, 'powershell-file');
    assert.match(fallbackSpawned[0].cmd, /powershell\.exe$/i);
    assert.ok(fallbackSpawned[0].args.includes('-File'));
    assert.equal(fallbackSpawned[0].args.includes('-EncodedCommand'), false);

    const linExe = join(root, 'antigravity-lin');
    writeFileSync(linExe, '');
    const linSpawned = [];
    scheduleRelaunchWithDebugPort({
      dataDir,
      home: root,
      platform: 'linux',
      env: { APPIMAGE: linExe },
      onboardingSync: { email: 'bob@example.com', isGcpTos: false },
      appStoragePath: join(root, 'lin_storage.json'),
      spawnProcess(cmd, args, opts) { linSpawned.push({ cmd, args, opts }); return { unref() {} }; }
    });
    assert.equal(linSpawned[0].opts.env.AGY_ONBOARDING_EMAIL, 'bob@example.com');
    assert.equal(linSpawned[0].opts.env.AGY_ONBOARDING_GCP_TOS, 'false');
    assert.ok(linSpawned[0].args[1].includes('agy.onboarding.lastLoginUsername'));
    if (process.platform !== 'win32') {
      assert.equal(spawnSync('sh', ['-n', '-c', linSpawned[0].args[1]], { encoding: 'utf8' }).status, 0);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('recordDebugPortReady clears relaunch cooldown and createColdStartRelaunchCoordinator schedules at most one relaunch (Issue #64)', async () => {
  const { createColdStartRelaunchCoordinator, maybeAutoRelaunchMac, recordDebugPortReady } = await import('../lib/launcher.mjs');
  const root = mkdtempSync(join(tmpdir(), 'agy-cooldown-reset-64-'));
  try {
    const dataDir = join(root, 'data');
    mkdirSync(dataDir, { recursive: true });
    const macApp = join(root, 'Applications', 'Antigravity.app');
    mkdirSync(macApp, { recursive: true });

    let relaunches = 0;
    const fakeRelaunch = () => { relaunches++; return { scheduled: true }; };

    const r1 = maybeAutoRelaunchMac({
      dataDir, home: root, platform: 'darwin',
      env: { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:51001' },
      enabled: true, macAutoRelaunch: true, now: 1_000_000, relaunch: fakeRelaunch
    });
    assert.equal(r1.relaunched, true);
    recordDebugPortReady({ dataDir });

    // Reopening 20 seconds later (< 120s cooldown) with a new LS address MUST still auto-relaunch
    const r2 = maybeAutoRelaunchMac({
      dataDir, home: root, platform: 'darwin',
      env: { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:51002' },
      enabled: true, macAutoRelaunch: true, now: 1_020_000, relaunch: fakeRelaunch
    });
    assert.equal(r2.relaunched, true);
    assert.equal(relaunches, 2);

    const dataDirCoord = join(root, 'coord');
    mkdirSync(dataDirCoord, { recursive: true });
    let coordCalls = 0;
    const coord = createColdStartRelaunchCoordinator({
      dataDir: dataDirCoord,
      home: root,
      platform: 'darwin',
      env: { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:53001' },
      now: () => 3_000_000,
      relaunch: () => { coordCalls++; return { scheduled: true }; }
    });
    const first = coord.attemptColdStart({ enabled: true, autoRelaunch: true });
    const second = coord.attemptColdStart({ enabled: true, autoRelaunch: true });
    assert.equal(first.relaunched, true);
    assert.equal(second.relaunched, false);
    assert.equal(coordCalls, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Antigravity 2.42.0: resolveAntigravityExecutable skips nested macOS Helper.app bundles and supports Linux antigravity-app & antigravity-app.desktop', () => {
  const macApp = '/Applications/Antigravity.app';
  const macHelper = `${macApp}/Contents/Frameworks/Antigravity Helper (Plugin).app`;
  const macHelperBin = `${macHelper}/Contents/MacOS/Antigravity Helper (Plugin)`;
  const resolvedMac = resolveAntigravityExecutable({
    platform: 'darwin',
    env: {},
    execPath: macHelperBin,
    wsl: false,
    exists: p => p === macApp || p === macHelper
  });
  assert.equal(resolvedMac, macApp);

  const linuxAgentExe = '/usr/share/antigravity/resources/app/extensions/antigravity/bin/language_server_linux_x64';
  const resolvedLinux = resolveAntigravityExecutable({
    platform: 'linux',
    env: { ANTIGRAVITY_AGENTAPI_EXE: linuxAgentExe },
    execPath: '/usr/bin/node',
    wsl: false,
    exists: p => p === '/usr/share/antigravity/antigravity-app'
  });
  assert.equal(resolvedLinux, '/usr/share/antigravity/antigravity-app');

  const root = mkdtempSync(join(tmpdir(), 'agy-linux-242-'));
  try {
    const sysDir = join(root, 'sys-apps');
    const dataDir = join(root, 'data');
    mkdirSync(sysDir, { recursive: true });
    writeFileSync(join(sysDir, 'antigravity-app.desktop'), '[Desktop Entry]\nName=Antigravity\nExec=/usr/share/antigravity/antigravity-app %U\n');
    const configured = configureLaunchers({ home: root, dataDir, platform: 'linux', env: {}, sandbox: true, systemApplicationsDir: sysDir, wsl: false });
    const userDesktop = join(root, '.local', 'share', 'applications', 'antigravity-app.desktop');
    assert.deepEqual(configured.updated, [userDesktop]);
    assert.match(readFileSync(userDesktop, 'utf8'), /Exec=\/usr\/share\/antigravity\/antigravity-app --remote-debugging-port=0 %U/);
    const restored = restoreLaunchers({ home: root, dataDir, platform: 'linux', env: {}, sandbox: true, wsl: false });
    assert.deepEqual(restored.restored, [userDesktop]);
    assert.equal(existsSync(userDesktop), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

