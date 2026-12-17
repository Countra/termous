# Electron 45 升级与验证

## 版本与范围

截至 2026-11-15，固定使用以下可安装的稳定版本，并提交对应 pnpm 锁文件。

| 组件 | 原版本 | 新版本 |
| --- | --- | --- |
| Electron | 43.1.1 | 45.3.2 |
| electron-builder | 26.15.3 | 26.18.1 |
| electron-updater | 6.8.9 | 6.8.12 |
| builder-util-runtime | 9.7.0 | 9.7.1 |
| vite-plugin-electron | 1.1.0 | 1.2.0 |

GitHub 已有 Electron 45.3.3 发布记录，但本次核对时 npm 的 `electron/latest` 仍为 45.3.2，因此使用 npm 实际可安装的版本。开发与构建的 Node 保持 24.22.3、pnpm 保持 11.18.0；Electron 45.3.2 的内置 Node 为 24.22.2，两者分别管理。

Vite、TypeScript、React、pi 和 Renderer 插件保持现有依赖范围。安装、开发与构建继续使用 pnpm；不改应用身份、安装目录、更新源、权限策略或业务协议。

## 兼容适配

- Electron 44 移除了 Renderer 原生剪贴板模块。文本读写由主进程异步 IPC 执行，保留原桥接签名；写入完成后才返回成功，原生错误继续向调用方传播。主窗口、启动诊断沿用各自的来源校验和错误合同。
- Electron 45 移除了沙箱 preload 的 Node 模块替身及部分全局变量。六个沙箱入口分别构建为自包含 CJS；主窗口维持既有非沙箱配置。构建门禁检查实际输出，真实窗口验收直接加载正式 preload，避免仅验证测试专用副本。
- Windows 开发壳与正式包检查重命名后的 WER DLL。文件重命名交给 builder，不增加手工改名钩子。
- 开发重启使用插件公开 `startup.exit()`，确认旧实例退出后再启动；不按内部监听器身份删除回调，不启用额外进程树清理。壳缓存指纹包含 Electron 与 builder 版本。
- 原有更新继续禁用差分下载，不改变用户确认、完整性校验、安装协调与退出行为。子进程退出诊断补充原生系统错误码。

## 检查入口

```powershell
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run test:node
pnpm run test:ui
pnpm run lint
pnpm run build:renderer
pnpm run test:preloads:electron
pnpm run test:agent-workers:electron
pnpm run test:system-clipboard:electron
```

统一构建工具在 Renderer 构建后执行 preload 和 ASAR Worker 验收，读取同一受管输出目录。六个沙箱入口清单位于 `scripts/build/preload-entries.mjs`，构建、检查与运行验收共用该清单。

默认的 `test:preloads:electron` 使用进程内剪贴板，通过正式 preload 和主进程 IPC 验证长文本、空文本、异步完成、来源校验、错误传播及启动诊断复制。输出中的 `fixture_clipboard:true` 表示未读写系统剪贴板。

升级 Electron 或排查平台兼容性时，可在隔离桌面运行 `pnpm run test:preloads:electron --native-clipboard`。该命令会覆盖系统剪贴板，请先确认没有需要保留的内容，并暂停剪贴板同步。只有输出 `native_text_clipboard:true` 才表示系统剪贴板读写通过。`test:system-clipboard:electron` 单独验证能力状态广播。

Linux 受限 CI 可通过现有 `TERMOUS_ELECTRON_ACCEPTANCE_NO_SANDBOX=1` 让工具链显式调用 `test:preloads:electron --no-os-sandbox`。此模式仅证明 preload JavaScript 与 IPC 工作，输出明确记录 `os_sandbox:false`，不能视为 Chromium OS sandbox 通过。普通本地和 Windows 验收保持沙箱；该参数不进入产品配置。

独立窗口和工作流测试的开发模式需要先启动隔离预览服务 `pnpm exec node scripts/remote/preview-server.mjs`，它不启动正式或开发主程序。生产模式需要完整 Renderer 构建；构建和读取正式输出的验收应顺序执行。集成进程测试还需要合成 MCP 与进程监督服务，见 Core 的 `docs/mcp-managed-lifecycle.md`。

## 跨版本更新基线

不能通过升级后重建两个包来证明旧 updater 能下载新安装包。升级前先构建并冻结旧基线；冻结目录放在模拟输出目录外，父目录必须存在：

```powershell
pnpm run build:update-simulation
pnpm exec node scripts/update-simulation/freeze-baseline.mjs D:/validation/old-electron-baseline
```

冻结清单记录构建时的依赖版本、源码提交及每个文件的大小和 SHA-256。CLI 从构建记录读取版本，不把当前已安装依赖误写为旧包版本。已有基线不可覆盖，链接、身份错误、字节变化和输出目录重叠均使操作失败。

升级后构建新版候选并导入旧基线：

```powershell
pnpm run build:update-simulation --baseline D:/validation/old-electron-baseline
pnpm exec node scripts/update-simulation/run-acceptance.mjs
```

第二步直接运行验收，不调用会重建默认基线的组合脚本。`fixture.json` 分别记录基线和候选的构建版本。基线校验先于输出清理，导入后再次核对字节；fixture 构建完成或失败后均恢复正式入口。

默认 `pnpm run test:update-simulation:acceptance` 继续用于同版本 updater 回归。两种测试均使用隔离身份及固定 loopback 更新源，覆盖下载、取消、窗口重开、元数据错误、断流、外部重定向和哈希不匹配；安装被夹具明确阻止。它们不证明正式系统安装、UAC 或服务升级通过。

## 本次验证记录

验证环境为 Windows x64。任务日志保存在工作区 `TEMP/electron-upgrade-wE68Em`。

- TypeScript、完整 lint、样式及架构检查通过；Node 测试 2977 项通过、10 项按条件跳过；UI 测试 454 个文件、3744 项通过。
- 正式 Renderer、Electron 与 Worker 构建通过；六个自包含沙箱 preload 在真实 Electron 45.3.2 中通过，`os_sandbox:true`。文本剪贴板的长文本、空文本、异步完成、失败传播和来源拒绝通过。
- ASAR Worker 与剪贴板能力广播夹具通过。开发壳构建及 WER 检查通过；使用隔离壳副本验证真实插件连续启动与计划退出，父进程保持运行。
- 原生扩展进程的开发／ASAR、慢初始化、Run 与多窗口复用、退出回收通过；工作流文件交换通过。
- Electron 43.1.1／updater 6.8.9 下载新版安装包，以及 Electron 45.3.2／updater 6.8.12 自身下载，均通过七项隔离场景；旧基线哈希和双方版本分别保留。冻结基线 CLI、冻结导入边界测试及 frozen-lockfile 安装通过。
- 助手独立窗口生产夹具通过，覆盖过程折叠与分页缓存、停止任务、草稿与附件交接、主题、减少动画偏好、原生关闭、Renderer 崩溃及初始化超时。此夹具使用 `--disable-gpu`，软件渲染参数仅供测试进程使用。
- 工作流夹具适配了页面脚本不能返回 DOM 节点的序列化边界，并修正带说明菜单项的标题匹配。后续定位并修复了弹层动画期间的宽度采样和资源回收误报；默认 GPU 配置下开发、生产夹具均完整通过，覆盖分栏拖动与恢复、OCR 观察与范围操作、分析侧栏、窄窗切换、50 次分析开关与资源回收、窗口交接、执行控制及崩溃恢复。
- 构建工具完整 pytest 454 项通过、8 项按条件跳过，Ruff 通过，使用既有 Python 3.12 和受管检查依赖。

导航原生悬停及工作流分析侧栏曾在 Electron 43/45 均失败，后续复查确认并修复了以下验收夹具问题，日志保存在 `TEMP/electron-ui-repair-91cbdcab`：

- Windows 隐藏进程启动标志使首个测试窗口实际不可见；索引定位还会把指定刻度滚出可见区域。夹具现在显式显示并聚焦窗口，等待刻度滚入视图、完成布局且命中检查通过后，再发送原生鼠标事件。默认 GPU 配置下导航原生悬停、滚轮分页、主题、截图、跨页定位、独立窗口及交接均通过，未再出现 `UnknownVizError`。
- 分析弹层入场包含缩放动画，旧夹具记录的是动画过程中的屏幕宽度。现在等待祖先动画完成后测量和拖动，折叠再展开的宽度恢复检查通过，未调整宽度容差。窄窗探测在页面内转为布尔值，避免跨进程返回 DOM 节点。
- 资源采样统一等待关闭动画完成；每个采样均检查 DOM 不超过初始基线、Blob URL 全部释放，正常卸载造成的节点减少不再被误报为泄漏。

相关 UI 测试 2 个文件、15 项通过，验收脚本 TypeScript 与 ESLint 通过。本次复查修正验收脚本及记录，未修改产品导航、分栏组件或 GPU 配置。

后续源码复查补齐了验收失败的收口边界，隔离记录位于 `TEMP/electron-review-xY6Ndy`：

- 导航和工作流夹具先记录失败退出码，再读取界面诊断和保存截图；每项诊断独立捕获错误，避免截图合成器错误覆盖最初原因。故障注入复现了修复前导航夹具错误返回 0；修复后两种夹具在原始错误与截图错误同时发生时均返回 1，并保留两项错误。
- preload 夹具将 `render-process-gone` 纳入失败记录，注入渲染进程异常时返回 1，不能只打印异常后继续报告成功。
- 本轮定向 Node 测试 45 项通过、1 项因系统不允许创建文件符号链接而跳过；主工程及两组验收夹具 TypeScript、相关 ESLint、架构检查通过。构建工具定向 pytest 2 项和 Ruff 通过。
- 正式六个 preload、异步剪贴板、默认 GPU 下的导航原生悬停与工作流生产夹具再次通过；工作流覆盖侧栏宽度恢复、窄窗、50 次分析开关及窗口交接与崩溃恢复。正常验收日志分别为 `navigation-normal.log`、`workflow-normal.log`，故障注入的独立进程结果保存在对应目录的 `after.json`。

Linux/macOS 构建、真实 SSH/SFTP/远控设备、系统安装、UAC 和服务升级未在此 Windows 隔离环境中验收，仍须使用相应平台与设备回归。

## 官方依据

- [Electron 44/45 Breaking Changes](https://www.electronjs.org/docs/latest/breaking-changes)
- [Electron clipboard](https://www.electronjs.org/docs/latest/api/clipboard)
- [electron-builder 26.18.1](https://github.com/electron-userland/electron-builder/releases/tag/electron-builder%4026.18.1)
- [vite-plugin-electron 1.2.0](https://github.com/electron-vite/vite-plugin-electron/tree/v1.2.0)
