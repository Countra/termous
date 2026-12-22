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

function display(sourceId: string, sourceGeneration = 1n) {
  return create(DesktopSourceSchema, {
    target: create(DesktopTargetSchema, { kind: 'host_desktop', instanceId: 'core', sourceId, sourceKind: 'screen', sourceGeneration }),
    title: sourceId,
  })
}

async function refreshSources() {
  const button = screen.getByRole('button', { name: '刷新来源' })
  await waitFor(() => {
    expect(button).toBeEnabled()
    expect(button).not.toHaveClass('ant-btn-loading')
  })
  fireEvent.click(button)
}

test('离开页面后迟到的来源不触发连接，重新进入只使用本次结果', async () => {
  let finish!: (result: { sources: ReturnType<typeof display>[] }) => void
  const request = vi.fn().mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    .mockResolvedValue({ sources: [display('current')] })
  const client = { desktop: request } as unknown as RemoteClient
  const view = render(<RemoteHostDesktop client={client} active />)
  expect(screen.getByRole('heading', { name: '正在获取画面来源' })).toBeVisible()
  expect(screen.queryByText('选择画面来源')).toBeNull()
  view.rerender(<RemoteHostDesktop client={client} active={false} />)
  await act(async () => finish({ sources: [display('old')] }))
  expect(fixture.target).not.toHaveBeenCalled()
  view.rerender(<RemoteHostDesktop client={client} active />)
  await screen.findByText('测试观看器')
  expect(fixture.target.mock.lastCall?.[0]).toMatchObject({ sourceId: 'current' })
  expect(request).toHaveBeenCalledTimes(2)
})

test('获取首屏期间窗口进入后台，保留有效列表但不主动打开画面', async ({ onTestFinished }) => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  onTestFinished(() => hidden.mockRestore())
  const request = vi.fn(async () => {
    hidden.mockReturnValue(true)
    return { sources: [display('first')] }
  })
  render(<RemoteHostDesktop client={{ desktop: request } as unknown as RemoteClient} active />)
  await screen.findByText('选择显示器或窗口开始观看')
  expect(screen.getByRole('combobox', { name: '画面来源' })).toBeEnabled()
  expect(fixture.target).not.toHaveBeenCalled()
})

test.each([true, false])('恢复原屏优先于首屏且不按名称回退，来源代次匹配为 %s', async matches => {
  const sources = [display('first'), display('second')]
  const pendingDesktop = {
    attachmentId: 'previous', sessionId: '', generation: 0n,
    target: display('second', matches ? 1n : 2n).target, deadline: performance.now() + 60_000,
  }
  const client = { desktop: vi.fn().mockResolvedValue({ sources }), pendingDesktop } as unknown as RemoteClient
  render(<RemoteHostDesktop client={client} active />)
  if (matches) {
    await screen.findByText('测试观看器')
    expect(fixture.target.mock.calls[0][0]).toBe(sources[1].target)
    expect(client.pendingDesktop).toBe(pendingDesktop)
  } else {
    await screen.findByText('原画面来源已不可用，请重新选择。')
    expect(client.pendingDesktop).toBeUndefined()
    await refreshSources()
    expect(client.desktop).toHaveBeenCalledTimes(2)
    await screen.findByText('选择显示器或窗口开始观看')
    expect(fixture.target).not.toHaveBeenCalled()
  }
})

test('手动停止后刷新到新的可用显示器也不自动连接', async () => {
  const request = vi.fn().mockResolvedValueOnce({ sources: [display('first')] }).mockResolvedValue({ sources: [display('new')] })
  render(<RemoteHostDesktop client={{ desktop: request } as unknown as RemoteClient} active />)
  await screen.findByText('测试观看器')
  fireEvent.click(screen.getByRole('button', { name: '停止观看' }))
  await refreshSources()
  await screen.findByText('选择显示器或窗口开始观看')
  expect(screen.queryByText('测试观看器')).toBeNull()
  expect(request).toHaveBeenCalledTimes(2)
})

test('进入设备桌面直接观看第一台显示器，切换种类后由用户自行选择', async () => {
  const request = vi.fn(async ({ sourceKind }: { sourceKind: string }) => ({ sources: [create(DesktopSourceSchema, {
    target: create(DesktopTargetSchema, { kind: 'host_desktop', instanceId: 'core', sourceId: sourceKind, sourceKind, sourceGeneration: 3n }),
    title: sourceKind === 'screen' ? '显示器 A' : '测试窗口', readOnly: sourceKind === 'window',
  })] }))
  render(<RemoteHostDesktop client={{ desktop: request } as unknown as RemoteClient} active />)
  await waitFor(() => expect(request).toHaveBeenCalledWith({ action: 'sources', sourceKind: 'screen', continuityVersion: 1 }))
  expect(await screen.findByText('测试观看器')).toBeInTheDocument()
  expect(request).toHaveBeenCalledTimes(1)
  expect(fixture.target.mock.lastCall?.[0]).toMatchObject({ instanceId: 'core', sourceId: 'screen', sourceGeneration: 3n })
  fireEvent.mouseDown(screen.getByRole('combobox', { name: '来源类型' }))
  fireEvent.click(screen.getByText('窗口（只读）'))
  await waitFor(() => expect(request).toHaveBeenLastCalledWith({ action: 'sources', sourceKind: 'window', continuityVersion: 1 }))
  await screen.findByText('选择显示器或窗口开始观看')
  expect(screen.queryByText('测试观看器')).not.toBeInTheDocument()
  expect(screen.getByText('窗口仅供观看，无法控制。')).toBeInTheDocument()
  fireEvent.mouseDown(screen.getByRole('combobox', { name: '来源类型' }))
  fireEvent.click(await screen.findByText('显示器'))
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3))
  await screen.findByText('选择显示器或窗口开始观看')
  expect(screen.queryByText('测试观看器')).not.toBeInTheDocument()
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
  await screen.findByText('测试观看器')
  const target = fixture.target.mock.lastCall?.[0]
  await refreshSources()
  await screen.findByTitle('显示器 B')
  expect(fixture.target.mock.lastCall?.[0]).toBe(target)
  await refreshSources()
  expect(request).toHaveBeenCalledTimes(3)
  await screen.findByText('无法获取画面来源，请重试。')
  expect(screen.getByText('测试观看器')).toBeInTheDocument()
  await refreshSources()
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
  await screen.findByText('测试观看器')
  await refreshSources()
  expect(request).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByRole('button', { name: '停止观看' }))
  expect(screen.queryByText('测试观看器')).not.toBeInTheDocument()
  await act(async () => revoke())
  expect(await screen.findByText('无法读取设备桌面，请确认被控端已允许共享。')).toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: '画面来源' })).toBeDisabled()
})

test('按 Core 返回顺序打开第一屏，保留备用名称并支持切换到其他显示器', async () => {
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
  expect(await screen.findByText('测试观看器')).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: '设备桌面' })).getByTitle('Display 12')).toBeInTheDocument()
  expect(fixture.target.mock.lastCall?.[0]).toMatchObject({ sourceId: 'second', sourceGeneration: 3n })
  fireEvent.mouseDown(screen.getByRole('combobox', { name: '画面来源' }))
  fireEvent.click(await screen.findByText('Display 7'))
  await waitFor(() => expect(fixture.target.mock.lastCall?.[0]).toMatchObject({ sourceId: 'first', sourceGeneration: 2n }))
  expect(request).toHaveBeenCalledTimes(1)
  act(() => { fixture.target.mock.lastCall?.[1]('remote_forbidden') })
  expect(screen.queryByText('测试观看器')).not.toBeInTheDocument()
  expect(screen.getByText('无法读取设备桌面，请确认被控端已允许共享。')).toBeInTheDocument()
})
