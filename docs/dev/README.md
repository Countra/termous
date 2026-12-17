# Termous 前端开发文档

按业务模块查阅设计、实现和验收记录。源码联调从工具链和桌面环境开始。[前端工具链](build/frontend-toolchain.md) · [桌面环境](platform/desktop-environments.md)

| 模块 | 内容 | 入口 |
| --- | --- | --- |
| [前端架构](architecture/) | FSD 分层、模块依赖和样式边界 | [模块化架构](architecture/frontend-architecture.md) · [样式边界](architecture/frontend-styles.md) |
| [桌面平台](platform/) | Electron 宿主、Core 启动、独立窗口、安装与开机启动 | [Core 生命周期](platform/core-lifecycle.md) · [独立窗口](platform/detached-windows.md) |
| [构建与发布](build/) | 工具链、依赖升级、Electron 验证与构建归档 | [依赖升级](build/dependency-upgrade.md) · [构建产物](build/build-artifacts.md) |
| [AI 与编程](ai/) | Agent Worker、能力契约、工具准备、Coding Agent 及回归记录 | [Agent 架构](ai/electron-agent-architecture.md) · [Coding Agent](ai/coding-agent.md) |
| [远程桌面与自动化](desktop/) | 桌面与工作流界面、托管浮层、画面分析及布局验收 | [工作区](desktop/remote-desktop-workflows.md) · [画面分析](desktop/screen-analysis-workspace-validation.md) |
| [工作台](workspace/) | 云账号、设置、消息中心、产品向导与快捷键 | [云账号](workspace/cloud-account.md) · [设置中心](workspace/settings-center.md) · [消息中心](workspace/notification-center.md) |

[设备远控与传输](../guides/device-workspace.md) · [更新日志](../CHANGELOG.md)

本机 API 合同由同一工作区中的 Core 仓库维护。[Core Swagger](../../../backend/docs/swagger.json)
