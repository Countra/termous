# 前端模块化架构

## 目标与边界

远程桌面呈现沿用 FSD：`entities/remote-desktop` 提供公共模型和受控“显示与画质”组件，`features/remote-desktop` 与 `features/remote-control` 接入共享协调器及适配器，工作区负责组合。目标尺寸、本地缩放、视频/RFB 参数独立调用，界面依据能力展示。合同、会话偏好与兼容规则见 [统一呈现设计](../../../../termous-remote/docs/desktop-presentation.md)。

Termous Web 采用 FSD 启发式模块化单体。目录调整不得改变 API、IPC、WebSocket、存储键、错误语义或交互行为。

当前生产源码目录如下：

```text
common/<slice>/         Electron 与 Renderer 共用的纯合同 Slice
electron/               Main、Preload、更新与系统运行时
src/
  app/                  Renderer 入口、Provider、导航、生命周期与最终装配
  pages/                页面级组合
  widgets/              Workbench、Terminal、Files 等大型区域
  features/             用户可执行的业务用例
  entities/             Host、Session、File、Forward 等领域模型
  shared/               bridge、transport、UI、hooks、lib、i18n、styles
```

生产 Renderer 源码必须归属上述标准层级。标准层级之外的旧目录不再承载生产源码，架构门禁会把重新写入这些目录的文件识别为 `legacy-file`。`scripts/architecture/legacy-allowlist.json` 当前为空，不存在待豁免的架构债务。

## 依赖规则

应用层级只允许由上向下依赖：

```text
app -> pages -> widgets -> features -> entities -> shared -> common
electron -> common
```

- 上层可以跳过中间层依赖更低层；下层不得反向依赖上层。
- `common` 只能依赖自身或外部包，不能依赖 `src`、`electron`；`common` 的一级子目录同样视为 Slice。
- `electron` 不能依赖 Renderer 实现；Renderer 不能导入 `electron` 实现或其中的类型。
- 标准层级之外不得新增生产源码或依赖；如确需短期兼容出口，必须是指向单一规范公共入口的纯 re-export，并经过单独审查和债务登记。
- `pages`、`widgets`、`features`、`entities`、`shared` 的一级子目录视为 Slice。
- Slice 内部只能使用相对路径，内部文件也不能相对回导自身的 `index.ts`；跨 Slice 必须通过目标 Slice 根目录的 `index.ts`，并使用 `#<layer>/<slice>` 导入。
- 同层 Slice 不得深层导入另一 Slice。需要组合两个同层 Slice 时，将组合职责上移。
- `common` 和所有 Sliced Layer 不能直接放置源码文件，源码必须归属具体 Slice。
- 生产源码不能导入 `src/test`、`*.test.*` 或 `*.spec.*`；测试文件作为目标保留在依赖图中，作为依赖源时跳过。
- 静态 import、re-export、类型 import、字符串形式的动态 `import()` 和 `require()` 都参与依赖图与循环检测。
- TypeScript/JavaScript 对本地 CSS、Sass 和 SCSS 文件的导入同样参与层级、Slice 与路径大小写检查；门禁只解析脚本中的导入，不解析 Sass 内部语法。
- 生产源码不得使用三斜线 `path` 引用；共享类型必须通过受管模块的显式 type import 暴露。
- 相对路径或 `#` 别名解析到 `src`、`electron`、`common` 之外的项目源码会被拒绝。
- 已存在的本地目标通过 realpath 进入依赖图，同时校验 import 路径大小写，避免只在 Linux 构建时暴露错误。

## 公共入口

公共入口只导出外部调用者真正需要的稳定合同，不应把 Slice 的全部内部文件重新导出。示例：

```ts
// src/features/hosts/index.ts
export { HostsPage } from './ui/HostsPage'
export type { HostLauncherIntent } from './model/hostLauncherIntent'

// 其他 Slice
import { HostsPage, type HostLauncherIntent } from '#features/hosts'
```

禁止使用 `#features/hosts/ui/HostsPage` 或跨 Slice 的 `../hosts/ui/HostsPage`。Slice 自身内部仍应使用 `./ui/HostsPage` 等相对路径，且内部模块不能导入自身的 `index.ts`，避免形成自入口循环。

## 会话标签

- `features/session-tabs` 统一管理标签标题、固定排序、颜色及本机偏好，提供共用菜单项和颜色面板；不调用连接接口。
- Workbench 保留 SSH 专用的搜索、分屏和生命周期编排。文件工作区通过 `FileSessionTabs` 组合菜单，`FilesWorkspaceRuntimeProvider` 持有 `useFileSessionTabActions` 的偏好及防重状态，切换页面不会丢失进行中的操作；两个 Widget 不互相依赖。
- SSH 标签沿用 `termous.ui.workbench.sessionTabPreferences.v1`，文件标签使用独立的 `termous.ui.files.sessionTabPreferences.v1`。偏好按会话 ID 保存，关闭后清理；重命名只改标签显示，不修改主机或连接配置。
- 文件会话复制使用原文件访问 Profile 和该标签已提交的目录，不携带 SSH 来源 ID，避免服务端复用原文件会话。重启由应用协调器先确认旧会话关闭成功，再按原 Profile、目录及来源关联创建连接，并由工作区运行时继承标签外观；关闭失败不继续创建。后台标签重启以及重启期间显式切换标签后均不抢占当前选择。连接与资源清理仍由现有 Core 接口负责。

## 主机访问配置

- SSH 编辑器按连接信息、身份认证和路由分区，沿用原有草稿、凭据筛选与跳板校验；布局按编辑区域宽度适配，不依赖整个窗口的宽度。
- 文件配置的 `FileProfileForm`、`FileProfileSection` 和 `FileProfileField` 只在 `manage-file-access` 内共用，统一名称、分区、控件与错误关联。各 Engine 编辑器保留协议专属字段和交互，默认值、校验与秘密提交仍由既有注册表定义负责。
- 协议选择作为可选 UI 插槽由统一入口提供；新建主机直接使用 SFTP 编辑器时无需该插槽，且固定绑定对应的伴生 SSH 配置，只编辑文件配置名称。已有主机的独立 SFTP 配置仍可改绑同主机 SSH；连接详情不复制认证材料。

## 工作站会话能力与系统观测

- `entities/session` 统一读取 `ssh_runtime.tools`、`observability` 和目录跟随能力。工作站按能力选择页签和命令模式，探测失败时保留系统信息重试入口。旧 Core 缺少能力合同时才使用兼容判断。工具可见性不能替代服务端授权。
- 会话清单、终端事件和系统信息刷新共用观测合并规则。`observation_revision` 只比较同一会话实例的运行环境、采集状态、`system_info` 和平台扩展。系统信息刷新不能改写连接状态或终端尺寸。清单事件仍按 Core 实例、连接代次和快照修订号验收。
- `features/observability` 只依赖监控订阅、进程列表、详情和终止操作。应用层网关负责连接 Core，新增来源可实现相同合同。详情切换和返回列表都会丢弃迟到响应，筛选、排序及写操作以当前能力为准。
- 监控订阅随已连接且支持监控的会话存续。页签只负责挂载可见图表，切换到不支持监控的会话不会中断其他会话的预采样。系统信息只在工作站及相关面板可见时按需请求。
- `ssh_runtime.observability.monitor.shared_control` 为 `true` 时，首次订阅和重连都从事件的 `control` 恢复同组窗口的采样间隔和暂停状态，只在用户操作时发送变更。未声明时沿用旧版配置流程，工具清单不参与这项判断。
- 系统信息通过实体层读取平台详情中的网卡和地址。标题栏手动刷新可重新获取已有快照，和首次加载共用请求合并机制。
- 分核 CPU 与磁盘读写按能力展示。`disk_io.throughput_only` 隐藏不支持的磁盘指标，网卡和磁盘预热时曲线保留空缺，正常的零流量仍绘制为零。
- 进程面板使用当前会话声明的默认排序、筛选与写入能力。手动和定时刷新只请求当前可见的列表或详情，退出面板时取消查询。占用率缺失时显示「—」，端口查询不完整时提示覆盖范围，避免将查询失败显示为无匹配项。

## Docker 管理

- MCP 接入复用 `entities/mcp-access` 的 Scope 与审批合同、`features/mcp-access` 的权限目录及审批渲染器；Docker 分类内区分容器、镜像、数据卷、网络，读取和管理分别授权。资源审批展示目标标签、容器及内部网络选项，卷删除展示数据影响，标签操作明确已有标签会改指向；中英文工具名称与权限说明同步维护。

- `entities/docker` 定义容器及镜像、数据卷、网络的纯合同；`app/data-runtime` 实现类型化 Docker Gateway，组件不拼接接口 URL。
- `features/docker` 的 `DockerPanel` 只组合四种模式。容器面板保留现有状态、日志和终端入口；资源面板按列表、详情、操作弹窗拆分，复用主题变量、搜索和空状态组件，窄栏模式按钮自动换行。
- `useDockerResources` 按 API 实例、SSH 会话和资源类型隔离缓存，保留搜索、分页与当前详情。列表与最近详情在一分钟内直接复用，过期后再次展示时保留画面并后台更新；同会话的资源模式共享能力探测，最多保留 12 个范围。手动刷新绕过缓存，断连或更换 API 清除旧来源记录。
- 新能力探测同步同会话的资源模式；Docker 不可用时清除旧列表和详情，丢弃在途详情响应。末页因删除或外部变更消失时，保留筛选并最多补读一次有效页；筛选结果归零直接回到首页，不循环重试。
- 切换或隐藏时中止读取并忽略迟到响应；写入按范围防重，不随切页取消，不自动重试。写入结束后无论成败均使该范围失效，当前可见范围立即补读，隐藏范围在再次展示时更新；失败保留错误。容器操作使资源缓存失效，网络操作使容器缓存失效，由面板组合层传递失效版本，不引入全局事件总线。
- 资源列表复用主题、搜索与空状态样式，详情将长标识折叠展示，正文独立滚动、管理操作固定于底部。切页收起操作确认框，后台写入完成后不重新打开弹窗或抢占新的详情。
- 镜像、网络操作绑定完整 ID，数据卷绑定名称。删除需确认，不支持强制删除或批量清理。业务操作仍通过 Core 的受控 SSH 命令执行，不进入终端命令发送链路。

## 运行时不变量

Electron Agent 的模块归属、进程边界和外部入口见 [Electron Agent 架构](../ai/electron-agent-architecture.md)。

助手独立窗口采用独立 Renderer 与主 Renderer 唯一状态宿主。通用窗口层、消息协议、交接与后续模块接入见 [独立窗口与助手状态宿主](../platform/detached-windows.md)。

结构迁移必须保持以下合同：

- Provider 顺序为 `TermousUi -> Update -> Shortcut -> FilesWorkspace -> Transfer -> Terminal -> CommandDispatch -> McpAccess -> AppShell`。
- Workbench 始终挂载，仅通过 `inert`、`active=false` 和样式隐藏，不能改为条件渲染。
- Terminal Runtime、xterm DOM、parking host 和 transport 保持单实例所有权。
- `main` 与 `update` 两个 Renderer Surface 的动态入口保持不变。
- `TermousApiError` 保持单一实现，避免破坏 `instanceof` 判断。
- 托管 Core 的启动状态由主进程保存，启动窗口只负责展示；数据库状态不得通过解析日志文字或提前调用业务 HTTP 接口推断。
- AI 模型请求重试由 Worker 统一执行，Renderer 仅展示 Core 保存的活动。
- 工具图片正文随工具结果消息持久化；Core 展示投影返回原始内容索引、MIME 和大小，文本仍遵守脱敏与截断限制。Renderer 通过认证只读接口按会话、消息、片段、版本及索引加载图片，不从文本摘要还原 Base64。工具图片默认随详情折叠，展开时才挂载和读取；结论中的有效引用直接显示紧凑缩略图。
- Worker 为本地 Agent 结果追加 `termous-image://tool/` 引用，不修改 MCP 原始结果。模型请求保持独立图片内容块；压缩摘要只保留引用及含义，checkpoint 用来源引用和 SHA-256 代替重复图片正文。显示图片不增加附件副本或改变会话数据的回收规则。
- 回答中的图片引用只解析当前会话截至该消息的工具图片，不访问模型给出的任意网络地址、本地路径或 data URL。`shared/ui` 的 `ImageThumbnail` 和 `ImagePreview` 统一服务工具图片、正文引用及发送附件，负责延迟加载、取消、Blob URL 回收和大图缩放；业务层负责资源归属、数据校验和读取授权。
- Markdown 图片渲染器保持稳定，通过组件上下文读取会话资源。流式文字和资源目录更新保留已有图片节点及预览状态；图片来源或版本变化时才重新挂载，避免重复读取和意外关闭大图。
- pi 的 `TranscriptContext` 只在 Worker 模型请求边界组装：系统提示和工具声明取自当前 Run 的可信配置，压缩、用量估算与 Core 快照只处理业务历史，避免重复计量或恢复旧系统约束。
- pi-agent-core、pi-ai 与 pi-mcp 使用同一发布版本，以依赖锁文件为准。Worker 通过公开的 Agent 和 Provider API 运行，`runtimeContextTokens`、`runtimeCompactionPreparation`、`runtimeCompactionGeneration` 分别负责用量估算、完整工具调用边界切分及摘要生成。Core 管理会话和凭据。
- 压缩继续先由 Core 原子提交 checkpoint，再替换请求投影；旧摘要、近期尾部和用量恢复合同保持兼容。摘要请求省略思考正文与图片正文，保留可见回复、调用标识、参数和结果状态。消息估算复用 pi-ai 的公开接口，与 Provider 请求保持同一尺度；协议中的 `pi_estimate` 仍表示估算值。真实 Provider 用量优先，是否失效由模型身份、上下文指纹和 checkpoint 边界判断，不依赖重建摘要的本地时间戳。
- 在建立等价性测试前，不调整 Props、状态更新顺序、revision、恢复和取消语义。

## SCSS 所有权

- 业务组件使用共置的 `*.module.scss`，样式跟随组件或 Slice 移动。
- `src/shared/styles/global.scss` 是两个 Renderer Surface 共用的全局入口，承载 tokens、根节点、主题和必要的文档级状态。
- 原主界面 `workstation.scss` 兼容层已经删除，样式门禁禁止在 `src/shared/styles` 之外新增非 Module SCSS。
- 主窗口专属的文档级规则在 `global.scss` 中通过 `data-termous-main-surface` 限定，独立更新窗口不会命中这些规则。
- 运行时主题继续使用 CSS Custom Properties；Sass 变量只处理编译期复用。
- AntD Portal、xterm 和 CodeMirror 的全局覆盖必须挂在明确的局部根节点下。
- JavaScript 查询样式类名的代码先迁移到 `data-*` 或 ref，再启用 CSS Modules。

## 结构调整纪律

1. 先用特征测试记录行为，再使用 `git mv` 移动完整文件。
2. 先调整 import、export 和公共入口，不修改文件内部业务逻辑。
3. 调用方尚未全部迁移时可在原路径保留临时纯 re-export：除注释外只能包含指向同一个规范公共入口的 export declaration。包含 import、声明、执行逻辑或多个目标的 facade 不属于兼容例外，真实实现始终只能有一份。
4. 巨型文件只按完整函数、Hook、组件或状态域提取，不整文件重写。
5. 每个小批次立即执行定向测试；阶段结束再执行全量门禁与 UI 联调。
6. 通过 `git diff --find-renames` 检查迁移是否保留历史，避免无必要的删除后重建。

## 架构门禁

执行：

```powershell
pnpm run check:architecture
```

检查器位于 `scripts/architecture/check.mjs`，覆盖：

- 层级方向；
- 同层跨 Slice 深层导入；
- Renderer 到 Electron 实现依赖；
- 非标准 Renderer 源码、Layer 根文件、兼容出口及其依赖边界；
- Slice 内部别名、自身公共入口、Layer 根文件和生产源码导入测试；
- 静态、类型、动态 import 与 CommonJS require 循环；
- 跨 Slice 公共入口、统一别名、项目范围外源码与路径大小写。

检查器从 `package.json#imports` 读取真实别名映射，并严格校验七个标准别名的键和值。缺失、目标漂移或额外别名都会直接中止检查，不能通过 allowlist 放行。

`scripts/architecture/legacy-allowlist.json` 是回归门禁的一部分，当前 `violations` 为空。若未来确需临时登记债务，规则、源文件及适用的目标文件、import specifier、循环类型共同组成精确身份；检查器会同时拒绝新增违规和过期条目。不得为了通过门禁扩大清单。

需要审阅当前完整违规集时执行：

```powershell
node scripts/architecture/check.mjs --report-json
```

该命令只输出报告，不修改 allowlist。

## 远程桌面连接确认

`RemoteDesktopConnectionCoordinator` 在主窗口的 `RemoteDesktopRuntimeProvider` 内全局挂载，复用运行时会话订阅，统一呈现证书确认和凭据输入。提示不依赖页面、活动标签或观看入口；多个请求逐个处理，身份绑定会话、连接代次及挑战。SSH 主机密钥确认优先，桌面确认期间暂缓 MCP／账号审批和产品导览。工作区不再单独挂载确认弹窗；展示提示不会创建观看连接或自动批准身份。

## 统一设置中心

`common` 定义纯模块合同，`entities/settings` 管理模块确认快照、revision、草稿和提交队列，`app/data-runtime` 按 Core／Electron／浏览器归属装配统一 Gateway；`features` 保留领域面板与资源操作，`pages/settings` 用注册项组合现有页签。桌面设置通过统一受控 IPC 接入，不迁入 Core；通知激活、更新执行及资源 CRUD 独立。详见[设置中心接入](../workspace/settings-center.md)。

## 云账号

common 定义纯云合同，entities/cloud 负责解码和代次／版本状态，features/cloud-account 实现领域操作，pages/account 组合面板，app/data-runtime 访问本地 Core。全局订阅仅按受影响数据集刷新配置，遇到草稿延迟；通知通过受控账号目标直达页签。详见[云账号设计](../workspace/cloud-account.md)。

云账号实时更新复用 Core 本地 WS。`CloudState.acceptEvent` 分别合并状态版本和账号失效：同 generation 的失效不因 HTTP 状态较新而丢弃，旧 generation 继续拒绝。`useCloudChanges` 按固定区域及必要的操作 ID 订阅，页面补读权威状态，不触发安全写入。资料、MFA、设备、会话、审批、恢复、轮换与归档定向刷新；竞争响应按页面请求序号丢弃，资料草稿保留编辑 revision。云连接、Kafka 和令牌由 Core 管理，Renderer 不直接访问云 WS。详见[实时架构](../../../../termous-service/doc/31-cloud-realtime.md)。
