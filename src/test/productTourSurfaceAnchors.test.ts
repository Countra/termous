import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

function source(relativePath: string) {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8')
}

const anchorContracts = [
  {
    name: '工作台工具区',
    source: source('../widgets/workbench/ui/WorkbenchDetailsPanel.tsx'),
    pattern: /<FeatureSidePanel<DetailsTabKey>[\s\S]*?data-tour="workbench-tools"/,
  },
  {
    name: '文件工作区',
    source: source('../widgets/files-workspace/ui/FilesWorkspace.tsx'),
    pattern: /<main className=\{styles\['files-main-panel'\]\} data-tour="files-workspace">/,
  },
  {
    name: '端口转发总览',
    source: source('../features/forwards/ui/ForwardManagementWorkspace.tsx'),
    pattern: /forwarding-commandbar'[\s\S]*?data-tour="forwards-overview"/,
  },
  {
    name: '代码片段工作区',
    source: source('../features/snippets/ui/SnippetManagementWorkspace.tsx'),
    pattern: /<section[\s\S]*?data-tour="snippets-workspace"/,
  },
  {
    name: '设置工作区',
    source: source('../pages/settings/ui/SettingsWorkspace.tsx'),
    pattern: /<section className=\{styles\.workspace\} data-tour="settings-workspace">/,
  },
] as const

for (const contract of anchorContracts) {
  test(`${contract.name} 保持产品向导稳定锚点`, () => {
    assert.match(contract.source, contract.pattern)
  })
}

const featureAnchors = [
  ['主机执行环境', '../features/hosts/ui/HostCatalog.tsx', 'host-environments'],
  ['会话状态栏', '../widgets/workbench/ui/WorkbenchTerminalStatusBar.tsx', 'workbench-status'],
  ['会话命令台', '../widgets/workbench/ui/WorkbenchTerminalStatusBar.tsx', 'command-console'],
  ['命令执行方式', '../features/command-dispatch/ui/CommandEnvironmentPicker.tsx', 'command-environment'],
  ['新建挂载', '../features/mounts/ui/MountWorkspace.tsx', 'mounts-create'],
  ['显示与画质', '../entities/desktop-presentation/ui/DesktopPresentationControls.tsx', 'desktop-presentation'],
  ['自动化执行链', '../features/desktop-workflows/ui/editor/StepTree.tsx', 'automation-chain'],
  ['自动化来源栏', '../features/desktop-workflows/ui/editor/ScreenshotEditor.tsx', 'automation-source'],
  ['自动化执行步骤', '../features/desktop-workflows/ui/editor/PreviewStepButton.tsx', 'automation-trial'],
  ['管理访问范围', '../features/remote-control/ui/RemoteAccountAccess.tsx', 'remote-access'],
  ['操作回执', '../features/coding-agent/ui/CodingAgentOperationNotices.tsx', 'coding-agent-receipts'],
  ['登录会话', '../features/cloud-account/ui/AccountSessions.tsx', 'account-sessions'],
  ['本机连接入口', '../features/remote-control/ui/RemoteAccountAccess.tsx', 'remote-local-connections'],
  ['远控连接', '../features/remote-control/ui/RemoteConnectionDropdown.tsx', 'remote-connections'],
  ['设备共享', '../features/device-sharing/ui/DeviceSharingControl.tsx', 'device-sharing'],
  ['传输目录', '../features/settings/ui/connection/TransferDirectorySettings.tsx', 'transfer-directory'],
  ['软件更新', '../pages/settings/ui/SettingsWorkspace.tsx', 'settings-updates'],
  ['助手会话扩展', '../features/agent-integrations/ui/IntegrationSourcePicker.tsx', 'agent-extensions'],
  ['会话本地工作区', '../features/agent-local-tools/ui/LocalDirectoryPicker.tsx', 'agent-local-workspace'],
  ['本机桌面权限', '../features/agent-setup/ui/AgentHostDesktopSettings.tsx', 'agent-host-desktop'],
  ['助手独立窗口', '../pages/agent/ui/AgentWindowButton.tsx', 'agent-window'],
  ['自动化画面分析', '../features/desktop-workflows/ui/analysis/WorkflowAnalysis.tsx', 'automation-analysis'],
  ['自动化功能菜单', '../features/desktop-workflows/ui/editor/WorkflowActionsMenu.tsx', 'automation-functions'],
  ['自动化总览导入', '../features/desktop-workflows/ui/catalog/WorkflowOverview.tsx', 'automation-import'],
  ['自动化独立窗口', '../features/desktop-workflows/ui/WorkflowWorkspace.tsx', 'automation-window'],
  ['远程桌面连接状态', '../widgets/remote-desktop-workspace/ui/RemoteDesktopConnectionQuality.tsx', 'desktop-quality'],
  ['RDP 文件交换', '../widgets/remote-desktop-workspace/ui/files/DesktopTransferStatus.tsx', 'desktop-file-exchange'],
  ['网络代理', '../features/settings/ui/connection/LocalNetworkSettings.tsx', 'settings-network'],
  ['全局搜索', '../features/app-search/ui/AppSearchTrigger.tsx', 'global-search'],
  ['笔记页', '../features/notes/ui/NotesLibrary.tsx', 'notes-workspace'],
  ['笔记侧栏', '../features/notes/ui/NotesSidebar.tsx', 'notes-sidebar'],
  ['笔记侧栏展开按钮', '../features/notes/ui/NotesLibrary.tsx', 'notes-sidebar-toggle'],
  ['笔记编辑模式', '../features/notes/ui/NoteDocumentEditor.tsx', 'note-editor-toolbar'],
  ['笔记插入菜单', '../features/notes/ui/NoteDocumentEditor.tsx', 'note-editor-insert'],
  ['编程智能体页', '../pages/coding-agent/CodingAgentPage.tsx', 'coding-agent-workspace'],
  ['编程智能体本机工作台', '../pages/coding-agent/CodingAgentPage.tsx', 'coding-agent-local'],
  ['编程会话栏', '../features/coding-agent/ui/CodingAgentWorkspace.tsx', 'coding-agent-sessions'],
  ['编程消息输入区', '../features/coding-agent/ui/composer/CodingAgentComposer.tsx', 'coding-agent-composer'],
  ['跨设备工作台入口', '../pages/coding-agent/CodingAgentPage.tsx', 'coding-agent-cross-device'],
  ['跨设备工作台', '../pages/coding-agent/CodingAgentPage.tsx', 'coding-agent-inbox'],
] as const

for (const [name, path, anchor] of featureAnchors) {
  test(`${name} 的向导锚点位于实际功能控件`, () => {
    assert.ok(source(path).includes(`data-tour="${anchor}"`), name)
  })
}
