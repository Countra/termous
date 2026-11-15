# 桌面依赖升级

## 固定基线与范围

本轮开发环境继续使用 Node 24.22.3、pnpm 11.18.0。升级桌面 Web／Electron 的依赖，以及共享远控、RDP 的 TypeScript 协议工具和移动 WebView 生成资源。

| 分组 | 版本 |
| --- | --- |
| jsdom／Vitest | 31.0.1／5.1.0 |
| Testing Library jest-dom／React／user-event | 7.0.1／16.3.3／14.6.10 |
| Vite／React 插件 | 8.3.8／6.3.0 |
| React／React DOM | 19.3.1 |
| antd | 6.7.0 |
| i18next／react-i18next | 27.1.2／18.0.1 |
| react-resizable-panels／driver.js | 4.23.0／1.14.0 |
| Undici／ws | 8.12.4／8.23.0 |
| MCP client／TypeBox | 2.4.0／1.4.7 |
| Protobuf ES 运行时与生成器 | 2.17.0 |
| ESLint／typescript-eslint | 10.15.0／8.72.2 |
| Stylelint／standard-scss | 18.0.0／18.0.0 |

CodeMirror 的 commands、language、search、state、view 和 VS Code 主题同步升级，state 继续固定唯一实例。其他补丁更新以各仓库锁文件为准。

TypeScript 固定为 6.0.3，符合当前 typescript-eslint 的支持范围。pi 全套及原 Provider SDK 版本保留；审查共享依赖的 peer 绑定，并回归真实 Worker。Electron 45.3.2、builder 26.18.1、updater 6.8.12、builder-util-runtime 9.7.1 和 Electron Vite 插件 1.2.0 保留。本轮不升级云控制台、宣传站、Flutter、移动插件或原生 SDK。

## 适配原则

- jsdom 31 支持伪元素 computed style，删除旧局部绕过。它仍不提供真实布局；自动高度测试只验证有效数值，实际高度、命中和滚动在 Electron 中验收。Canvas 后端按下方补充适配接入，不过滤控制台错误。使用模拟时钟的文件操作弹窗测试在卸载后交付待处理帧，再还原时钟，避免丢失焦点修复调度。
- Vitest 5 显式保留 `clearMocks: false`，由原测试管理 mock 生命周期。jest-dom 通过公开 matchers 和 Vitest `Matchers<R, T>` 注册，避免旧单泛型 Assertion 声明破坏同步、异步断言类型。
- antd 使用 `suffix`、Tooltip 的语义 classNames 和 Form 的逻辑方向 `start`，保持共享浮层、嵌套菜单 Portal 和清除交互。分页、表格选择和关闭按钮测试使用当前可访问名称；弹窗断言等待实际可见，CSS 测量夹具接受标准规范化形式。
- i18next 显式保留空译文；动态键接口保留原可选插值参数类型，不引入资源类型或 selector API 改造。公共初始化入口显式关联类型声明，独立窗口等窄编译入口使用同一约定，Provider 实例仍然隔离。
- Panels 保留现有分组、拖拽、持久化及布局恢复。Driver 保留宿主的异步准备、取消和焦点编排，不增加自动推进。
- Undici 8 的独立代理 dispatcher 显式设置 `allowH2: false`、`proxyTunnel: true` 和 `proxyTls.allowH2: false`，保留原 HTTP/1.1 CONNECT 行为。不开启全局 dispatcher，不继承已关闭的宿主代理，不关闭 TLS 校验。
- SCSS 插件固定的旧解析器不能满足新版 css-calc 的 peer 要求，只对该插件覆盖解析器的兼容补丁；保留 CSS Modules 作用域门禁。
- Vite 配置使用 Node 24 原生 `import.meta.dirname`，消除旧注入变量的兼容性警告。主进程和 Worker 继续保留独立入口，普通 preload 可共享 CJS chunk，沙箱 preload 必须自包含。开发启动和构建继续使用项目固定的 pnpm。

## 正式生成

先在 remote 和 RDP 执行 `pnpm run generate`，使用已有本地 Go 生成器。再执行 remote 的 `check:generated --record` 和 `--verify`；RDP 通过同一脚本的 `--project` 参数检查。

摘要仅由成功的重新生成比对生成，不能手改摘要。remote 的 `pnpm run build:webview` 同步移动资源，保留 chrome100 目标、noVNC 版本、补丁和许可证。移动业务、Pigeon 和本地开发配置不改动。

## 验证入口

```text
pnpm install --frozen-lockfile
pnpm peers check
pnpm run typecheck
pnpm run test:node
pnpm run test:ui
pnpm run lint
pnpm run build:renderer
pnpm run test:preloads:electron
pnpm run test:agent-workers:electron
pnpm run test:system-clipboard:electron
```

独立窗口开发夹具使用 `scripts/remote/preview-server.mjs`，不启动正式主程序。导航、输入、工作流及生产模式验收继续使用 package.json 现有入口；构建与读取同一正式产物的验收顺序执行。MCP 进程监督验收需先构建本地 MCP 与 Go Supervisor 夹具，分别通过 `TERMOUS_MCP_FIXTURE` 和 `TERMOUS_INTEGRATION_SUPERVISOR_FIXTURE` 提供路径；Core HTTP 合同由验收脚本模拟，无需启动正式 Core 服务。

共享库执行 TypeScript／Node、Go 测试、vet 和适用的 race；正式生成资源通过构建工具的移动生成检查。Windows、Linux、macOS 使用原统一构建 CI。平台设备、真实 SSH／SFTP／远控和 Android 真机验收须分别记录，不能由 jsdom 测试替代。

## 升级实施验证记录

环境：Windows、开发 Node 24.22.3、pnpm 11.18.0。真实 Electron 45.3.2 内嵌 Node 为 24.22.2，不通过替换内嵌 Node 统一开发版本。

| 检查 | 结果 |
| --- | --- |
| 三个 TypeScript 仓库冻结锁文件安装、Web peer 检查 | 通过，安装检查使用 `--ignore-scripts` |
| Web TypeScript、代码／样式 lint、架构边界 | 通过，样式和架构债务均为零 |
| Web Node 测试 | 2,983 通过、10 按既有条件跳过，零失败 |
| Web UI 全量确认 | 457 个文件、3,750 项测试全部通过；伪元素 computed style 与 NaN 高度错误均未出现 |
| 代理边界回归 | 8 项通过，包含 HTTP 回环绕过、HTTPS 代理、HTTPS 目标、双端 ALPN、认证、流读取及取消 |
| 生产 renderer／Electron 构建 | 通过，Agent Worker 闭包 1,855,685 字节，终端补全 Worker 481,769 字节，6 个沙箱 preload 自包含 |
| 正式 preload、Worker 开发／ASAR、剪贴板 IPC | 真实 Electron 通过，包含 OS sandbox、错误传播和窗口清理 |
| MCP 扩展真实进程 | 通过，覆盖启动确认、慢初始化、复用、回执不重派和崩溃回收 |
| 导航、独立窗口和工作流 | 通过，覆盖原生悬停、深浅主题、生产资源、过程缓存、宽度恢复、OCR、草稿交接和文件交换 |
| 独立窗口输入 | 624 字符逐字输入及收回草稿一致性通过；单次隔离采样不作为整体性能提升结论 |
| 真实浏览器冒烟 | AI 向导前三步切换与 Escape 退出、设置模型下拉选择和未保存状态通过 |
| 共享远控 TypeScript／Node | 通过，Node 113 项通过 |
| 共享远控 Go／vet／race | `go test ./...`、`go vet ./...` 及 protocol／rpc／stream／desktop／transport/webrtc 的 race 通过 |
| RDP 生成 Go 包 | `go test ./gen/go/...` 通过，这些包无测试用例 |
| Pigeon、协议及共享 WebView 生成一致性 | 正式重新生成比对通过，Go 生成物无变化 |

锁文件审查确认 33 个 pi 及原 Provider SDK 包的版本集合与升级前一致，已验收的 Electron 栈版本不变。CodeMirror state／view／language 和 React／React DOM 分别只解析到一个版本。

日志保存在工作区 `TEMP/dependency-upgrade-20261115`。构建与开发预览顺序执行：Windows 下预览服务的目录监听可能阻止 Skills 目录原子替换，遇到目录占用时先关闭本轮预览服务再构建，不删除用户数据或修改产品行为。

升级实施时仍有 Canvas 和媒体暂停未实现提示；后续隔离复现确认，Canvas 提示的来源包括 xterm 导入期颜色解析和 antd 二维码绘制，不能统一归因于 noVNC 能力探测。Canvas 的后续处理见下方补充适配；媒体暂停提示仍不通过过滤日志隐藏。使用向导夹具主动使用不可达的 `127.0.0.1:1/tour-fixture`，会出现已知 WebSocket 连接错误；真实 WebSocket 与二进制桥由独立 Electron 远控夹具验证。

未执行 Linux／macOS 运行验收、Android 真机、真实 SSH／SFTP／RDP／VNC 业务传输或第三方 OAuth 账号测试。这些仍需发布前按相应平台验收，不能以本机合成夹具通过替代。

## 复查与补强

复查覆盖 Web 的生产适配、测试适配、依赖图和构建入口，以及 remote／RDP 协议生成物和移动 WebView 资源。本次补强以下边界：

- 代理认证断言检查 Fetch 包装后的原始 CONNECT 407 错误，避免任意失败或超时误通过；主动取消必须返回 `AbortError`。
- 补充未受信任代理证书及隧道内目标主机名不匹配的拒绝测试，验证两端 TLS 校验实际生效。失败请求不得进入 HTTPS 目标处理器。
- 规范化六个 TypeScript 生成文件的末尾换行，再次执行正式重新生成比对、记录和验证；协议内容仍与原版本一致，仅生成器标识更新。
- 修正 MCP 进程监督验收的前置条件，明确使用本地 Go 夹具与模拟 Core HTTP 合同。

本次复查追加执行的检查如下；上方全量测试、构建和真实 Electron 结果属于升级实施阶段的记录。

| 检查 | 结果 |
| --- | --- |
| 网络与代理测试 | 10 项通过，包含新增的两类 TLS 拒绝及严格认证／取消断言 |
| 受影响的 UI 与兼容性测试 | 两批共 17 个文件、144 项通过 |
| 主项目、Node 配置及设置预览的 TypeScript 检查 | 通过 |
| 代码／样式 lint、架构边界 | 通过，未增加豁免或债务 |
| 依赖 peer 检查 | 通过，pi／Provider SDK 和 Electron 栈版本集合与升级前一致 |
| remote／RDP 正式重新生成及记录验证 | 通过，六个协议文件无合同变化 |
| 相关仓库变更空白检查 | 通过 |

追加 UI 和 lint 日志位于同一日志目录中的 `review-ui.log`、`review-adaptations-ui.log` 和 `review-lint.log`。

## Canvas 测试环境补充适配

Web 开发依赖固定 `@napi-rs/canvas` 1.1.1，符合 jsdom 31 的 `^1.0.13` 可选 peer 要求。jsdom 自动接入其 2D 后端，不覆盖 `getContext`，不屏蔽 `jsdomError`，生产组件保持原绘图方式。

该包通过平台可选依赖提供预构建二进制，覆盖现有 Windows x64、Linux x64 和 macOS arm64 CI；无需增加安装脚本授权、Rust 工具链或 Electron 原生模块重建配置。冻结安装必须保留对应平台的可选依赖。依赖仅用于测试，不能进入生产应用资源。

测试环境回归验证 DOM Canvas 的像素绘制、跨 Canvas 裁剪、同步及异步 PNG 导出；登录二维码增加实际前景和背景像素断言。WebGL、WebCodecs、媒体播放和浏览器布局仍由真实 Electron／浏览器夹具验收；2D 后端不代替这些能力。

本轮在 Windows、Node 24.22.3、pnpm 11.18.0 下执行以下检查：

| 检查 | 结果 |
| --- | --- |
| 冻结安装与 peer 检查 | `--ignore-scripts` 安装通过，无 peer 问题；Windows 平台包无安装钩子 |
| Canvas、二维码、主机工作台及图片编辑定向 UI | 6 个文件、59 项通过，无 Canvas 未实现提示 |
| 全量 UI | 458 个文件、3,753 项全部通过，无 Canvas 未实现提示；原有媒体暂停提示仍保留 |
| TypeScript、变更测试文件 ESLint、架构边界 | 通过 |
| renderer／Electron 生产构建及 Worker／preload 产物检查 | 通过 |
| 生产依赖与构建产物边界 | 生产依赖树及 `dist`／`dist-electron` 未包含 Canvas 测试后端或 jsdom |

日志位于 `TEMP/dependency-upgrade-20261115/canvas-*.log`。本轮未在 Linux／macOS 实际执行原生模块验收，由对应平台的现有 CI 继续验证。
