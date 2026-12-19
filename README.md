<div align="center">
  <img src="assets/logo.svg" width="72" height="72" alt="Agy Powertools Logo" />
  <h1>Agy Powertools</h1>
  <p><strong>Antigravity 2.0 高健壮性原生增强插件</strong></p>
  <p>上下文与速度统计、本地用量与请求看板、紧凑排版与阶段汇报、会话分支与消息编辑、文件右键实用项、SSH 与 WSL2 支持</p>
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
    <strong>简体中文</strong> |
    <a href="README_EN.md">English</a>
  </p>
  <p>
    <a href="#抗升级健壮性设计">抗升级设计</a> |
    <a href="#主要功能">主要功能</a> |
    <a href="#安装与卸载">安装与卸载</a> |
    <a href="#配置说明">配置说明</a> |
    <a href="#更新日志">更新日志</a>
  </p>
</div>

<p align="center">
  <img src="docs/images/hero-workspace.png" alt="Agy Powertools 使用界面" width="100%" />
</p>

> 通过本机调试接口挂载在 Antigravity 2.0 内部，只读解析本地 SQLite 和 JSONL 会话记录，不修改客户端安装文件，也不篡改客户端原生界面文本。内置零硬依赖自愈回退组件与跨平台冷启动修复机制，即使 Antigravity 客户端升级混淆、重构路由或覆盖快捷方式，核心功能依然可持续运行。

---

## 抗升级健壮性设计

- **零硬依赖 UI 与协议回退**：当 Antigravity 版本更新导致内部压缩符号（Popover、Select、Button、Switch、Toast、Protobuf/Lexical 辅助函数）改名或签名变化时，不再抛出兼容性异常中断启动，而是自动按组件组原子切换至自带的 React + CSS 变量回退实现。
- **路由与多级 DOM 锚点自适应**：动态发现 TanStack Router 父级布局路由；即使客户端彻底重构路由表导致 `/powertools` 无法注册，点击侧栏或标题栏入口也会自动以独立全屏面板模式（Standalone Overlay）打开完整看板。侧栏导航、输入框圆环、消息编辑按钮、回复工具栏与会话右键菜单均具备多级 DOM 选择器兜底。
- **全平台冷启动自动修复**：客户端覆盖更新常会清空快捷方式的 `--remote-debugging-port=0` 参数。伴生进程在 Windows、macOS、Linux 与 WSL2 本地桌面环境下会自动修复常用快捷方式并在冷启动时带参重启一次（内置会话去重、120 秒冷却、连续 2 次熔断与新装宽限期保护，可在设置中随时关闭）。
- **只读容错数据解析**：Protobuf 解码器自动跳过未知字段、Wire Type 3/4 分组与尾部截断字节；SQLite 读取按表独立容错并在表结构变更时无缝回退至 JSONL 会话日志。
- **克制无侵入边界**：Powertools 自身面板固定使用简体中文，不扫描或改写客户端原生 DOM 文本、不接管系统钥匙串凭据，大幅降低客户端升级引发的界面冲突概率。

---

## 主要功能

1. **上下文与速度统计**：在输入框旁查看上下文窗口占用（含缓存复用、压缩次数和 Orchestrator 规划/执行分模型进度）以及生成速度（`tok/s`、首字延迟、模型/工具耗时和本会话参考费用），支持子智能体统计。
2. **本地用量与请求看板**：左侧栏新增 `Powertools` 页面，合并统计桌面端与 `agy` CLI 用量，包含用量概览（热力图、模型分布、参考费用）、请求记录、短间隔缓存异常标红、报错一键复制、配额估算和官方参考单价拉取。
3. **紧凑排版与阶段汇报**：保留客户端字号，收紧正文行高和段落间距；Agent 连续调用工具时先简要汇报进度，整轮完成后自动折进顶部用时栏。
4. **会话分支与消息编辑**：可从任意历史回答或会话菜单分支出新会话（完整保留历史，支持含子智能体的会话）；点击已发消息旁的编辑按钮可直接在原位置修改重发。
5. **文件右键与其他实用项**：右键消息中的文件链接或右侧文件树可引用到输入框、打开、定位文件夹、复制文件或复制路径（Windows 支持局域网 NAS 共享路径）；右侧概览支持可折叠的任务进度与当前额度，另提供窗口标题未读数、可选输入框额度边框和用户气泡底色。
6. **SSH 远程与 WSL2 支持**：桌面端连 `SSH` 远端窗口时直接读取远端会话与用量统计，不需要在服务器装插件；Windows Antigravity 开启内置 WSL2 模式时，自动处理跨系统 CDP 连接（兼容 NAT 和 Mirrored）与冷启动带参重启。

---

## 安装与卸载

> 环境要求：先安装并启动过一次 Antigravity。优先使用本机 Node.js `>= 22.13`，没有时自动使用客户端自带的 `agy-node`，无需 `npm install` 或管理员权限。

### 方式一：发给 Agent 自动安装（推荐）

把下面这段话直接发给 Antigravity 或其他可执行本地命令的 Agent：

> 请帮我安装 Agy Powertools：https://github.com/Mr47hsy/agy-powertools 。先阅读 README 和 docs/INSTALL_AGENT.md，使用项目提供的统一安装器，优先使用已有 Node.js 或 Antigravity 自带运行环境。保留其他插件、账户设置和聊天记录，不要强制退出当前客户端。安装后核对版本并告诉我结果；需要重启时最后提醒我。

详细步骤见 [Agent 安装指南](docs/INSTALL_AGENT.md)。

### 方式二：命令行安装

从 [Releases](https://github.com/Mr47hsy/agy-powertools/releases) 下载最新 ZIP 解压（或克隆本仓库），在项目目录运行：

```powershell
# Windows (PowerShell)
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

```sh
# macOS / Linux / WSL2
sh ./install.sh
```

覆盖安装会保留已有设置，不会强制关闭客户端。完成当前任务后重启 Antigravity，左侧栏出现 **Powertools** 即可使用。正常打开未带调试端口的 Antigravity 时（例如客户端更新覆盖快捷方式后首次启动），插件会自动修复快捷方式并带参数重启一次生效（内置防死循环保护，亦可在设置或右侧「插件 -> Powertools」关闭自动重启）。

### 发布新版本、应用内更新与卸载

- **GitHub Releases 自动构建**：推送 `v*` 标签（如 `git tag v2.17.0 && git push origin v2.17.0`）或在 GitHub Actions 手动触发 `Release` 工作流，即可自动运行测试并发布 `.bundle.gz`、`.sha256` 与 `.zip` 安装包。
- **应用内更新**：打开 **Powertools -> 设置 -> 关于 -> 检查更新**，点击 **立即更新** 自动完成 SHA-256 校验与热更新替换，启动失败会自动回滚旧版。
- **卸载**：运行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1`（Windows）或 `sh ./uninstall.sh`（macOS / Linux / WSL2）。末尾加 `--keep-settings` 可保留个人配置。卸载不会影响原有聊天记录、账号和其他插件。

---

## 配置说明

所有选项都在 **Powertools -> 设置** 里实时生效并自动保存（底部支持恢复默认设置）。

<details>
<summary><strong>展开查看全部设置项、环境变量与数据目录</strong></summary>

### 界面与显示

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| 启用 Powertools | 开启 | 插件总开关；关闭后暂停所有界面增强，保留已保存设置 |
| 紧凑排版 | 开启 | 收紧行高至 `1.4`、段落间距与工具行高，字号跟随客户端设置 |
| 用户消息气泡着色 | 关闭 | 为用户发出的消息添加底色和细边框，支持强调色、5 套预设、自定义颜色与 10%-100% 混合强度滑条 |
| 始终显示会话目录 | 开启 | 在多轮对话左侧常驻显示轮次跳转目录 |
| 切换会话时保持概览 | 开启 | 切换会话时保持右侧概览面板的展开状态 |
| 任务栏未读提醒 | 开启 | 后台对话完成时在窗口和任务栏标题前显示 `(N)` 未读数，切回后消除 |
| 冷启动自动带参重启 | 开启 | 客户端未带调试端口启动时（如升级覆盖快捷方式后），自动修复快捷方式并带参重启一次（仅本地窗口） |

### 统计与进度

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| 概览默认时间范围 | `本轮周限额内用量` | 可选本轮周限额内用量、今天、24 小时、昨天、本周、本月、30 天或全部时间 |
| 费用估算口径 | `正式标准价（推荐）` | 可选正式标准价或 API 首发优惠价计算参考费用 |
| 上下文圆环 | 开启 | 在输入框旁显示上下文占用圆环、缓存复用和 Orchestrator 分模型拆解 |
| 速度与统计 | 开启 | 显示生成速度码表，点击查看会话统计与参考费用 |
| 任务进度 | 开启 | 在右侧概览显示可折叠的任务清单、运行阶段与步骤耗时 |
| 概览显示账号额度 | 关闭 | 在右侧概览底部以可折叠区块显示各模型组的 5 小时和周剩余额度 |
| 输入框额度光环 | 关闭 | 沿输入框外框顺时针显示当前所选模型的剩余额度（绿 / 琥珀 / 红） |
| 光环额度周期 | `自动（较低项）` | 开启光环后可选 `自动（较低项）`、`周限额` 或 `5 小时限额` |
| 子智能体上下文与统计 | 开启 | 在概览子智能体列表、子智能体输入框和主会话浮窗显示子智能体统计 |
| 每轮用时 / 点击展开工具 | 开启 | 在已完成回复顶部显示总耗时，点击展开工具调用与阶段汇报 |
| 每轮底栏统计 | 关闭 | 在已完成回复底部显示当轮模型、缓存命中率、输入/输出 Token 和预估费用，悬停查看完整明细 |

### 会话增强与右键实用项

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| 阶段汇报 | 开启 | 工作时汇报当前进展，整轮完成后收进顶部用时栏 |
| 分支会话 / 消息编辑 / 文件右键 | 开启 | 原生会话分支、原位消息编辑和本地 / NAS / 文件树右键菜单（含「打开方式 >」本机应用与 `#L:C` 跳转） |
| 识别粘贴的 SSH 命令 | 开启 | 在「新建项目 -> SSH Host」粘贴 `ssh -p 端口 用户@主机` 时自动填入 `用户@主机:端口`（自动忽略密码） |

### 环境变量与文件路径

| 名称 / 路径 | 说明 |
| --- | --- |
| `ANTIGRAVITY_USER_DATA_DIR` | 使用独立客户端配置目录时指定自定义用户数据目录 |
| `ANTIGRAVITY_CLI_DATA_DIR` | 自定义 `agy` CLI 数据目录路径（默认自动合并 `~/.gemini/antigravity-cli`） |
| `ANTIGRAVITY_CDP_PORT_FILE` | 显式指定 `DevToolsActivePort` 绝对路径（兼容 `AGY_BROWSER_ACTIVE_PORT_FILE`） |
| `~/.gemini/config/plugins/agy-powertools/` | 插件程序与运行脚本安装目录 |
| `~/.gemini/antigravity/plugin_data/agy-powertools/` | 个人设置、配额采样和参考单价缓存目录 |

</details>

---

## 更新日志

### v2.16.16
- **Antigravity 2.42.0 全面兼容加固（官方原生中文界面、Helium 与无 `4` 元素模型名、macOS/Linux 启动程序）**：
  - **适配 Antigravity 2.42.0 官方原生多语言界面文案**：扩展 `WORKED_RE` / `UPDATES_RE` 识别官方中文耗时栏（`处理用时` / `已工作` 及无空格进度计数如 `3条更新`）；新增 `findResponseActionRow()` 通过多语言 `aria-label`、React Fiber 图标属性（`thumb_down` / `thumb_up` / `content_copy`）及单按钮悬浮提示包装拆包定位回答底栏，确保开启客户端原生中文界面后会话分支、单轮统计、最终回答复制、侧栏右键与消息原位编辑重发均稳定生效。
  - **适配全新 `Gemini Helium` 模型与无 `4` 元素模型显示名（`Gemini Neon / Carbon / Hydrogen / Argon`）**：内置 `gemini-helium`（`$1.50 / $0.075 / $7.50`）基准单价并在 `estimateCost()` 中支持 `gemini-<element>` 与 `gemini-4-<element>` 双向回退及最长前缀匹配；在 `modelIdentity()` 与 `shortModelName()` 中统一无 `4` 模型标识，保证升级前后看板分布、短间隔缓存异常标红与 Orchestrator 分模型上下文进度条连续不割裂；加固 AI Studio 单行 HTML 单元格缓存存储费剥离与非对话模型过滤。
  - **macOS `Antigravity Helper.app` 嵌套包过滤、Linux `antigravity-app` 适配与 SSH 远端轮询保护**：修复 macOS 从 Electron Helper 子进程反推主程序时可能命中 `Contents/Frameworks/Antigravity Helper.app` 的边界问题；支持 Antigravity 2.42.0 Linux `antigravity-app` 主程序与 `antigravity-app.desktop`；在纯 SSH 远端宿主环境中跳过本机桌面 CDP 端口轮询。

### v2.16.15
- **Antigravity 2.41.2 兼容加固与 Google AI Studio 新版官方价格表适配**：
  - **修复「重新拉取官方参考单价」报错（官方页面改为 HTML/管道表格）**：更新 `lib/pricing.mjs` 中的 `parseOfficialPricing()`，在保留旧版 `Standard` 标签块兼容的同时，新增对 Google AI Studio 新版 `{#gemini-...}` 标题 + HTML `<table>` / Markdown 管道表格的解析，并自动剔除按小时计费的缓存存储费（`storage price` / `per hour`）干扰。
  - **本机回环 HTTP 直连绕过环境代理 & CDP 页面组件 512KB 分块读取**：在 `lib/native-cache.mjs` 与 `lib/native-host.mjs` 中为本机 `127.0.0.1` 请求启用 `agent: false` 直连回退，防止开启 Clash / Surge 等系统或环境变量代理（未配置 `NO_PROXY=127.0.0.1`）时劫持 `2.40+ / 2.41.2` 的本机 HTTP 调试接口；页面上下文兜底拉取 `/main.js` 超过 512KB 时自动分块传输，彻底规避大体积前端包在 WSL2 / SSH / 本机下触发 WebSocket 单帧负载上限。
  - **长对话 Detached DOM 耗时节点释放 & 版本号比较防 `null` 隐式转换**：在 `mount()` 中自动回收已卸载轮次的 `changedLabels` DOM 引用，防止长会话虚拟滚动下内存累积；修复 `compareVersions(...) >= 0` 在遇到非标准版本字符串返回 `null` 时被 JS 隐式转换为 `true` 的边界问题。

### v2.16.14
- **Antigravity 2.41.0 / 2.41.1 全面兼容加固与侧边对话 / 子智能体标签页隔离**：
  - **`CompactTooltip` 有序回退匹配与多语种 `Worked for` 标签识别**：将 `Sy` 悬浮提示绑定拆分为按优先级依次匹配的独立断言（优先 `CompactTooltipBaseUi`，其次 `CompactTooltip`），避免新旧组件共存时发生多匹配冲突；扩展 `WORKED_RE` / `UPDATES_RE` 支持 Antigravity 2.41+ 原生多语言界面下的耗时与进度条数折叠识别。
  - **侧边问答（Side Question）与子智能体标签页对话隔离及底栏统计**：新增 `SIDE_CONV_TAB_SEL`、`sideConversationId()` 与边界限定版 `composerCascadeId(el, boundary)`，修复打开侧边对话或子智能体标签页时误匹配主对话轮次数据的问题，并支持独立拉取和展示侧边对话的每轮底栏 Token/费用与耗时统计。
  - **SSH 远端看板并发请求合并 & WSL2「打开所在文件夹」资源管理器定位**：在 `lib/ssh-remote.mjs` 合并并发 `dashboard` RPC 请求并预留 23s 超时预算；在 WSL2 模式下执行「打开所在文件夹」时通过 Windows 系统挂载区的 `explorer.exe /select,` 直接定位选中文件。

### v2.16.13
- **Antigravity 2.40.1 稳定性加固与 2.41.x 前瞻兼容**：
  - **macOS 桌面环境防误判与带参重启排空保护**：新增 `hasMacDesktopAncestor()` 识别本机 `Antigravity.app` 祖先进程，避免 macOS 桌面会话继承 `SSH_*` 环境变量时误判为 SSH 远端模式；加固 macOS 自动重启脚本的 `bundle_alive` 进程排空校验，确保旧实例完全退出后再通过 `open -n -a --args --remote-debugging-port=0` 拉起新实例。
  - **长时运行窗口 CDP 闭包桥接防超时与防重注入保护**：为 `Debugger.enable` 显式传入 `{ maxScriptsCacheSize: 1 }` 并放宽 `Debugger.enable` / `Debugger.setBreakpoint` / `Runtime.getProperties` 的 CDP 超时至 15 秒，避免长时运行窗口回放海量脚本事件导致连接超时；当页面存在 `__agyCompatibilityError` 时停止 4 秒轮询重复重注入，避免内存膨胀。
  - **窄屏/分屏切换会话防概览浮层遮挡**：开启「切换会话保持概览展开」时，仅在宽屏停靠（docked）模式下自动延续展开状态，不再在窄屏或分屏窗口中自动弹出浮动 `overlay` / `dropdown` 遮挡对话，并在切回宽屏时保留原有停靠意图。
  - **前瞻适配 Antigravity 2.41.0+ `CompactTooltip` 组件重命名**：`Sy` 悬浮提示绑定同时匹配 `CompactTooltipBaseUi`（`<= 2.40.1`）与 `CompactTooltip`（`2.41.0+`）。

### v2.16.12
- **适配 Antigravity 2.38 - 2.40 新版界面布局与排版对齐**：
  - **左侧栏入口防并排错位与像素对齐**：新增 `resolveSidebarNavTarget()` 自动跳过新版「插件（Plugins）」按钮外层的横向 `flex-row` 包裹容器（`group/plugin-row`）与占位节点，确保 `Powertools` 始终独立成行排在下方；`Sidebar` 组件实时测量相邻原生导航项的内边距、图标宽高、图文间距与行高，实现像素级对齐。
  - **右侧概览面板滚动容器挂载**：新增 `resolveOverviewHost()` 将「任务进度」与「当前额度」精准挂载至概览面板内部滚动区，兼容停靠与窄屏浮层模式并保持顶部工具栏吸顶。
  - **窄屏会话目录保活与细节优化**：适配新版 `.invisible` 原生轮次大纲常驻显示与关闭概览时的备用大纲渲染；补充输入框额度光环浅色底轨；将侧栏菜单分支项标注为 `分支会话 (Powertools)` 以区分客户端原生 `Fork`；同步升级 `/powertools` 管理页 `880px` 版心与圆角胶囊标签栏。

### v2.16.11
- **适配 Antigravity 2.40.0 本机 HTTP 窗口发现与组件加载**：
  - Antigravity `2.40.0` 将本机渲染窗口协议从 `https://127.0.0.1:<port>` 切换为 `http://127.0.0.1:<port>`；在 `lib/native-cache.mjs` 与 `lib/native-host.mjs` 新增统一回环地址校验 `isLoopbackHubUrl`，同时兼容 `2.40.0+` 的本机动态端口 `http:` 与旧版 `https:`，并将页面兜底脚本请求锁定至当前探测源（`same-origin`、`redirect: 'error'`）。
  - 优化右侧辅助面板（Aux Pane）状态提示：区分「未开启调试端口」与「调试端口已就绪、正在等待主窗口接入」，避免窗口未匹配时误报调试端口未开启。

### v2.16.10
- **全面适配 Antigravity 2.39.0 闭包打包架构并阻断 Protobuf 降级崩溃**：
  - 新增 `lib/native-scope-bridge.mjs` 闭包作用域桥接与跳板钩子（`__agyScopeExports` / `__agyScopeHooks`），兼容 2.39.0 Closure-Compiler IIFE 局部作用域下全部原生组件、Protobuf Schema 与函数声明扫描（缓存版本升级至 `format: 2`）。
  - 在 `lib/native-client.js` 新增 `canConfigureCascadeProto()` 防御性校验：当未来客户端更新导致 Protobuf 绑定降级时，自动跳过 `cascadeConfig` 注入而绝不构造无 `$typeName` 的普通对象，彻底杜绝 `Cannot use field exa.cortex_pb.PromptSectionCustomizationConfig.remove_prompt_sections with message undefined` 发送失败报错。
  - 适配 2.39.0 账号额度服务迁移：自动回退调用 `core.cloudCodeService.retrieveUserQuotaSummary(boolean)` 与 Redux `modelQuotaApi` 缓存，同时保持对 2.35.x 旧接口的兼容。

### v2.16.9
- **在伴生辅助面板（Aux Pane）补齐「启用 Powertools」总开关**：即使关闭插件卸载了主界面侧栏入口，也可直接在右侧插件 -> Powertools 面板中一键重新开启并实时同步所有窗口。

### v2.16.8
- **精简闭环功能边界**：移除多语言选择框与翻译模块（Powertools 面板固定为简体中文），移除多账号切换与系统钥匙串凭据接管逻辑（仅保留当前登录账号的 5 小时 / 周额度展示与配额估算），确保所有配置项与核心 6 大功能模块严格闭环。

### v2.16.7
- **修复 Antigravity 2.35.2 组件匹配与浮窗定位回归**：兼容 React `forwardRef` / `memo` 组件对象识别，采用双遍精确优先匹配避免误抓内部辅助函数，重构备用 Popover / Select 同步触发器坐标计算与纯内联 SVG 备用图标，彻底解决符号乱码与统计浮窗点击无响应问题。

### v2.16.6
- **修复侧栏运行中会话开启流光后无法点击的问题**：移除覆盖原生侧栏行子元素 `position` 的样式规则，恢复整行 `<a href>` 链接及悬停操作按钮的正常点击。
- **优化侧栏底部流光层级与边缘渐隐**：将 `pointer-events: none` 的流光层提升至悬停操作栏上方（`z-index: 20`），消除右侧图标背景方块对光晕的硬切遮挡；新增左右两端渐隐遮罩（`.agy-sb-fade`），让流光进入与离开底边时平滑过渡。

### v2.16.5
- **修复统计偏差与历史记录丢失（#63）**：
  - `lib/quota.mjs` 拦截归零或回退扫描写入脏检查点，估算分段跳过回退区间并保留已测进度。
  - `lib/dashboard.mjs` 按请求所属配额池（Gemini / Claude / Argon）独立匹配各自周重置周期的上下界，避免多池重置时间不同导致跨周期多算。
  - `lib/analytics.mjs` 新增按数据目录隔离的原子请求归档（保留 90 天、最多 20,000 条），清理旧会话 `.db` 后周统计不再断崖下跌。
- **界面精简与原生设置补翻**：
  - 移除输入框上下文窗口圆环、子智能体圆环与速度统计触发按钮上的冗余悬浮提示（保留 `aria-label`），展开弹窗时不再遮挡内容。
  - 精简概览「费用」卡片与模型表头：移除长悬浮提示、估算口径副标题与表头虚线，仅保留金额与单次均价。
  - 补齐 5 处 Antigravity 2.35.2 原生设置词条（`Search shortcuts...`、`Settings for conversations outside of projects`、`Hide breakdown`、`Notification settings`、`Automatic check for updates`）及繁体中文映射与输入框 `placeholder` 还原。
- **社区 PR 合并与优化**：
  - **本地字体与字重选择（PR #78，感谢 `@awei84`）**：采用单排原生下拉选择本机字体与字重，通过 OpenType `name` 表与内置映射自动显示中文字体名并支持中英文混合搜索；字重列表仅展示所选字体实际拥有的字重（默认或单字重字体自动灰显禁用），并隔离图标字体与终端。
  - **侧栏运行中底部流光与「进行中」置顶监控分组（PR #76，感谢 `@whitzard0421`）**：均默认关闭；流光采用纯 CSS 底部左向右柔光滑动与 1px 微光边线（零 WebGL 占用、遵循减少动态效果偏好），「进行中」分组复用原生侧栏排版。
  - **拖拽文件夹到侧栏新建项目（PR #73，感谢 `@niuanhua-ydy`）**：支持将本地文件夹直接拖放至侧栏创建项目，包含目录与符号链接校验及 SSH 远端窗口隔离。
  - **每轮回复底部统计（PR #65，感谢 `@wwwsideexiecom-boop`）**：默认关闭；开启后在回复底部及悬浮明细中显示模型、缓存命中率、输入输出 Token 与当前轮次估算费用。

### v2.16.4
- **修复 Windows 重启闪黑框与进程会话继承（#61）**：重启脚本改用 `ProcessStartInfo`（`UseShellExecute = $false`、`CreateNoWindow = $true`）拉起 `Antigravity.exe`，避免新实例继承 PowerShell 控制台会话。
- **修复 macOS 大体积 OAuth 凭据写入超限并避免密文进入命令行（#75）**：当 `/usr/bin/security -i` 的十六进制命令接近 4096 字节行缓冲上限时，改用 `/usr/bin/osascript -l JavaScript` 通过标准输入调用 `Security.framework`（`SecItemUpdate` / `SecItemAdd` 并配置 `/usr/bin/security` 访问控制列表），所有大小的凭据均不出现在 `argv` 中。
- **降低长会话轮询的解析与传输开销（#62）**：伴生进程按文件指纹（含 `task.md`）、完整执行态、费率与设置缓存解析结果，前端携带 `knownRev` 且状态未变化时直接返回 `{ unchanged: true, stateRev }`，运行中阶段计时改由前端按 `phaseStartedAtMs` 本地推进。
- **修复 macOS 冷启动自动重启冷却残留与并发竞态（#64）**：调试端口与代理就绪后清空冷却时间戳并增加代理启动重试；统一冷启动代理探测与缺失调试端口两条路径的协调锁，避免同时调度两次重启。
- **修复原位编辑快捷键与状态恢复问题（#70）**：尊重宿主 `sendWithModEnter` 偏好（开启组合键发送时放行普通 Enter 换行，支持 `Cmd/Ctrl+Enter` 提交），优化编辑横幅样式，外部窗口启动会话时归位输入框并恢复编辑前草稿及附件。
- **消除切换会话时备用目录浮层闪烁（#74）**：切换会话后为原生 `conversation-navigator` 挂载留出 220 ms 宽限期，原生目录出现后不再闪烁显示 `.pt-outline`。
- **支持自定义汉化词典、补全 2.35 命令说明并按系统语言初始化（#68、#69）**：支持读取 `plugin_data/agy-powertools/custom-i18n.json` 补充未覆盖词条，补齐 2.35 新增的 10 个斜杠命令说明；首次启动按操作系统语言（兼容 BCP-47 与 POSIX 下划线格式）选择默认界面语言，重置设置通过后端 `settings.reset` 保持系统默认语言。
- **社区 PR 合并**：
  - **SSH 远端窗口早期启动恢复（PR #67，关闭 #66，感谢 `@qimengdunjia`）**：容忍早期启动时 `service()` 尚未挂载并在配置变更后重跑 `applyOptions()`。
  - **合并 Antigravity CLI 统计与 Argon 独立额度池（PR #71，感谢 `@zhangyu-ch`）**：自动合并 `~/.gemini/antigravity-cli/conversations/*.db` 至看板统计，自愈旧配额检查点并分离 `argon` 额度池。
  - **管理页顶栏与筛选栏滚动吸顶（PR #72，感谢 `@niuanhua-ydy`）**：为 Powertools 管理页顶栏与筛选栏增加滚动吸顶与分隔线。

### v2.16.3
- **修复 Windows 免 TUN 代理重启被杀软拦截（#53）**：移除 `-EncodedCommand`、`ShellWindows` DCOM、`CreateProcessW` 与 `.vbs`，改为使用普通 `-File` 脚本在插件数据目录内生成临时 `.lnk` 并通过 `explorer.exe` 拉起（执行后自动删除 `.lnk`、`.ack` 与 `.ps1`），避免 Windows Defender AMSI 与火绒拦截；启用代理时校验新进程命令行包含 `--proxy-server=`。
- **修复多账号切换后重复弹出条款确认框（#59）**：记录已完成登录条款确认的账号及其 `isGcpTos` 状态，切号重启在旧进程退出后、新进程启动前原子同步 `app_storage.json` 的 `agy.onboarding.lastLoginUsername` 与 `agy.onboarding.lastLoginIsGcpTos`（首次新增账号仍保留条款确认）。
- **新增自动检查更新、轻量提醒与可选空闲热更新（#45）**：在「关于」区块增加「启动时自动检查更新」（默认开启，每 12 小时检查一次并在 Antigravity 客户端升级时检查已适配更新）与「空闲时自动热更新」（默认关闭，仅同大版本且会话空闲时执行）；发现新版本时在侧栏 `Powertools` 显示「新版」徽标（跟随客户端强调色，点击直达设置页更新区）、标题栏快捷入口显示状态点，并在右下角弹出原生样式提示卡。
- **补全原生 Skills 与 Customizations 界面汉化（#60）**：补充 Antigravity 2.35.1 中 Skills、Customizations、市场与 MCP 管理界面的未翻译英文词条及繁体中文映射。

### v2.16.2
- **修复长对话周期性卡顿与 Windows 输入法闪烁（#51）**：输入框圆环与轮询状态改用原始值签名去重，历史已完成回复改为 O(1) 索引值校验，补充滚动防抖与空闲态 6 秒轮询退避。
- **修复重启后首个会话原位编辑消息未回退（#58）**：在原位编辑容器上增加捕获阶段 `Enter` 与发送按钮拦截，直接回退、归位输入框并重发。
- **修复界面汉化误翻代码与 Diff 视图（#55）**：汉化排除列表补充 Monaco 编辑器、Diff 视图与代码块容器。
- **修复 SSH 远端窗口多账号显示问题（#57）**：SSH 窗口隔离本地多账号列表、恢复原生设置入口并跳过本地同步；本地窗口优先匹配实时登录邮箱。
- **添加账号支持复制 Google 登录链接（#56）**：登录期间在弹窗内展示原始 OAuth 链接，支持复制与取消登录。
- **冷重启与自动切号边界加固（PR #52，感谢 `@Hi-Jiajun`）**：POSIX 重启残留进程升级 `SIGKILL` 清理并解析 Linux 软链真实路径；未开插件代理时保留用户系统代理环境变量；修正切号状态锁重置与顺延切号分组保留。

### v2.16.1
- **免 TUN 代理冷启动自动重启**：伴生进程启动时检测已配置但未生效的独立代理，端口可达时自动带代理参数重启一次（内置冷却与熔断保护），并在辅助面板提供手动重启按钮。
- **修复 SSH 概览页默认筛选为 0（#49）**：SSH 远端模式不套用本地账号筛选；本地账号无归属记录时回退为全部账号。
- **回复复制按钮仅复制最终回答（#50）**：拦截回复底部复制按钮，过滤中间阶段汇报与工具摘要，仅复制最终回答正文。
- **`/compact` 压缩后即时显示占比估算（#48）**：检测到已完成的 `CHECKPOINT` 节点后估算压缩占比并在圆环与详情浮窗显示，下次请求后校准。
- **多账号自动切号守卫增强（PR #42，感谢 `@Hi-Jiajun`）**：补充模型兼容性校验、跨标签页运行中任务检测、交互式倒计时横幅以及周限额已激活账号优先排序。

### v2.16.0
- **任务进度 3D 粒子球与界面整理**：右侧任务进度换用 128 粒子单色 3D 粒子球；「价格」页精简为「正式标准价 / 含 API 优惠」双口径（PR #39）；移除子智能体 32 条统计上限（PR #41）；Tooltip 改为跟随主题的自定义浮层（PR #43）；支持聊天图片右键引用/复制/保存（#40）。
- **更新包精简与代理下载**：打包排除 `docs/images/`，热更新压缩包由 4.97 MB 降至约 540 KB；支持通过 HTTP/SOCKS5 代理检查与下载更新（#44），修复升级后「更新完成」状态残留（#47）。

### v2.15.5
- **macOS 告别双 `.app` 图标，改为冷启动自动重启启用**：
  - 不再创建冗余的 `~/Applications/Antigravity (Powertools).app`（老用户升级或覆盖安装时自动清理旧启动器），全程直接使用原版 `/Applications/Antigravity.app`。
  - 正常打开原版 Antigravity 时若未检测到调试端口，自动带 `--remote-debugging-port=0` 优雅退出并重启一次（移除 `osascript` 避免系统自动化权限弹窗；内置同会话防重、120 秒冷却与连续 2 次失败熔断保护）。
  - 在 **Powertools -> 设置**（仅 macOS 显示）以及右侧原生 **插件 -> Powertools** 面板均提供「冷启动自动重启启用（macOS）」开关与手动「立即重启启用」按钮，随时可切回手动重启。

### v2.15.4
- **修复长对话触屏拖动卡顿与 Windows 输入法悬浮栏闪烁（#37）**：给 `<html>` 样式变量加脏检查避免整页重算，给 `renderRoot` 加渲染签名跳过未变化的历史轮次重渲染，对已完成历史回复走 `WeakMap` O(1) 缓存并缓存输入框 flex 父节点；监听跳过 `[contenteditable]` 与 `[data-markdown-root]` 并在触屏拖动与输入法组合期间自动延迟挂载，同步优化 `native-i18n.js` 流式 `characterData` 过滤与节流清理。
- **修复流式请求速度计算偏差（#36）**：正常流式输出（`streamingMs >= 500ms` 且 `outputTokens >= 20`）改为按纯流式输出速度计算，避免长首字延迟（TTFT）把真实生成速度拉低；短尾缓冲响应仍自动回退端到端总耗时防虚高，并在请求表「速度 / 延迟」列补齐悬停拆解。
- **概览首屏加速与等高微光骨架屏**：解耦本地 SQLite 看板读取与远程额度接口，不再因远程网络等待卡住首屏；首次冷打开概览与事件表时以等高微光骨架屏替代假 `0` 与「暂无请求」。
- **标题栏快捷入口状态明细与首次提醒浮卡（#38，感谢 `@Hi-Jiajun`）**：低额度或代理待重启时，悬停顶栏图标以多行 Tooltip 展示具体原因，首次触发时弹出可关闭提醒浮卡（支持「我知道了」与「不再提醒 / 设置恢复」）。
- **SSH Host 弹窗支持粘贴连接命令（#33，感谢 `@wangbingnan136`）**：粘贴 `ssh -p 2222 user@host` 自动提取并填入 `user@host:2222`，自动丢弃附带密码，开关归并至「会话增强」。

### v2.15.3
- **修复 Windows 下含空格路径「打开所在文件夹」跳回「文档」的问题**：统一将 Windows 资源管理器 `reveal` 传参改为 `/select,"路径"` 搭配 `windowsVerbatimArguments: true`（同步修复右键「打开所在文件夹」和「打开方式 > 文件资源管理器」，并兼容盘符根目录直开），不影响 macOS 与 Linux。

### v2.15.2
- **新增「工作时输入框流光」（默认关闭，灵感来自 [border-beam-ios](https://github.com/ismnoiet/border-beam-ios)）**：
  - 基于圆角矩形 SDF 与周长弧长参数化的轻量 WebGL 着色器，Agent 工作时沿输入框边缘匀速平滑旋转彗星流光与柔和内泛光，结束时丝滑淡出并停止渲染（空闲零 CPU/GPU 占用，兼容减弱动态效果与无 WebGL 降级）。
  - 与「输入框额度光环」同时开启时自动交叉渐变接管：工作时额度光环完全隐去不打架，结束后流光淡出、额度环浮回。
  - 在 **Powertools -> 设置 -> 统计与进度** 开启后展开 6 套色板（`Gemini`、`极光`、`炫彩`、`霓虹`、`主题色`、`额度色`）及「试用预览」按钮，可随时在任意会话上即时试看效果与挑色板。

### v2.15.1
- **新增标题栏快捷概览浮窗（默认关闭，致谢 `@Hi-Jiajun` 在 #32 贡献的交互思路与顶栏挂载方案）**：在 **Powertools -> 设置 -> 统计与进度** 中开启「标题栏快捷概览」后，会在窗口右上角「更多操作」左侧显示快捷入口（带低额度/代理待重启小圆点），点击即可在当前会话上方直接复用完整 6 页签面板，无需切离对话。
- **「关于」区块精简重构**：将项目链接、`v2.15.1` 版本胶囊与版本检查收进同一个紧凑单行卡片，单个按钮原地完成检查、旋转加载、已是最新确认（零高度抖动）及安装更新全流程。

### v2.15.0
- **增强原生放大镜搜索支持全文检索（致谢 `@wangbingnan136` 在 #24 贡献的检索引擎）**：在顶部原生「会话」搜索框输入关键词时，直接于弹窗底部无缝呈现本地与 SSH 远端历史对话正文、代码块及终端命令匹配（支持 `全部 / 正文 / 代码与命令` 筛选、一键复制与点击直达对应轮次，空输入保持原版零改动）。
- **文件右键菜单新增「打开方式 >」动态子菜单（含 `#L:C` 行列号定位）**：自动探测本机已安装的代码编辑器、IDE 与终端（VS Code、Cursor、Windsurf、Visual Studio、JetBrains、Zed、Antigravity、Windows Terminal、Git Bash、WSL 等），无需在设置里额外配置；同时修复 Windows 盘符 `%3A` 编码 URI 解析失败的问题，并加固 `.cmd` 批处理字符拦截。
- **多账号额度刷新与展示准确性修复（#28，感谢 `@Hi-Jiajun`）**：引入单调请求序号防并发覆盖与 `.db/-wal` 增量事件缓存消除扫描卡顿，统一顶部卡片与列表实时数据源，过滤未消耗 `100%` 占位倒计时，非活跃账号过期估算改为 `≈` 区分并在周限额预警时并排提示。
- **界面细节修复与优化**：
  - 用户消息气泡着色新增 `10%-100%` 混合强度滑条（拉满即实色）并在高饱和度下自动适配文字对比度（#27）。
  - 修复 macOS 下概览「当前额度」`5h 100%` 折行问题（#25），并合并原生 `Worked for` 与插件「用时」消除重复折叠头及多段英文残留（#29）。
  - 将界面翻译中的「支线提问」统一调整为「侧边对话」。

### v2.14.3
- **适配 Antigravity 2.35.0**：更新原生弹出层内容组件（`JC`）绑定特征以兼容 2.35.0（同时保持向后兼容 2.34.0），恢复所有原生面板与浮窗挂载。
- **补全 2.35.0 界面汉化**：同步适配 2.35.0 中改为句首大写的设置项标题、新增说明文案及 `Load older messages`、`Delete Permanently`、`Return to Inbox` 等菜单项。

### v2.14.2
- **修复多账号「添加账号」热登录后未重启导致约 50 分钟回退旧账号并污染凭据槽的问题（#22、#23，感谢 `@Hi-Jiajun` 的根因排查与 PR）**：
  - 跨平台凭据库（Linux / macOS / Windows / WSL2）新增 `id_token_email` 归属校验，读写备份槽和同步额度前先核对邮箱，拦截跨号覆写与额度串号（对非 JSON 历史凭据自动降级兼容）。
  - 「添加账号」完成同步后新增 `accounts.completeAdd`，在检测到账号变更或令牌轮换时写入 `pendingSwitch` 防覆盖锁并触发受控重启以清除旧 `TokenSource`（重启不可用时优雅降级为手动重启提示，取消登录不触发重启）。

### v2.14.1
- **修复子智能体或后台任务运行中「任务进度」误显已完成的问题**：主会话挂起等待子智能体或非守护后台任务完成时保持运行状态，并细分为「子智能体运行中」和「等待后台任务完成」阶段（常驻守护进程仍正常结束）；同步支持同轮内 `SYSTEM_MESSAGE` 唤醒后的实时状态识别，以及未读角标与自动切号判定对齐。
- **补全 Swarm 面板汉化**：补充非会话页引导语、蜂巢图例、成员与动态计数、任务完成度、导出进度与动态 tooltip 翻译（保留主界面 `Swarm` 入口原文与正文保护）。

### v2.14.0
- **支持 Windows Antigravity + WSL2 后端模式（#21，感谢 `@Hopeless` 的方案设计与真机测试）**：
  - 自动识别 WSL2 并定位 Windows 侧 `%APPDATA%\Antigravity\DevToolsActivePort`；优先直连 `127.0.0.1`（兼容 Mirrored），默认 NAT 下自动通过 Windows `node.exe` / `agy-node.exe` 建立 TCP-over-stdio 桥接。
  - 新增 `vault.probe()` 探测并透出真实报错原因；WSL2 下活跃态成对读写 `0600` 凭据文件，备份槽位存入 Windows 凭据管理器并按 `agy-powertools:wsl:<distro>:account:<id>` 隔离。
  - WSL2 下委托 Windows `powershell.exe` 维护 `.lnk` 快捷方式与重启 `Antigravity.exe`；切号后若自动重启失败提示手动重启；sidecar 启动时自动清理已退出 PID 的旧运行态文件。

### v2.13.9
- **文件右键菜单支持 Windows 局域网 NAS / SMB 路径**：在触碰 SMB 前校验字面量 IP 或通过系统 `dns.lookup` 核验所有解析 IP 均为非公网地址（覆盖局域网 IP、NetBIOS 短名、内网域名、Tailscale / VPN 私网与 `*.localhost` / `wsl$`），同时继续拦截公网主机；修复含空格 UNC 路径在 `explorer.exe /select` 下的定位。

### v2.13.8
- 修复输入框额度光环在新建会话页套住顶部项目/分支栏的问题，改为只挂载在输入卡片上。
- 新增「光环额度周期」选项，支持在 `自动（较低项）`、`周限额` 和 `5 小时限额` 间切换。
- 修复设置页更新说明未解析 Markdown 格式的问题。

### v2.13.7
- 新增「概览显示账号额度」与「输入框额度光环」（#18，默认关闭），并将右侧「任务进度」与「当前额度」改为可折叠样式。
- 多设备混用周限额估算改为增量快照校准，剔除无本机请求的跨设备消耗（#19）。
- 移除 Windows 隐藏 PowerShell 任务栏闪烁调用，消除杀软误报，同时停用遗留 `hooks.json` 钩子（#20）。
- 补全侧栏项目右键菜单、权限审批弹窗以及 `Thought for Xs`、`Step X of Y` 等高频翻译。

<details>
<summary>查看早期版本（v2.10.0 - v2.13.6）</summary>

- **v2.13.6**：精简右侧「任务进度」面板（合并实时阶段、连接线时间轴、单步耗时与右对齐计时），补全 Orchestrator 说明翻译。
- **v2.13.5**：新增可选用户消息气泡着色，收窄请求表列宽，修复路径含 `#` 的文件链接无法打开的问题，补全 2.34.0 界面与弹窗翻译。
- **v2.13.4**：概览默认使用「本轮周限额内用量」（#12），支持 OpenSSH 远程窗口统计（#14），多账号额度隔离与按账号筛选（#9、#11），文件右键支持引用图片与文件，Swarm 面板汉化（#10），修复 `/btw` 分屏统计与瞬时超时误报（#15）。
- **v2.13.3**：支持含子智能体会话的完整分支，macOS 启动器复用原版图标与 Dock 替换指引（#7、#8），补全 2.34.0 菜单翻译。
- **v2.13.2**：概览与请求页新增缓存命中率与短间隔缓存异常标红（#6），新增繁體中文（`zh-TW`），适配 2.34.0 Orchestrator 与动态 Claude 定价解析。
- **v2.13.1**：新增子智能体上下文与统计、任务进度实时阶段提示、概览「今天」范围与辅助面板备用更新通道。
- **v2.13.0**：适配 Antigravity 2.34.0，新增多账号切换与免 TUN 独立代理，修复原位编辑切会话丢失与已安装插件页徽章变形（#5）。
- **v2.12.0 - v2.12.10**：应用内校验更新、组件声明缓存、原位消息编辑、任务栏未读数、上下文/速度双浮窗、本地文件右键菜单（#2）、项目默认会话数与多窗格修复（#1、#3、#4）。
- **v2.10.0 - v2.11.0**：适配 Antigravity 2.32.x 渲染器，重绘 Token 与费用双圆环及全局总开关。

</details>

---

## 协议与链接

- **开源协议**：[MIT License](LICENSE)（日期范围日历交互改编自 HextaUI，基于 `react-day-picker` 与 `date-fns`，许可见 [lib/vendor/NOTICE.txt](lib/vendor/NOTICE.txt)）
- **问题反馈**：[GitHub Issues](https://github.com/WhiteBr1ck/agy-powertools/issues)（提交时请附上操作系统、Antigravity 版本和插件版本）
- **友情链接**：[LINUX DO](https://linux.do/) - 新的理想型社区
