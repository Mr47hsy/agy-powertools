<div align="center">
  <img src="assets/logo.svg" width="72" height="72" alt="Agy Powertools Logo" />
  <h1>Agy Powertools</h1>
  <p><strong>Upgrade-resilient native enhancement plugin for Antigravity 2.0</strong></p>
  <p>Context &amp; speed telemetry, usage &amp; request dashboard, compact layout &amp; stage updates, session branching &amp; inline editing, file context menu &amp; utilities, SSH &amp; WSL2 support</p>
  <!-- plugin-badges:start -->
  <p>
    <a href="https://github.com/Mr47hsy/agy-powertools/releases"><img src="https://img.shields.io/github/v/release/Mr47hsy/agy-powertools?label=Release&color=2563eb" height="20" alt="Release" /></a>
    <a href="https://github.com/Mr47hsy/agy-powertools/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Mr47hsy/agy-powertools/ci.yml?label=CI" height="20" alt="CI" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/Mr47hsy/agy-powertools?label=License&color=16a34a" height="20" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Antigravity-2.x%20Adaptive-0f172a" height="20" alt="Antigravity 2.x Adaptive" />
    <img src="https://img.shields.io/badge/Node.js-%3E%3D22.13-339933" height="20" alt="Node.js >= 22.13" />
    <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL2-475569" height="20" alt="Platform" />
  </p>
  <!-- plugin-badges:end -->
  <p>
    <a href="README.md">简体中文</a> |
    <strong>English</strong>
  </p>
  <p>
    <a href="#upgrade-resilience">Upgrade Resilience</a> |
    <a href="#features">Features</a> |
    <a href="#installation">Installation</a> |
    <a href="#configuration">Configuration</a> |
    <a href="#changelog">Changelog</a>
  </p>
</div>

<p align="center">
  <img src="docs/images/hero-workspace.png" alt="Agy Powertools workspace" width="100%" />
</p>

> Attaches to Antigravity 2.0 over the local debugging interface and reads local SQLite and JSONL session files in read-only mode. It never patches client installation files or mutates native client UI text, and includes self-contained UI/protocol fallbacks and cross-platform cold-start shortcut recovery so core features keep working across Antigravity client updates.

---

## Upgrade Resilience

- **Zero-hard-dependency UI & protocol fallbacks**: When an Antigravity update renames or refactors minified UI primitives (Popover, Select, Button, Switch, Toast, or Protobuf/Lexical helpers), Powertools no longer throws compatibility errors—instead switching compound groups atomically to self-contained React + CSS-variable fallback components.
- **Adaptive routing & multi-tier DOM anchors**: Dynamically discovers TanStack Router parent layouts and falls back to a full-pane Standalone Overlay (`Powertools`) if client routing changes incompatibly. Sidebar navigation, composer context rings, inline message edit buttons, reply toolbars, and conversation menus all feature multi-tier DOM fallback selectors.
- **Cross-platform cold-start auto-recovery**: Client updates often overwrite desktop/Start-menu shortcuts and strip `--remote-debugging-port=0`. On Windows, macOS, Linux, and WSL2 local desktops, the sidecar automatically heals shortcuts and relaunches once with debugging enabled (protected by session deduplication, a 120s cooldown, a 2-attempt circuit breaker, and a fresh-install grace period).
- **Fault-isolated telemetry readers**: The wire-level Protobuf reader skips unknown fields, wire-type 3/4 groups, and truncated trailing bytes; SQLite queries isolate `gen_metadata` and `steps` independently and fall back cleanly to JSONL transcripts.
- **Non-invasive boundary**: Powertools' own UI uses Simplified Chinese directly without walking or mutating Antigravity's native DOM text or touching OS keyring credentials.

---

## Features

1. **Context and speed telemetry**: View context window usage (cache reuse, compaction count, and Orchestrator planner/executor split) and generation speed (`tok/s`, TTFT, model vs. tool duration, and estimated session cost) next to the composer, including subagent stats.
2. **Local usage and request dashboard**: Adds a `Powertools` sidebar page combining Desktop and `agy` CLI usage, featuring usage overview (53-week heatmap, model distribution, reference cost), per-request log, short-interval cache-drop highlights, one-click error copy, quota estimation, and official API pricing refresh.
3. **Compact layout and live stage updates**: Preserves client font size while tightening body line height (`1.4`) and block spacing; communicates brief progress updates during consecutive tool calls and folds them into the top duration bar on completion.
4. **Session branching and inline editing**: Branch a new session from any historical reply or sidebar session menu with full history preserved (including sessions with subagents), or edit and resend messages directly in place.
5. **File context menu and practical utilities**: Right-click file links in messages or entries in the right file tree to attach to chat, open / open with, reveal in folder, copy file, or copy path (including LAN NAS / SMB paths on Windows); adds collapsible Overview Task Progress & Quota sections, window title unread counts, optional composer quota halo border, and user message bubble tint.
6. **SSH remote and WSL2 support**: Reads remote session, subagent, and usage metrics directly in desktop `SSH` windows over OpenSSH without installing plugins on the server; automatically bridges cross-OS CDP (NAT & Mirrored) and cold-start relaunch when Windows Antigravity runs in built-in WSL2 mode.

---

## Installation

> Requirements: Antigravity installed and started at least once. Uses local Node.js `>= 22.13` or falls back to Antigravity's bundled `agy-node`. No `npm install` or admin privileges needed.

### Option 1: Let an Agent install it (recommended)

Send this prompt to Antigravity or another local coding agent:

> Please install Agy Powertools from https://github.com/Mr47hsy/agy-powertools . Read README_EN.md and docs/INSTALL_AGENT.md first, and run the unified installer provided by the project using local Node.js or Antigravity's bundled runtime. Keep all other plugins, account settings, and chat history intact, and do not force-close the running client. Verify the installed version afterward and remind me if a client restart is needed.

See [Agent installation guide](docs/INSTALL_AGENT.md) for details.

### Option 2: Command line

Download and extract the latest ZIP from [Releases](https://github.com/Mr47hsy/agy-powertools/releases) (or clone this repository), then run:

```powershell
# Windows (PowerShell)
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

```sh
# macOS / Linux / WSL2
sh ./install.sh
```

Reinstalling keeps your saved settings and does not force-close Antigravity. Restart Antigravity once you finish your current task; **Powertools** will appear in the left sidebar. Whenever Antigravity is opened without the debug port (for instance right after a client update overwrites shortcuts), Powertools automatically repairs shortcuts and relaunches once with debugging enabled (configurable anytime in Settings or Plugins -> Powertools).

### Releases, in-app updates, and uninstall

- **GitHub Releases workflow**: Push a `v*` tag (e.g. `git tag v2.17.0 && git push origin v2.17.0`) or trigger the `Release` GitHub Actions workflow manually to run tests and publish `.bundle.gz`, `.sha256`, and `.zip` assets automatically.
- **In-app updates**: Go to **Powertools -> Settings -> About -> Check for updates** and click **Install update**. Packages are SHA-256 verified and roll back automatically if startup fails.
- **Uninstall**: Run `powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1` (Windows) or `sh ./uninstall.sh` (macOS / Linux / WSL2). Append `--keep-settings` to keep your preferences. Native chat history, accounts, and other plugins are untouched.

---

## Configuration

Every setting applies live in **Powertools -> Settings** and saves automatically (**Restore defaults** is at the bottom).

<details>
<summary><strong>Expand all settings, environment variables, and paths</strong></summary>

### Interface & display

| Setting | Default | Description |
| --- | --- | --- |
| Enable Powertools | On | Master switch; pauses all UI enhancements while keeping saved settings |
| Compact layout | On | Tightens line height (`1.4`), block spacing, and tool rows while keeping client font size |
| Tint user message bubbles | Off | Adds a tint and border to user messages (Accent, 5 presets, custom color, and 10%-100% blend slider) |
| Always show conversation outline | On | Keeps the turn navigation rail visible in multi-turn chats |
| Keep Overview open when switching chats | On | Preserves the right Overview panel open state across conversations |
| Taskbar unread badge | On | Shows `(N)` unread count in the window and taskbar title when background chats finish |
| Cold-start auto-relaunch | On | Automatically repairs shortcuts and relaunches once with `--remote-debugging-port=0` when opened without debugging enabled (local windows only) |

### Telemetry & progress

| Setting | Default | Description |
| --- | --- | --- |
| Default Overview range | `Current weekly quota` | Choose weekly quota cycle, Today, 24h, Yesterday, This week, This month, 30d, or All time |
| Pricing basis | `Standard` | Calculate reference costs using official standard or promo API pricing |
| Context ring | On | Shows context usage ring, cache reuse breakdown, and Orchestrator per-model bars |
| Speed & statistics | On | Shows the speed dial and opens session telemetry and estimated cost |
| Task progress | On | Collapsible Overview section with checklist progress, live phase, and step durations |
| Show quota in Overview | Off | Collapsible Overview section showing 5-hour and weekly remaining quotas |
| Composer quota halo | Off | Draws remaining quota clockwise around the composer card (emerald, amber, or red) |
| Quota halo window | `Auto (lower)` | Choose `Auto (lower)`, `Weekly limit`, or `5-hour limit` when the halo is enabled |
| Subagent context & telemetry | On | Shows per-subagent model, context usage, tokens, cache hit rate, speed, and cost |
| Turn duration / Expand tools | On | Shows total duration on finished turns and expands tool details on click |
| Turn footer telemetry | Off | Displays per-turn model, cache hit rate, input/output tokens and estimated cost in finished reply footers |

### Session enhancements & context menus

| Setting | Default | Description |
| --- | --- | --- |
| Stage updates | On | Reports brief progress updates during tool runs and folds them on completion |
| Branching / Message edit / File menu | On | Native session branching, inline message editing, and local/NAS/Files tree context menu (with dynamic Open With apps and `#L:C` jump) |
| Recognize pasted SSH commands | On | Extracts `user@host:port` when pasting `ssh -p PORT user@host` into Create New Project -> SSH Host (discards appended passwords) |

### Environment variables & paths

| Name / Path | Description |
| --- | --- |
| `ANTIGRAVITY_USER_DATA_DIR` | Custom Antigravity user-data directory for isolated profiles |
| `ANTIGRAVITY_CLI_DATA_DIR` | Custom `agy` CLI data directory (defaults to `~/.gemini/antigravity-cli`) |
| `ANTIGRAVITY_CDP_PORT_FILE` | Explicit path to `DevToolsActivePort` (also honors `AGY_BROWSER_ACTIVE_PORT_FILE`) |
| `~/.gemini/config/plugins/agy-powertools/` | Installed plugin files and runtime scripts |
| `~/.gemini/antigravity/plugin_data/agy-powertools/` | Saved settings, quota samples, and pricing cache |

</details>

---

## Changelog

### v2.16.16
- **Antigravity 2.42.0 compatibility hardening (official native i18n labels, Gemini Helium & non-`4` element names, macOS/Linux executable resolution)**:
  - **Antigravity 2.42.0 official native UI localization support**: Expanded `WORKED_RE` / `UPDATES_RE` for official localized turn timing headers (`处理用时` / `已工作` and compact CJK update counters) and added `findResponseActionRow()` with localized label, React Fiber icon (`thumb_down` / `thumb_up` / `content_copy`), and tooltip-wrapper unwrapping fallbacks so response branching, per-turn stats, final-answer Copy, sidebar menus, and inline message editing work seamlessly regardless of Antigravity's native UI language.
  - **`Gemini Helium` & non-`4` Gemini element display name support**: Added `gemini-helium` (`$1.50 / $0.075 / $7.50`) baseline pricing and longest-prefix bidirectional `gemini-<element>` <-> `gemini-4-<element>` rate resolution in `lib/pricing.mjs`; normalized non-`4` element names in `modelIdentity()` and `shortModelName()` so dashboard distributions, short-interval cache anomaly detection, and Orchestrator per-model context bars remain continuous across `2.41 -> 2.42`; hardened single-line `<td>` storage-price stripping in `parseOfficialPricing()`.
  - **macOS `Antigravity Helper.app` guard, Linux `antigravity-app` support & SSH remote CDP poll guard**: Prevented macOS executable resolution from stopping at nested `Contents/Frameworks/Antigravity Helper.app` bundles; added Linux `antigravity-app` / `antigravity-app.desktop` support for Antigravity 2.42.0; skipped local desktop CDP polling when running inside a headless SSH remote environment.

### v2.16.15
- **Antigravity 2.41.2 compatibility hardening & Google AI Studio HTML pricing table support**:
  - **Official reference pricing parser update**: Updated `parseOfficialPricing()` in `lib/pricing.mjs` to support Google AI Studio's new `{#gemini-...}` + HTML `<table>` and Markdown pipe-table pricing formats alongside legacy `Standard` tab blocks while filtering out hourly cache storage lines (`storage price` / `per hour`).
  - **Loopback HTTP proxy-bypass & 512KB chunked CDP bundle fallback**: Forced `agent: false` direct loopback connections in `lib/native-cache.mjs` and added direct loopback `/json/list` fallback in `lib/native-host.mjs` when `HTTP_PROXY` / `ALL_PROXY` is set without `NO_PROXY=127.0.0.1`; chunked page-context `/main.js` reads above 512KB so large `2.41.2+` bundles never hit Node WebSocket single-frame limits.
  - **Detached timing label cleanup & `compareVersions` null guard**: Pruned detached `changedLabels` DOM references during `mount()` to prevent memory retention in long/virtualized sessions, and guarded `compareVersions()` against `null >= 0` coercion in `lib/updates.mjs` and `lib/update-manager.mjs`.

### v2.16.14
- **Antigravity 2.41.0 / 2.41.1 compatibility refinements & side-conversation / subagent tab isolation**:
  - **Ordered `CompactTooltip` predicate resolution & localized `Worked for` recognition**: Split `Sy` discovery into ordered predicates (`CompactTooltipBaseUi` then `CompactTooltip`) so coexisting wrappers never collide; expanded `WORKED_RE` / `UPDATES_RE` for Antigravity 2.41+'s native localized turn timing headers.
  - **Side-question & subagent conversation tab isolation + turn footer stats**: Scoped `composerCascadeId(el, boundary)` and `turnFor(response, convData, sideTab)` to `[data-testid="side-question-tab-conversation"]` and `[data-testid="subagent-tab-conversation"]`, preventing main-chat turn data or session-fork actions from bleeding into side/subagent tabs while rendering independent per-turn stats for side conversations.
  - **SSH dashboard request coalescing & WSL2 Explorer file reveal**: Coalesced concurrent SSH `dashboard` RPCs within a 23s budget in `lib/ssh-remote.mjs`, and routed WSL2 `openLocalFile(..., { action: 'reveal' })` through Windows `explorer.exe /select,`.

### v2.16.13
- **Antigravity 2.40.1 stability hardening & 2.41.x forward compatibility**:
  - **macOS desktop SSH-env disambiguation & relaunch drain guard**: Added `hasMacDesktopAncestor()` so local macOS `Antigravity.app` sessions inheriting `SSH_*` environment variables are never misclassified as headless `ssh-remote` hosts; hardened macOS `scheduleRelaunchWithDebugPort` with `bundle_alive` process-drain verification before calling `open -n -a --args --remote-debugging-port=0`.
  - **Long-lived window CDP scope-bridge & poll guards**: Passed `{ maxScriptsCacheSize: 1 }` to `Debugger.enable` and raised CDP timeouts to 15s for `Debugger.enable` / `Debugger.setBreakpoint` / `Runtime.getProperties` / `Runtime.callFunctionOn`; guarded the 4s `poll()` recovery check against `globalThis.__agyCompatibilityError` to prevent repeated re-injection.
  - **Narrow / split window Overview overlay suppression**: `keepOverviewOpen` no longer auto-opens floating `overlay` or `dropdown` panels when switching chats in narrow/split windows while preserving docked `carry` state when returning to wide windows.
  - **Antigravity 2.41.0+ `CompactTooltip` forward compatibility**: Extended `Sy` binding discovery to match both `CompactTooltipBaseUi` (`<= 2.40.1`) and `CompactTooltip` (`2.41.0+`).

### v2.16.12
- **Antigravity 2.38 - 2.40 UI layout & alignment adaptations**:
  - **Left sidebar vertical placement & metric alignment**: Added `resolveSidebarNavTarget()` to climb out of Antigravity 2.38+'s horizontal `group/plugin-row` flex wrapper so `Powertools` always renders on its own row below `Plugins`, while `Sidebar` dynamically measures live sibling padding, icon width, gap, and row height.
  - **Right Overview scrollable container mounting**: Added `resolveOverviewHost()` so `Task progress` and `Quota` mount inside Overview's internal scroll body across docked and floating presentations.
  - **Outline visibility & UI polish**: Preserved `.invisible` native turn outlines on narrow windows and allowed fallback outlines when Overview is closed; added background track for the composer quota halo; disambiguated the sidebar menu item as `分支会话 (Powertools)` alongside native `Fork`; aligned `/powertools` page width (`880px`) and pill tabs.

### v2.16.11
- **Antigravity 2.40.0 loopback HTTP Hub discovery & bundle loading**:
  - Antigravity `2.40.0` switched local Hub windows from `https://127.0.0.1:<port>` to `http://127.0.0.1:<port>`; added shared `isLoopbackHubUrl` validation across `lib/native-cache.mjs` and `lib/native-host.mjs` to support both dynamic-port loopback `http:` and `https:` transports while pinning page-context fallback fetches (`same-origin`, `redirect: 'error'`).
  - Improved Aux Pane diagnostics to distinguish "waiting for Hub window (debug port ready)" from "missing debug port".

### v2.16.10
- **Antigravity 2.39.0 Closure-IIFE compatibility & degraded Protobuf safety guard**:
  - Added `lib/native-scope-bridge.mjs` closed-bundle scope exporter and delegating hook trampolines (`__agyScopeExports` / `__agyScopeHooks`) for Antigravity 2.39.0's Closure-Compiler IIFE bundle, plus `function foo(` declaration scanning and `format: 2` cache invalidation.
  - Added `canConfigureCascadeProto()` defense-in-depth guard in `lib/native-client.js` so degraded Protobuf bindings never mutate `payload.cascadeConfig` with typeless objects, preventing `Cannot use field exa.cortex_pb.PromptSectionCustomizationConfig.remove_prompt_sections with message undefined` chat errors across future client upgrades.
  - Adapted quota summary retrieval to Antigravity 2.39.0's `core.cloudCodeService.retrieveUserQuotaSummary(boolean)` with Redux `modelQuotaApi` and legacy `conversationService` fallbacks.

### v2.16.9
- **Added master Enable Powertools toggle to the sidecar Aux Pane**: Allows re-enabling Powertools directly from Plugins -> Powertools with live cross-window sync even when the native sidebar route is disabled.

### v2.16.8
- **Closed-loop feature boundary cleanup**: Removed the multi-language selector and translation modules (fixing Powertools' UI to Simplified Chinese), and removed multi-account switching and OS keyring credential management (keeping single active account 5-hour / weekly quota display and estimation).

### v2.16.7
- **Fix Antigravity 2.35.2 component matching and popover positioning regressions**: Accepted React `forwardRef` / `memo` component objects, added two-pass exact-first binding discovery, refactored fallback Popover / Select synchronous trigger positioning, and replaced font-ligature fallback icons with pure inline SVGs.

### v2.16.6
- **Fix unclickable sidebar conversation rows when running beam is enabled**: Removed the child `position: relative` override that collapsed Antigravity's `position: absolute; inset: 0` row link, restoring full row and hover-button clickability.
- **Polish sidebar bottom beam layering and edge fade**: Raised the `pointer-events: none` beam layer above the hover action bar (`z-index: 20`) to eliminate hard rectangular clipping behind hover icons, and added left/right edge fade masks (`.agy-sb-fade`) for smooth entry and exit.

### v2.16.5
- **Fix weekly quota and usage statistics accuracy (#63)**:
  - `lib/quota.mjs`: Prevents zeroed or regressed scans from overwriting valid checkpoints and preserves measured progress across local history regressions.
  - `lib/dashboard.mjs`: Matches each request against its own quota pool's weekly window bounds (Gemini / Claude / Argon) instead of sharing one earliest start timestamp across pools.
  - `lib/analytics.mjs`: Persists an atomic per-profile usage archive (90-day retention, up to 20,000 requests) so weekly totals do not drop when old `.db` files are pruned.
- **UI cleanup and Settings translations**:
  - Removed redundant hover tooltips on the composer context ring, subagent ring, and speed stats triggers (preserving `aria-label`) so tooltips do not overlap open popovers.
  - Streamlined the Overview Cost card and Model statistics Cost header: removed verbose hover tooltips, the pricing-basis subtitle, and the dotted header underline, keeping only total cost and average cost per request.
  - Added 5 missing Antigravity 2.35.2 Settings translations (`Search shortcuts...`, `Settings for conversations outside of projects`, `Hide breakdown`, `Notification settings`, `Automatic check for updates`) with Traditional Chinese support and placeholder restoration.
- **Community PRs & refinements**:
  - **Local font family and weight selector (PR #78, thanks `@awei84`)**: Single-row native selectors for font family and weight, extracting localized Chinese font names via OpenType `name` tables and built-in aliases with bilingual search; displays only weights available for the selected family (disabled when unavailable), excluding icon fonts and xterm terminals.
  - **Sidebar running bottom beam and pinned Running group (PR #76, thanks `@whitzard0421`)**: Both opt-in (off by default); pure CSS bottom-edge left-to-right soft glow and 1px illuminated edge (zero WebGL, honors `prefers-reduced-motion`) with native sidebar typography for the Running group.
  - **Drag folders onto sidebar to create projects (PR #73, thanks `@niuanhua-ydy`)**: Drops local folders onto the sidebar to create projects with directory/symlink validation and SSH remote window isolation.
  - **Per-turn footer telemetry (PR #65, thanks `@wwwsideexiecom-boop`)**: Opt-in (off by default); displays model, cache hit rate, input/output tokens, and estimated per-turn cost inline and in hover details.

### v2.16.4
- **Fix Windows relaunch console session inheritance (#61)**: Launches `Antigravity.exe` via `ProcessStartInfo` (`UseShellExecute = $false`, `CreateNoWindow = $true`) inside the relaunch script so the new instance does not inherit the PowerShell console session.
- **Fix oversized macOS OAuth credential writes without leaking secrets into argv (#75)**: When `/usr/bin/security -i` hex commands approach the 4096-byte line buffer limit, writes through `/usr/bin/osascript -l JavaScript` over `stdin` using `Security.framework` (`SecItemUpdate` / `SecItemAdd` with `/usr/bin/security` ACL), keeping credentials out of `argv` for all payload sizes.
- **Reduce long-conversation polling parse and transfer overhead (#62)**: Caches parsed session snapshots in the sidecar by file stamps (including `task.md`), full execution state, pricing rates, and settings; returns `{ unchanged: true, stateRev }` when `knownRev` matches, while advancing running phase timers locally in the renderer from `phaseStartedAtMs`.
- **Fix macOS cold-start auto-relaunch cooldown and concurrent race (#64)**: Clears relaunch cooldown timestamps once debug port or proxy is ready, adds startup proxy retries, and coordinates cold-start proxy probing with missing-debug-port checks so concurrent paths schedule at most one relaunch.
- **Fix inline edit shortcuts and draft recovery (#70)**: Respects host `sendWithModEnter` preference (allowing plain Enter newlines when mod-enter send is active while supporting `Cmd/Ctrl+Enter` submit), clarifies the edit banner, and restores the pre-edit draft and attachments if another window starts the conversation.
- **Prevent fallback outline flash on conversation switch (#74)**: Adds a 220 ms grace window for native `conversation-navigator` to mount before rendering `.pt-outline`.
- **Add custom localization overrides, 2.35 slash-command translations, and OS locale defaults (#68, #69)**: Loads additive overrides from `plugin_data/agy-powertools/custom-i18n.json`, translates 10 new 2.35 slash commands, initializes default language from the OS locale (BCP-47 and POSIX underscore locales), and resets settings via backend `settings.reset`.
- **Community PRs**:
  - **SSH remote early-boot recovery (PR #67, closes #66, thanks `@qimengdunjia`)**: Tolerates unavailable `service()` during early SSH boot and re-applies options when settings update.
  - **Antigravity CLI telemetry merge and Argon quota pool (PR #71, thanks `@zhangyu-ch`)**: Merges `~/.gemini/antigravity-cli/conversations/*.db` into usage analytics, self-heals pre-upgrade quota checkpoints, and separates the `argon` quota pool.
  - **Sticky management page header and filter bar (PR #72, thanks `@niuanhua-ydy`)**: Adds sticky positioning and scroll dividers for the Powertools management header and filter bars.

### v2.16.3
- **Fix Windows non-TUN proxy relaunch antivirus blocks (#53)**: Removed `-EncodedCommand`, `ShellWindows` DCOM, `CreateProcessW`, and `.vbs`; creates a temporary `.lnk` inside plugin data via a plain `-File` script and launches it via `explorer.exe` (cleaning up `.lnk`, `.ack`, and `.ps1` afterward), avoiding Windows Defender AMSI and Huorong blocks; verifies `--proxy-server=` on the relaunched process when proxy mode is enabled.
- **Fix repeated Terms of Service dialog after switching accounts (#59)**: Tracks per-account onboarding acceptance and `isGcpTos` from `app_storage.json`, and atomically syncs `agy.onboarding.lastLoginUsername` and `agy.onboarding.lastLoginIsGcpTos` after Antigravity exits and before relaunching (first-time newly added accounts still show the native prompt once).
- **Add automatic update checks, reminders, and optional idle hot-update (#45)**: Adds "Automatically check for updates" (on by default; checks every 12 hours and when Antigravity upgrades) and "Auto-install updates when idle" (off by default; same-major updates when all conversations are idle) under About; displays a clickable "New" badge on the Powertools sidebar item (follows client accent color and jumps straight to Settings -> About), a status dot on the titlebar trigger, and a native-styled bottom-right reminder card.
- **Complete native Skills and Customizations localization (#60)**: Added untranslated Antigravity 2.35.1 UI strings for Skills, Customizations, Marketplace, and MCP management views, along with Traditional Chinese (`zh-TW`) mappings.

### v2.16.2
- **Fix long-conversation periodic stutter and Windows IME flicker (#51)**: Replaced object-reference checks with value signatures for composer ring and state polling, switched completed turn caching to O(1) index/value checks, added scroll deferral, and backed off idle state polling to 6s.
- **Fix initial restored conversation inline edit (#58)**: Intercepts `Enter` and Send clicks in capture phase on the inline edit host to revert, restore the composer, and resend directly.
- **Exclude code and diff views from localization (#55)**: Excluded Monaco editors, diff viewers, code blocks, and monospace containers from UI translation.
- **Fix SSH remote window account display (#57)**: Isolates SSH remote windows from the local multi-account store, keeps the native Settings button visible, skips local sync/auto-switch, and prefers live capabilities email on local windows.
- **Copyable Google OAuth link when adding an account (#56)**: Displays the raw OAuth login URL with Copy and Cancel controls while sign-in is active.
- **Cold-relaunch and auto-switch hardening (PR #52, thanks `@Hi-Jiajun`)**: Escalates lingering POSIX relaunch processes to `SIGKILL`, resolves Linux symlinks, preserves user system proxy env when plugin proxy is off, resets `switchingInProgress` when `relaunching` is false, and preserves `depletedGroupKey` across deferrals.

### v2.16.1
- **Non-TUN proxy cold-start auto-relaunch**: Detects configured but inactive proxy on sidecar boot and relaunches once when the local proxy port is reachable (with cooldown and circuit breaker), plus a manual relaunch button in the sidecar pane.
- **Fix SSH Overview default filter showing zero (#49)**: Disables local account filtering on SSH remote dashboards and falls back to all accounts when no attributed rows exist.
- **Copy final answer only (#50)**: Intercepts the response toolbar Copy button to filter intermediate stage updates and tool summaries while keeping native copy feedback.
- **Post-`/compact` context usage estimate (#48)**: Estimates post-compaction usage immediately from completed `CHECKPOINT` steps until exact provider usage arrives on the next request.
- **Auto-switch safeguards (PR #42, thanks `@Hi-Jiajun`)**: Adds model compatibility validation, cross-tab running-turn detection, an interactive countdown banner, and active weekly-timer priority ranking.

### v2.16.0
- **Progress 3D particle orb and UI updates**: Updated task progress to a 128-particle monochrome 3D orb; streamlined Pricing into Standard list vs API promo modes (PR #39); removed the 32-item subagent telemetry cap (PR #41); replaced raw title tooltips with theme-adaptive popovers (PR #43); added chat image right-click actions (#40).
- **Smaller update bundle and proxy downloads**: Excluded `docs/images/` from release bundles (~540 KB); added HTTP/SOCKS5 proxy support for update checks and downloads (#44); cleared stale "Updated" state after upgrading (#47).

### v2.15.5
- **macOS single-app launch with automatic cold-start relaunch**:
  - No longer creates a duplicate `~/Applications/Antigravity (Powertools).app` wrapper (automatically cleans up legacy wrappers on upgrade) so you simply open the original `/Applications/Antigravity.app`.
  - Automatically relaunches once with `--remote-debugging-port=0` on cold start when the debug port is absent (drops `osascript` to avoid macOS Automation permission prompts, guarded by per-session tracking, a 120s cooldown, and a 2-attempt circuit breaker).
  - Adds an opt-out **Auto-relaunch on cold start (macOS)** toggle in both **Powertools -> Settings** (macOS only) and the native **Plugins -> Powertools** side pane alongside the manual **Restart to Enable** button.

### v2.15.4
- **Fix long-conversation touch-scroll lag and Windows IME toolbar flicker (#37)**: Added dirty checks for `<html>` style properties, render-signature skipping for unchanged historical turns, WeakMap caching for completed responses and flex anchors, `[contenteditable]` / `[data-markdown-root]` observer filtering, touch-drag and IME composition mount deferral, and throttled pruning in `native-i18n.js`.
- **Fix streaming speed calculation (#36)**: Excludes TTFT for genuine streamed responses (`streamingMs >= 500ms` and `outputTokens >= 20`) while keeping whole-request fallback for short buffered tails, and adds a full hover breakdown (decode speed, end-to-end throughput, TTFT, streaming duration) in the Requests table.
- **Faster Overview loading with shimmer skeletons**: Decoupled local dashboard loading from slow remote quota RPCs and added equal-height shimmer skeletons for Overview and EventTable on initial load instead of flashing placeholder zeros.
- **Titlebar quick overview multiline status tooltip and dismissible first-time alert (#38, thanks `@Hi-Jiajun`)**: Explains active low-quota or pending-proxy alerts in a multiline hover tooltip and a dismissible callout with Got it / Don't remind (restorable in Settings).
- **Paste SSH connection commands (#33, thanks `@wangbingnan136`)**: Extracts `user@host:port` when pasting `ssh -p PORT user@host` into the native SSH Host input while discarding any appended password, toggled under Conversation enhancements.

### v2.15.3
- **Fix Windows "Open containing folder" falling back to Documents on paths with spaces**: Pass `/select,"<path>"` with `windowsVerbatimArguments: true` for all non-root Windows reveal calls (fixing both "Open containing folder" and "Open with > File Explorer", plus direct open for drive roots) without affecting macOS or Linux.

### v2.15.2
- **Working composer border beam (off by default; inspired by [border-beam-ios](https://github.com/ismnoiet/border-beam-ios))**:
  - Uses a lightweight rounded-rectangle SDF WebGL shader parameterized by perimeter arc length so the comet and soft inner glow glide at constant linear speed around any composer aspect ratio, fading out cleanly to zero idle CPU/GPU cost (with `prefers-reduced-motion` and SVG fallback support).
  - Seamlessly cross-fades with the Composer Quota Halo when both are enabled: the quota ring fades out completely while the working beam runs, then returns smoothly once the turn finishes.
  - Enable in **Powertools -> Settings -> Telemetry & progress** to choose from 6 curated palettes (`Gemini`, `Aurora`, `Colorful`, `Neon`, `Accent`, `Quota`) and toggle **Try preview** to test palettes live on any chat composer.

### v2.15.1
- **Titlebar quick overview popover (off by default; thanks `@Hi-Jiajun` for the concept and titlebar mount in #32)**: Enable **Titlebar quick overview** in **Powertools -> Settings -> Telemetry & progress** to add a `28x28` trigger next to top-right titlebar actions (with low-quota / pending-proxy indicator dot) that opens all 6 full panels right over your current conversation.
- **Streamlined single-row About card**: Combines project link, version pill, and a single morphing update button (check, inline spinner, up-to-date state with zero layout shift, and one-click install stages) into one compact card.

### v2.15.0
- **Full-text transcript search integrated directly into the native search modal (thanks `@wangbingnan136` for the search engine foundation in #24)**: Typing in the native Conversations picker now displays local and SSH message body, code block, and terminal command matches right inside the modal with scope pills, one-click copy, and direct turn jump (zero visual change when empty).
- **Dynamic "Open with >" submenu in the file context menu (with `#L:C` line jump)**: Auto-detects installed editors, IDEs, and terminals on Windows, macOS, and Linux without extra settings; fixes Windows percent-encoded drive colons (`file:///d%3A/...`) and hardens Windows `.cmd` spawning against shell metacharacters.
- **Multi-account quota refresh reliability and display accuracy (#28, thanks `@Hi-Jiajun`)**: Added request sequencing and `.db/-wal` incremental caching to prevent UI stalls and stale overwrites, unified active account live quota views, filtered untouched `100%` placeholder countdowns, and marked expired inactive estimates with `≈` alongside weekly risk cues.
- **UI polish and fixes**:
  - Added a `10%-100%` blend strength slider (up to solid fill with automatic text contrast) for user message bubble tinting (#27).
  - Fixed Overview Quota `5h 100%` wrapping on macOS (#25), merged native `Worked for` headers with Powertools turn durations to prevent duplicate rows (#29), and refined Chinese Side Question terminology.

### v2.14.3
- **Antigravity 2.35.0 compatibility**: Updated native popover content (`JC`) binding detection for Antigravity 2.35.0 while keeping backward compatibility with 2.34.0, restoring all native panels and popovers.
- **Expanded 2.35.0 localization**: Added translations for sentence-cased settings labels, updated descriptions, and menu actions (`Load older messages`, `Delete Permanently`, `Return to Inbox`).

### v2.14.2
- **Fixed multi-account in-place "Add account" reverting to the previous account after ~50 minutes and clobbering backup credentials (#22, #23, thanks `@Hi-Jiajun` for the investigation and PR)**:
  - Added cross-platform `id_token_email` ownership verification across Linux, macOS, Windows, and WSL2 credential vaults so mismatched credentials never overwrite another account's vault slot or pollute quota records (with graceful fallback for opaque non-JSON tokens).
  - Added `accounts.completeAdd` after in-place sign-in to set the `pendingSwitch` guard and trigger a clean relaunch when the account changes or tokens rotate (clearing stale `language_server` `TokenSource` instances, degrading cleanly to `manualRestartRequired` when relaunch is unavailable, and skipping relaunch on cancelled sign-ins).

### v2.14.1
- **Fixed Overview Task Progress showing Complete while subagents or background tasks are running**: Keeps yielded main turns active when child subagents or non-daemon background tasks (`notFullyIdle`) are still running, adds dedicated `Subagent running` and `Waiting for background tasks` phases (without flagging long-running daemon servers), matches `SYSTEM_MESSAGE` wakeup turns inside the active turn, and aligns unread badge and auto-switch checks.
- **Expanded Swarm panel localization**: Added missing empty-pane guidance, Hive legends, dynamic member/post/frame counts, task completion states, GIF export progress, and dynamic tooltip translations while preserving the `Swarm` entry label and post bodies.

### v2.14.0
- **Windows Antigravity + WSL2 backend support (#21, thanks `@Hopeless` for the design and testing)**:
  - Detects WSL2 and resolves Windows `%APPDATA%\Antigravity\DevToolsActivePort`; connects directly in Mirrored mode and falls back to a Windows `node.exe` / `agy-node.exe` TCP-over-stdio bridge in default NAT mode.
  - Adds `vault.probe()` with explicit error reporting; pairs atomic `0600` WSL2 token/scope files with isolated Windows Credential Manager backup slots (`agy-powertools:wsl:<distro>:account:<id>`).
  - Delegates `.lnk` maintenance and `Antigravity.exe` relaunch to Windows `powershell.exe` from WSL2, falls back to `manualRestartRequired` if relaunch fails after switching, and cleans up dead-PID runtime JSON files on startup.

### v2.13.9
- **Windows LAN NAS / SMB share support for file context menu**: Validates literal IPs or resolves hostnames via `dns.lookup` before touching SMB, allowing access only when every resolved IP is non-global (LAN IPs, NetBIOS names, split-DNS internal domains, Tailscale/VPN private IPs, `*.localhost`, and `wsl$`) while continuing to block public hosts; fixes quoting for UNC paths with spaces in `explorer.exe /select`.

### v2.13.8
- Mounted the composer quota halo directly on `.surface-composer-card` so it no longer outlines project/branch bars on New Chat.
- Added `Quota halo window` selector (`Auto (lower)`, `Weekly limit`, or `5-hour limit`).
- Fixed Markdown formatting in `Settings -> About -> Release notes`.

### v2.13.7
- Added opt-in Overview quota display and composer quota halo (#18), and made Overview `Task progress` and `Quota` collapsible.
- Added incremental checkpoint calibration for multi-device weekly quota estimates (#19).
- Removed Windows hidden PowerShell taskbar flashing calls to prevent AV false positives, and disabled the unused legacy `hooks.json` hook (#20).
- Added translations for sidebar project menus, permission approval dialogs, `Thought for Xs`, and `Step X of Y`.

<details>
<summary>View earlier releases (v2.10.0 - v2.13.6)</summary>

- **v2.13.6**: Streamlined Overview Task Progress with integrated live phase header, connected timeline, per-step durations, live timer, and Orchestrator tooltip translation.
- **v2.13.5**: Added opt-in User Message Bubble Tint, tightened Requests table columns, fixed `#` paths in `file://` links, and expanded 2.34.0 translations.
- **v2.13.4**: Defaulted Overview to Current weekly quota (#12), added OpenSSH remote window telemetry (#14), per-account quota isolation and filtering (#9, #11), attach files/images from context menu, Swarm iframe localization (#10), and split-pane/edit/polling fixes (#15).
- **v2.13.3**: Full-history branching for conversations with subagents, macOS native launcher icon and Dock guide (#7, #8), and 2.34.0 menu translations.
- **v2.13.2**: Cache hit rate metrics and short-interval cache anomaly detection (#6), Traditional Chinese (`zh-TW`), Orchestrator updates, and dynamic Claude pricing parsing.
- **v2.13.1**: Subagent context & telemetry, live execution phases in Task Progress, Today Overview range, and Aux Pane fallback updater.
- **v2.13.0**: Antigravity 2.34.0 compatibility, opt-in multi-account switching, opt-in no-TUN application proxy, inline edit suspension, and packaged README badge fix (#5).
- **v2.12.0 - v2.12.10**: In-app verified updater, component caching, inline message editing, taskbar unread badges, split context/speed popovers, file context menu (#2), sidebar project limits, and stability fixes (#1, #3, #4).
- **v2.10.0 - v2.11.0**: Antigravity 2.32.x support, paired token/cost donuts, and master switch.

</details>

---

## License & Links

- **License**: [MIT License](LICENSE) (custom date-range calendar adapted from HextaUI using `react-day-picker` and `date-fns`; see [lib/vendor/NOTICE.txt](lib/vendor/NOTICE.txt))
- **Issues**: [GitHub Issues](https://github.com/WhiteBr1ck/agy-powertools/issues) (please include OS, Antigravity version, and plugin version)
- **Community**: [LINUX DO](https://linux.do/)
