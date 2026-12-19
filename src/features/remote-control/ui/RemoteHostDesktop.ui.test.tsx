import { create } from '@bufbuild/protobuf'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { DesktopSourceSchema, DesktopTargetSchema } from '@termous/remote-protocol/desktop-protocol'
import type { RemoteClient } from '#entities/remote-control'
import { renderWithFeedback as render } from '../../../test/renderWithFeedback'
import { RemoteHostDesktop } from './RemoteHostDesktop'

const fixture = vi.hoisted(() => ({ target: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-CN' } }) }))
vi.mock('./RemoteDesktop', () => ({ RemoteDesktop: ({ target, onHostClosed }: { target: unknown; onHostClosed: (code: string) => void }) => {
  fixture.target(target, onHostClosed)
  return <div>测试观看器</div>
} }))
beforeEach(() => fixture.target.mockReset())

test('来源必须显式选择；切换种类释放旧观看，窗口标为只读', async () => {
  const request = vi.fn(async ({ sourceKind }: { sourceKind: string }) => ({ sources: [create(DesktopSourceSchema, {
    target: create(DesktopTargetSchema, { kind: 'host_desktop', instanceId: 'core', sourceId: sourceKind, sourceKind, sourceGeneration: 3n }),
    title: sourceKind === 'screen' ? '显示器 A' : '测试窗口', readOnly: sourceKind === 'window',
  })] }))
  render(<RemoteHostDesktop client={{ desktop: request } as unknown as RemoteClient} active />)
  await waitFor(() => expect(request).toHaveBeenCalledWith({ action: 'sources', sourceKind: 'screen', continuityVersion: 1 }))
  expect(fixture.target).not.toHaveBeenCalled()
  fireEvent.mouseDown(screen.getByRole('combobox', { name: '画面来源' }))
  fireEvent.click(await screen.findByText('显示器 A'))
  expect(await screen.findByText('测试观看器')).toBeInTheDocument()
  expect(fixture.target.mock.lastCall?.[0]).toMatchObject({ instanceId: 'core', sourceGeneration: 3n })
  fireEvent.mouseDown(screen.getByRole('combobox', { name: '来源类型' }))
  fireEvent.click(screen.getByText('窗口（只读）'))
  await waitFor(() => expect(request).toHaveBeenLastCalledWith({ action: 'sources', sourceKind: 'window', continuityVersion: 1 }))
  expect(screen.queryByText('测试观看器')).not.toBeInTheDocument()
  expect(screen.getByText('窗口仅供观看，无法控制。')).toBeInTheDocument()
})

test('缺少共享权限不会自动连接或选择来源', async () => {
  render(<RemoteHostDesktop client={{ desktop: vi.fn().mockRejectedValue(new Error('remote_forbidden')) } as unknown as RemoteClient} active />)
  expect(await screen.findByText('无法读取设备桌面，请确认被控端已允许共享。')).toBeInTheDocument()
  expect(fixture.target).not.toHaveBeenCalled()
})

test.each(['重复来源', '混入协议会话'])('%s 不进入选择器或恢复观看', async scenario => {
  const item = create(DesktopSourceSchema, {
    target: create(DesktopTargetSchema, {
      kind: 'host_desktop', instanceId: 'core', sourceId: 'A', sourceKind: 'screen', sourceGeneration: 3n,
      executionGeneration: scenario === '混入协议会话' ? 1n : 0n,
    }),
    title: '旧来源',
  })
  const sources = scenario === '重复来源' ? [item, item] : [item]
  const client = { desktop: vi.fn().mockResolvedValue({ sources }) } as unknown as RemoteClient
  render(<RemoteHostDesktop client={client} active />)
  expect(await screen.findByText('无法获取画面来源，请重试。')).toBeInTheDocument()
  expect(screen.queryByText('旧来源')).not.toBeInTheDocument()
  expect(fixture.target).not.toHaveBeenCalled()
})

test('录屏被拒、锁屏与合法空列表分别展示，重试后只显示最新结果', async () => {
  const request = vi.fn().mockRejectedValueOnce(new Error('desktop_capture_permission_denied'))
    .mockRejectedValueOnce(new Error('desktop_session_locked'))
    .mockRejectedValueOnce(new Error('desktop_session_paused'))
    .mockResolvedValueOnce({ sources: [] })
  render(<RemoteHostDesktop client={{ desktop: request } as unknown as RemoteClient} active />)
  for (const message of ['请在被控设备上允许录屏，然后刷新。', '请等待被控设备解锁后刷新。', '桌面共享已暂停，请稍后刷新。']) {
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.queryByText('暂无可用来源')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('重新获取'))
  }
  expect(await screen.findByText('暂无可用来源')).toBeInTheDocument()
  expect(fixture.target).not.toHaveBeenCalled()
})

test('同一来源刷新不重建观看，临时失败保留观看，撤权后清除旧名称和选择', async () => {
  const source = (title: string) => ({ sources: [create(DesktopSourceSchema, {
    target: create(DesktopTargetSchema, { kind: 'host_desktop', instanceId: 'core', sourceId: 'A', sourceKind: 'screen', sourceGeneration: 3n }),
    title,
  })] })
  const request = vi.fn().mockResolvedValueOnce(source('显示器 A')).mockResolvedValueOnce(source('显示器 B'))
    .mockRejectedValueOnce(new Error('remote_request_timeout')).mockRejectedValueOnce(new Error('remote_forbidden'))
  render(<RemoteHostDesktop client={{ desktop: request } as unknown as RemoteClient} active />)
  await screen.findByText('选择显示器或窗口开始观看')
  fireEvent.mouseDown(screen.getByRole('combobox', { name: '画面来源' }))
  fireEvent.click(await screen.findByText('显示器 A'))
  await screen.findByText('测试观看器')
  const target = fixture.target.mock.lastCall?.[0]
  const refresh = async () => {
    const button = screen.getByRole('button', { name: '刷新来源' })
    await waitFor(() => expect(button).not.toHaveClass('ant-btn-loading'))
    fireEvent.click(button)
  }
  await refresh()
  await screen.findByTitle('显示器 B')
  expect(fixture.target.mock.lastCall?.[0]).toBe(target)
  await refresh()
  expect(request).toHaveBeenCalledTimes(3)
  await screen.findByText('无法获取画面来源，请重试。')
  expect(screen.getByText('测试观看器')).toBeInTheDocument()
  await refresh()
  await screen.findByText('无法读取设备桌面，请确认被控端已允许共享。')
  expect(screen.queryByText('测试观看器')).not.toBeInTheDocument()
  expect(screen.queryByTitle('显示器 B')).not.toBeInTheDocument()
})

test('刷新期间停止观看仍接收撤权结果，不再保留旧来源选项', async () => {
  const source = create(DesktopSourceSchema, {
    target: create(DesktopTargetSchema, { kind: 'host_desktop', instanceId: 'core', sourceId: 'A', sourceKind: 'screen', sourceGeneration: 3n }),
    title: '显示器 A',
  })
  let revoke!: () => void
  const refresh = new Promise((_, reject) => { revoke = () => reject(new Error('remote_resource_forbidden')) })
  const request = vi.fn().mockResolvedValueOnce({ sources: [source] }).mockReturnValueOnce(refresh)
  render(<RemoteHostDesktop client={{ desktop: request } as unknown as RemoteClient} active />)
  await screen.findByText('选择显示器或窗口开始观看')
  fireEvent.mouseDown(screen.getByRole('combobox', { name: '画面来源' }))
  fireEvent.click(await screen.findByText('显示器 A'))
  await screen.findByText('测试观看器')
  fireEvent.click(screen.getByRole('button', { name: '刷新来源' }))
  fireEvent.click(screen.getByRole('button', { name: '停止观看' }))
  expect(screen.queryByText('测试观看器')).not.toBeInTheDocument()
  await act(async () => revoke())
  expect(await screen.findByText('无法读取设备桌面，请确认被控端已允许共享。')).toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: '画面来源' })).toBeDisabled()
})

test('Core 提供的备用名称原样显示，选择仍绑定来源身份', async () => {
  const request = vi.fn(async () => ({ sources: [
    create(DesktopSourceSchema, {
      target: create(DesktopTargetSchema, { kind: 'host_desktop', instanceId: 'core', sourceId: 'second', sourceKind: 'screen', sourceGeneration: 3n }),
      title: 'Display 12',
    }),
    create(DesktopSourceSchema, {
      target: create(DesktopTargetSchema, { kind: 'host_desktop', instanceId: 'core', sourceId: 'first', sourceKind: 'screen', sourceGeneration: 2n }),
      title: 'Display 7',
    }),
  ] }))
  render(<RemoteHostDesktop client={{ desktop: request } as unknown as RemoteClient} active />)
  await waitFor(() => expect(request).toHaveBeenCalled())
  fireEvent.mouseDown(screen.getByRole('combobox', { name: '画面来源' }))
  expect(await screen.findByText('Display 7')).toBeInTheDocument()
  fireEvent.click(await screen.findByText('Display 12'))
  expect(await screen.findByText('测试观看器')).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: '设备桌面' })).getByTitle('Display 12')).toBeInTheDocument()
  expect(fixture.target.mock.lastCall?.[0]).toMatchObject({ sourceId: 'second', sourceGeneration: 3n })
  act(() => { fixture.target.mock.lastCall?.[1]('remote_forbidden') })
  expect(screen.queryByText('测试观看器')).not.toBeInTheDocument()
  expect(screen.getByText('无法读取设备桌面，请确认被控端已允许共享。')).toBeInTheDocument()
})
