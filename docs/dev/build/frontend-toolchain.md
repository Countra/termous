# 前端工具链

桌面 Web/Electron、云控制台、共享 remote/RDP TypeScript 协议包和宣传项目统一使用 Node.js **24.22.3**。产品仓库使用 pnpm **11.18.0**；宣传项目保留现有 npm 工作流。

## 版本来源与检查

各独立前端仓库在 `package.json` 的 `engines.node` 声明完整固定版本；pnpm 产品仓库同时在 `packageManager` 固定包管理器版本。依赖安装启用严格版本检查，避免不同机器或 CI 使用其他补丁版本。版本管理工具切换到 `24.22.3` 后，可用 `node --version` 核对，再执行项目命令。

Web CI/Release 的 `actions/setup-node` 通过 `node-version-file` 读取所构建源码的 `package.json`，不单独维护浮动的 Node 主版本。统一构建工具也核对实际完整版本以及 remote/RDP 的声明；Docker 传入完整版本。云控制台构建镜像固定同版本官方镜像和摘要。

## 日常开发

使用现有 pnpm 安装，按项目声明选择包管理器版本，不修改全局工具配置：

```powershell
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm dev
```

开发启动器同时支持 pnpm 的 JavaScript 入口和独立原生程序入口。JavaScript 由当前 Node 执行，`pnpm.exe` 直接启动；参数通过数组传递，路径中的空格或中文无需额外转义。开发环境及数据隔离见 [桌面环境](../platform/desktop-environments.md)。

`pnpm run test:node` 将文件级并发限制为 4，避免高核心数 Windows 主机按默认 CPU 数同时启动过多测试进程而出现 `spawn EBUSY`。测试范围不变，CI 和本地共用这一入口。

## 后续升级

1. 同步更新相关仓库的 `engines.node`，保留依赖锁文件，不因 Node 补丁升级顺带更新业务依赖。
2. 更新构建工具 Docker 默认值、云控制台镜像标签和经核实的镜像摘要；CI 继续从源码声明读取版本。
3. 在 remote 仓库运行 `pnpm run check:generated --record` 和 `pnpm run check:generated --record --project ../termous-rdp`。这会用已有本地生成器重新生成比较，成功后更新包含 `package.json` 的生成记录；随后分别用 `--verify` 核对。
4. 使用新 Node 执行各仓库的测试、类型检查和生产构建，并回归开发启动器及统一构建预检。

Electron 及其内置 Node 独立管理。本机 Node 升级不会改变 Electron、WebView 或 Android 原生运行时版本。

Electron 45 的依赖版本、preload／剪贴板适配和跨版本更新验证见 [Electron 升级与验证](electron-upgrade.md)。
