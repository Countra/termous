import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { WorkflowApprovalRenderer } from './WorkflowApprovalRenderer'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe('桌面脚本审批摘要', () => {
  it('混合流程显示整屏主目标及独立窗口分组', () => {
    render(<WorkflowApprovalRenderer operation={{ remote_paths: [], local_paths: [], rename_mappings: [], action: 'run',
      script_id: 'script', script_version: 7, resource_kind: 'host_desktop', host_source: { kind: 'screen' },
      mode: 'mixed_desktop', lifecycle: 'binding_only', resource_id: 'display:screen', resource_name: '测试显示器',
      workflow_windows: [{ scope_id: 'edit', title: '编辑器', mode: 'window_control' }] }} />)
    expect(screen.getByText('hostDesktop.localDesktop')).toBeVisible()
    expect(screen.getByText('测试显示器')).toBeVisible()
    expect(screen.getByText('编辑器 · desktopWorkflow.windows.readWrite')).toBeVisible()
    expect(screen.getByText('desktopWorkflow.windows.mixedConsent')).toBeVisible()
  })

  it('按组展示无标题窗口与该组的读写权限', () => {
    render(<WorkflowApprovalRenderer operation={{ remote_paths: [], local_paths: [], rename_mappings: [], action: 'run',
      script_id: 'script', script_version: 5, resource_kind: 'host_desktop', mode: 'window_write', lifecycle: 'binding_only',
      workflow_windows: [{ scope_id: 'first', title: '', mode: 'window_observe' },
        { scope_id: 'second', scope_name: '编辑组', title: '编辑窗口', mode: 'window_write' }] }} />)
    expect(screen.getByText('desktopWorkflow.elements.untitledWindow · desktopWorkflow.windows.readOnly')).toBeVisible()
    expect(screen.getByText('编辑窗口 · desktopWorkflow.windows.readWrite')).toBeVisible()
  })

  it('运行展示固定版本、实际目标及连接策略，删除只展示脚本', () => {
    const view = render(<WorkflowApprovalRenderer operation={{ remote_paths: [], local_paths: [], rename_mappings: [], action: 'run', script_id: 'script', script_version: 3,
      target_resource_name: '回归脚本', resource_name: '测试桌面', resource_kind: 'vnc', resource_id: 'connection',
      mode: 'takeover', item_count: 4, lifecycle: 'close_owned', timeout_seconds: 1800 }} />)
    expect(screen.getByText('v3')).toBeVisible()
    expect(screen.getByText('回归脚本')).toBeVisible()
    expect(screen.getByText('测试桌面')).toBeVisible()
    expect(screen.getByText('VNC')).toBeVisible()
    expect(screen.getByText('desktopWorkflow.approval.takeover')).toBeVisible()
    expect(screen.getByText('desktopWorkflow.approval.close_owned')).toBeVisible()
    view.rerender(<WorkflowApprovalRenderer operation={{ remote_paths: [], local_paths: [], rename_mappings: [], action: 'delete', script_id: 'script', script_version: 3, resource_name: '回归脚本' }} />)
    expect(screen.getByText('desktopWorkflow.deleteHint')).toBeVisible()
    expect(screen.queryByText('测试桌面')).not.toBeInTheDocument()
  })
})
