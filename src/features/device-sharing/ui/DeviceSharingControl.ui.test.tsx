import { App, ConfigProvider } from 'antd'
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DeviceShareCatalogWatch, DeviceShareConnectionStatus, DeviceShareItem, DeviceSharePeerRoster, DeviceShareSelection, DeviceShareTask, DeviceShareView, DeviceSharingBridge, RemoteResult } from '#common/contracts'
import { changeLanguage } from '#shared/i18n'
import { contextActionMenuPopupClassName } from '#shared/ui'
import { useDeviceShares } from '../model/useDeviceShares'
import { DeviceSharingControl } from './DeviceSharingControl'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(finish => { resolve = finish })
  return { promise, resolve }
}

function view(title?: string, kind: 'text' | 'file' = 'text'): RemoteResult<DeviceShareView> {
  return { ok: true, value: { available: true, peers: [], published: [], tasks: [], received: title ? [{
    id: 'sample', source_id: 'device', version: '1', kind, state: 'ready', title, size: '5', count: 1,
    created_at: '2026-12-07T00:00:00Z', expires_at: '2026-12-08T00:00:00Z',
  }] : [] } }
}

function mount(generation: string) {
  return <ConfigProvider theme={{ token: { motion: false } }}><App>
    <DeviceSharingControl generation={generation} signedIn onOpenAccount={() => undefined} />
  </App></ConfigProvider>
}

describe('设备共享工作区', () => {
  beforeEach(() => changeLanguage('en-US'))
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('应用目录通知，并防止手动刷新的旧响应恢复已撤回条目', async () => {
    const snapshot = view('Ready document', 'file')
    if (!snapshot.ok) throw new Error('expected fixture')
    snapshot.value.catalog_watch = true
    const ready = deferred<RemoteResult<DeviceShareCatalogWatch>>()
    const removed = deferred<RemoteResult<DeviceShareCatalogWatch>>()
    const waiting = deferred<RemoteResult<DeviceShareCatalogWatch>>()
    const watchCatalog = vi.fn()
      .mockReturnValueOnce(ready.promise)
      .mockReturnValueOnce(removed.promise)
      .mockReturnValue(waiting.promise)
    const stopCatalogWatch = vi.fn(async () => ({ ok: true }))
    const refresh = vi.fn(async () => snapshot)
    const initial = { ...snapshot.value, received: [] }
    vi.stubGlobal('termous', { deviceSharing: { view: async () => ({ ok: true, value: initial }), refresh, watchCatalog, stopCatalogWatch } })
    const user = userEvent.setup()
    const mounted = render(mount('cloud_current'))
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    await waitFor(() => expect(watchCatalog).toHaveBeenCalledTimes(1))
    ready.resolve({ ok: true, value: { cursor: 'ready', catalog: { peers: [], received: snapshot.value.received, sources: [] } } })
    await waitFor(() => expect(watchCatalog).toHaveBeenCalledWith('cloud_current', expect.any(String), 'ready'))
    await waitFor(() => expect(screen.getByText('Ready document')).toBeVisible())
    removed.resolve({ ok: true, value: { cursor: 'removed', catalog: { peers: [], received: [], sources: [] } } })
    await waitFor(() => expect(screen.queryByText('Ready document')).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Refresh shares' }))
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Ready document')).not.toBeInTheDocument()
    mounted.unmount()
    expect(stopCatalogWatch).toHaveBeenCalledWith('cloud_current', expect.any(String))
  })

  it('任务快照不会清除目录刷新状态或错误', async () => {
    const snapshot = view()
    if (!snapshot.ok) throw new Error('测试快照缺失')
    snapshot.value.catalog_watch = true
    const manual = deferred<RemoteResult<DeviceShareView>>()
    const catalog = deferred<RemoteResult<DeviceShareCatalogWatch>>()
    const bridge: Parameters<typeof useDeviceShares>[0] = {
      view: async () => snapshot,
      refresh: () => manual.promise,
      watchCatalog: () => catalog.promise,
      stopCatalogWatch: async () => ({ ok: true, value: undefined }),
    }
    const { result } = renderHook(() => useDeviceShares(bridge, 'cloud_current'))
    await waitFor(() => expect(result.current.view?.available).toBe(true))

    act(() => { void result.current.refresh() })
    await act(async () => { await result.current.synchronize() })
    expect(result.current.refreshing).toBe(true)
    await act(async () => manual.resolve({ ok: false, code: 'share_source_offline' }))
    await act(async () => { await result.current.synchronize() })
    expect(result.current.refreshing).toBe(false)
    expect(result.current.directoryError).toBe('share_source_offline')
  })

  it('在工具栏悬停预览共享连接，固定后可用键盘或点击外部收起', async () => {
    const rates = { upload_bytes_per_second: 12 * 1024 * 1024, download_bytes_per_second: 2 * 1024 * 1024 }
    const activity: DeviceShareConnectionStatus = {
      ...rates, signaling_online: true, connections: [{
        ...rates, device_id: 'peer', device_name: 'Studio laptop', state: 'connected', path: 'mixed',
      }],
    }
    const status = vi.fn<DeviceSharingBridge['status']>(async () => ({ ok: true, value: activity }))
    const refresh = vi.fn(async () => view())
    vi.stubGlobal('termous', { deviceSharing: { status, refresh } })
    const user = userEvent.setup()
    render(mount('cloud_current'))
    const trigger = screen.getByRole('button', { name: 'Sharing' })
    await waitFor(() => expect(trigger).toHaveAttribute('data-phase', 'transferring'))
    expect(status).toHaveBeenCalledWith('cloud_current')
    expect(refresh).not.toHaveBeenCalled()
    await user.click(trigger)
    expect(await screen.findByRole('tab', { name: 'Transfers' })).toHaveAttribute('aria-selected', 'true')
    const button = screen.getByRole('button', { name: 'Sharing connections' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('region', { name: 'Sharing connections' })).not.toBeInTheDocument()

    await user.hover(button)
    const connections = await screen.findByRole('region', { name: 'Sharing connections' })
    await waitFor(() => expect(connections).toBeVisible())
    expect(within(connections).getAllByText('12 MB/s')).toHaveLength(2)
    expect(within(connections).getAllByText('2.0 MB/s')).toHaveLength(2)
    expect(within(connections).getByText('1 device')).toBeVisible()
    expect(within(connections).getAllByRole('listitem')).toHaveLength(1)
    expect(within(connections).getByText('Studio laptop')).toBeVisible()
    expect(within(connections).getByText('Direct + relay')).toBeVisible()
    await user.click(button)
    await user.unhover(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    await user.click(screen.getByRole('tab', { name: 'Transfers' }))
    await waitFor(() => {
      expect(button).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByRole('region', { name: 'Sharing connections' })).not.toBeInTheDocument()
    })

    button.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.getByRole('region', { name: 'Sharing connections' })).toHaveFocus())
    await user.keyboard('{Escape}')
    await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'false'))
    expect(button).toHaveFocus()
    expect(screen.getByRole('dialog', { name: 'Sharing' })).toBeVisible()
  })

  it('在独立的传输历史内定位完成文件并确认删除记录', async () => {
    const baseTask = { source_id: 'peer', share_id: 'share', bytes: '12', total_bytes: '12' }
    let tasks: DeviceShareTask[] = [
      { ...baseTask, id: 'active', name: 'Transferring file', state: 'running', path: 'direct', transport_policy: 'auto' },
      { ...baseTask, id: 'done', name: 'Original file', state: 'completed', saved_files: [{ id: 'file', name: 'Actual file (1).txt' }] },
      { ...baseTask, id: 'cancelled', name: 'Canceled file', state: 'cancelled' },
    ]
    const snapshot = (): RemoteResult<DeviceShareView> => ({
      ok: true, value: { available: true, peers: [], published: [], received: [], tasks },
    })
    const revealTask = vi.fn<DeviceSharingBridge['revealTask']>(async () => ({ ok: true, value: { selected: true } }))
    const deleteTask = vi.fn<DeviceSharingBridge['deleteTask']>(async (_generation, id) => {
      tasks = tasks.filter(task => task.id !== id)
      return { ok: true, value: { deleted: true } }
    })
    vi.stubGlobal('termous', { deviceSharing: { view: async () => snapshot(), refresh: async () => snapshot(), revealTask, deleteTask } })
    const user = userEvent.setup()
    render(mount('cloud_current'))
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    await user.click(await screen.findByRole('tab', { name: 'Transfers' }))
    expect(screen.getByText('Transferring file')).toBeVisible()
    expect(screen.getByRole('button', { name: /Actual path Direct/ })).toHaveAttribute('data-path', 'direct')
    expect(screen.queryByText('Canceled file')).not.toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'In progress (1)' })).toBeChecked()
    const historyFilter = screen.getByRole('radio', { name: 'History (2)' })
    await user.click(screen.getByText('History (2)', { exact: true }))
    expect(historyFilter).toBeChecked()
    const row = screen.getByText('Actual file (1).txt').closest('li')!
    await user.click(within(row).getByRole('button', { name: 'Open folder' }))
    expect(revealTask).toHaveBeenCalledWith('cloud_current', 'done', undefined)
    await user.click(within(row).getByRole('button', { name: 'Transfer actions' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete record' }))
    const title = await screen.findByRole('heading', { name: 'Delete this transfer record?' })
    const confirmation = title.closest<HTMLElement>('[role="dialog"]')!
    expect(within(confirmation).getByText('Saved files will be kept.')).toBeInTheDocument()
    expect(deleteTask).not.toHaveBeenCalled()
    await user.click(within(confirmation).getByRole('button', { name: 'Delete record' }))
    await waitFor(() => expect(screen.queryByText('Actual file (1).txt')).not.toBeInTheDocument())
    expect(deleteTask).toHaveBeenCalledWith('cloud_current', 'done')
    expect(screen.getByText('Canceled file')).toBeVisible()
  })

  it('多文件定位与删除记录在同一菜单内，并按文件 ID 定位', async () => {
    const revealTask = vi.fn<DeviceSharingBridge['revealTask']>(async () => ({ ok: true, value: { selected: true } }))
    const refresh = (): RemoteResult<DeviceShareView> => ({ ok: true, value: {
      available: true, peers: [], published: [], received: [], tasks: [{
        source_id: 'peer', share_id: 'share', id: 'done', state: 'completed', name: 'Shared files',
        bytes: '12', total_bytes: '12', saved_files: [{ id: 'notes', name: 'Notes.txt' }, { id: 'archive', name: 'Archive.zip' }],
      }],
    } })
    vi.stubGlobal('termous', { deviceSharing: { refresh: async () => refresh(), revealTask } })
    const user = userEvent.setup()
    render(mount('cloud_current'))
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    await user.click(await screen.findByRole('tab', { name: 'Transfers' }))
    const overflow = screen.getByRole('button', { name: 'Transfer actions' })
    await user.click(overflow)
    const file = await screen.findByRole('menuitem', { name: 'Archive.zip' })
    const menu = screen.getByRole('menu')
    expect(menu.closest('.ant-dropdown')).toHaveClass(contextActionMenuPopupClassName)
    expect(menu).toContainElement(file)
    expect(within(menu).getByRole('menuitem', { name: 'Delete record' })).toBeInTheDocument()
    await user.click(file)
    expect(revealTask).toHaveBeenCalledExactlyOnceWith('cloud_current', 'done', 'archive')
    expect(overflow).toHaveAttribute('aria-expanded', 'false')
  })

  it('按任务阶段展示接收速度和预计时间，兼容旧快照', async () => {
    const task = { source_id: 'peer', share_id: 'share', bytes: '4', total_bytes: '12', state: 'running' }
    const tasks: DeviceShareTask[] = [
      { ...task, id: 'receiving', name: 'Receiving file', speed_bps: 1024, receive_speed_bps: 0 },
      { ...task, id: 'estimate', name: 'Active file', receive_speed_bps: 2048, remaining_seconds: 65 },
      { ...task, id: 'checkpoint', name: 'On disk', phase: 'checkpointing', receive_speed_bps: 1024, remaining_seconds: 10 },
      { ...task, id: 'legacy', name: 'Legacy file', speed_bps: 1024 },
    ]
    let snapshotAvailable = true
    const snapshot = (): RemoteResult<DeviceShareView> => snapshotAvailable ? ({
      ok: true, value: { available: true, peers: [], published: [], received: [], tasks },
    }) : { ok: false, code: 'remote_request_failed' }
    vi.stubGlobal('termous', { deviceSharing: { view: async () => snapshot(), refresh: async () => snapshot() } })
    const user = userEvent.setup()
    render(mount('cloud_current'))
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    await user.click(await screen.findByRole('tab', { name: 'Transfers' }))
    expect(screen.getByText('Receiving at 0 B/s')).toBeVisible()
    expect(screen.getByText('Confirming writes')).toBeVisible()
    expect(screen.getByText('1.0 KB/s')).toBeVisible()
    expect(screen.getByText('About 1m 5s left')).toHaveAttribute('datetime', 'PT65S')
    expect(screen.queryByText('About 10s left')).not.toBeInTheDocument()
    expect(screen.queryByText('Receiving at 1.0 KB/s')).not.toBeInTheDocument()

    snapshotAvailable = false
    await user.click(screen.getByRole('button', { name: 'Refresh shares' }))
    await waitFor(() => expect(screen.queryByText('About 1m 5s left')).not.toBeInTheDocument())
    expect(screen.getByText('Active file')).toBeVisible()

    snapshotAvailable = true
    await user.click(screen.getByRole('button', { name: 'Refresh shares' }))
    expect(await screen.findByText('About 1m 5s left')).toBeVisible()
  })

  it('复制草稿选区，并将粘贴文本插入选区且保留其余正文', async () => {
    const writeText = vi.fn(async () => undefined)
    const readText = vi.fn(async () => 'new\r\nline')
    vi.stubGlobal('termous', { deviceSharing: { refresh: async () => view() }, clipboard: { writeText, readText } })
    const user = userEvent.setup()
    render(mount('cloud_current'))
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    await user.click(await screen.findByRole('button', { name: 'New share' }))
    const form = within(screen.getByRole('form', { name: 'New share' }))
    const text = form.getByRole<HTMLTextAreaElement>('textbox', { name: 'Text content' })
    await user.type(text, 'Start old end')
    text.setSelectionRange(6, 9)
    expect(readText).not.toHaveBeenCalled()
    await user.click(form.getByRole('button', { name: 'Copy' }))
    expect(writeText).toHaveBeenCalledExactlyOnceWith('old')
    await user.click(form.getByRole('button', { name: 'Paste' }))
    expect(text).toHaveValue('Start new\nline end')
    expect(text.selectionStart).toBe(14)
    expect(text).toHaveFocus()
  })

  it('账号换代后丢弃旧目录响应', async () => {
    const old = deferred<RemoteResult<DeviceShareView>>()
    const refresh = vi.fn<DeviceSharingBridge['refresh']>(generation => generation === 'cloud_old'
      ? old.promise
      : Promise.resolve(view('New account item')))
    const readView: DeviceSharingBridge['view'] = async generation => view(generation === 'cloud_old' ? 'Cached item' : undefined)
    vi.stubGlobal('termous', { deviceSharing: { view: readView, refresh } })
    const user = userEvent.setup()
    const ui = render(mount('cloud_old'))
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledWith('cloud_old'))
    expect(await screen.findByText('Cached item')).toBeInTheDocument()
    ui.rerender(mount('cloud_new'))
    expect(screen.queryByText('Cached item')).not.toBeInTheDocument()
    // 弹窗入场时目录按钮已挂载，但其父容器可能仍然透明。
    await waitFor(() => expect(screen.getByRole('button', { name: /New account item/ })).toBeVisible())
    expect(refresh).toHaveBeenCalledWith('cloud_new')

    await act(async () => old.resolve(view('Old account item')))
    expect(screen.queryByText('Old account item')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /New account item/ })).toBeVisible()
  })

  it('关闭窗口后释放迟到的原生文件授权', async () => {
    const selected = deferred<RemoteResult<DeviceShareSelection | null>>()
    const pick = vi.fn<DeviceSharingBridge['pick']>(() => selected.promise)
    const release = vi.fn<DeviceSharingBridge['release']>(async () => ({ ok: true, value: undefined }))
    vi.stubGlobal('termous', { deviceSharing: { refresh: async () => view(), pick, release } })
    const user = userEvent.setup()
    const ui = render(mount('cloud_current'))
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    await user.click(await screen.findByRole('button', { name: 'New share' }))
    await user.click(within(screen.getByRole('form', { name: 'New share' })).getByRole('button', { name: 'Import text' }))
    expect(pick).toHaveBeenCalledWith('cloud_current', 'text_file')
    ui.unmount()

    await act(async () => selected.resolve({ ok: true, value: { id: 'grant', files: [{ name: 'fixture.txt', size: 5 }] } }))
    expect(release).toHaveBeenCalledExactlyOnceWith('cloud_current', 'grant')
  })

  it('把文件正文填入同一编辑器，并在发布前展示所选文件', async () => {
    const pick = vi.fn<DeviceSharingBridge['pick']>(async (_generation, kind) => ({
      ok: true,
      value: kind === 'text_file'
        ? { id: 'text-grant', files: [{ name: 'notes.txt', size: 14 }], text: { text: 'Imported notes', total_bytes: '14', truncated: false } }
        : { id: 'file-grant', files: [{ name: 'example.zip', size: 512 }] },
    }))
    const release = vi.fn<DeviceSharingBridge['release']>(async () => ({ ok: true, value: undefined }))
    const publish = vi.fn<DeviceSharingBridge['publish']>(async () => ({ ok: false, code: 'share_operation_failed' }))
    vi.stubGlobal('termous', { deviceSharing: { refresh: async () => view(), pick, release, publish } })
    const user = userEvent.setup()
    render(mount('cloud_current'))
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    await user.click(await screen.findByRole('button', { name: 'New share' }))
    const form = within(screen.getByRole('form', { name: 'New share' }))
    await user.click(form.getByRole('button', { name: 'Import text' }))
    expect(form.getByRole('textbox')).toHaveValue('Imported notes')
    expect(release).toHaveBeenCalledWith('cloud_current', 'text-grant')
    await user.click(form.getByText('Files', { exact: true }))
    expect(form.getByRole('button', { name: 'Publish' })).toBeDisabled()
    await user.click(form.getByRole('button', { name: 'Select files' }))
    expect(form.getByText('example.zip')).toBeVisible()
    expect(publish).not.toHaveBeenCalled()
    await user.click(form.getByRole('button', { name: 'Publish' }))
    expect(publish).toHaveBeenCalledExactlyOnceWith('cloud_current', expect.objectContaining({ kind: 'files', selection_id: 'file-grant' }))
  })

  it('收到文件条目时读取文件清单并提交所选文件', async () => {
    const inspect = vi.fn<DeviceSharingBridge['inspect']>(async () => ({ ok: true, value: { files: [
      { id: 'small', name: 'notes.txt', size: '5', version: '1' },
      { id: 'large', name: 'archive.bin', size: '10737418240', version: '1' },
    ] } }))
    const download = vi.fn<DeviceSharingBridge['download']>(async () => ({ ok: true, value: null }))
    vi.stubGlobal('termous', { deviceSharing: { refresh: async () => view('Project files', 'file'), inspect, download } })
    const user = userEvent.setup()
    render(mount('cloud_current'))
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    await user.click(await screen.findByRole('button', { name: /Project files/ }))
    expect(inspect).toHaveBeenCalledExactlyOnceWith('cloud_current', { source_id: 'device', share_id: 'sample', version: '1' })
    await user.click(await screen.findByRole('checkbox', { name: /notes.txt/ }))
    await user.click(screen.getByRole('button', { name: 'Download selected files' }))
    expect(download).toHaveBeenCalledExactlyOnceWith('cloud_current', { source_id: 'device', share_id: 'sample', version: '1' }, expect.any(String), ['large'])
  })

  it('保留离线勾选，并把收到上线通知的新设备加入筛选结果', async () => {
    const devices = [
      { id: 'offline', name: 'Spare laptop', online: 'offline', capable: false },
      { id: 'phone', name: 'Phone', online: 'offline', capable: false },
    ]
    const next = deferred<RemoteResult<DeviceSharePeerRoster>>()
    const idle = deferred<RemoteResult<DeviceSharePeerRoster>>()
    const watchPeers = vi.fn<DeviceSharingBridge['watchPeers']>(async (_generation, _watchID, after) => {
      if (after === 'second') return idle.promise
      if (after === 'first') return next.promise
      return { ok: true, value: { cursor: 'first', peers: devices } }
    })
    const stopPeerWatch = vi.fn<DeviceSharingBridge['stopPeerWatch']>(async () => ({ ok: true, value: undefined }))
    const publish = vi.fn<DeviceSharingBridge['publish']>(async () => ({ ok: false, code: 'share_operation_failed' }))
    vi.stubGlobal('termous', { deviceSharing: { refresh: async () => view(), watchPeers, stopPeerWatch, publish } })
    const user = userEvent.setup()
    render(mount('cloud_current'))
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    await user.click(await screen.findByRole('button', { name: 'New share' }))
    const form = within(screen.getByRole('form', { name: 'New share' }))
    await user.type(form.getByRole('textbox', { name: 'Text content' }), 'Shared text')
    await user.click(form.getByRole('radio', { name: 'Selected devices' }))
    await user.click(await form.findByRole('checkbox', { name: /Spare laptop/ }))
    await user.click(form.getByRole('button', { name: 'Online only' }))
    expect(form.getByText('No online devices')).toBeVisible()
    expect(form.queryByRole('checkbox', { name: /Spare laptop/ })).not.toBeInTheDocument()
    await act(async () => next.resolve({ ok: true, value: {
      cursor: 'second', peers: [devices[0], { ...devices[1], online: 'online', capable: true }],
    } }))
    const phone = await form.findByRole('checkbox', { name: /Phone/ })
    expect(phone).not.toBeChecked()
    expect(within(phone.closest('li')!).getByText('Online')).toBeVisible()
    await user.click(form.getByRole('checkbox', { name: 'Select all results' }))
    await user.click(form.getByRole('button', { name: 'Publish' }))
    expect(publish).toHaveBeenCalledWith('cloud_current', expect.objectContaining({
      audience: { all: false, device_ids: ['offline', 'phone'] },
    }))
    await user.click(form.getByRole('button', { name: 'Cancel' }))
    expect(stopPeerWatch).toHaveBeenCalledWith('cloud_current', expect.any(String))
  })

  it('收到的详情随目录轮询加载新版本，并重置正文分段', async () => {
    const timers = vi.spyOn(window, 'setInterval')
    let version = '1'
    const refresh = vi.fn<DeviceSharingBridge['refresh']>(async () => {
      const snapshot = view('Shared notes')
      if (snapshot.ok) snapshot.value.received[0]!.version = version
      return snapshot
    })
    const readText = vi.fn<DeviceSharingBridge['readText']>(async (_generation, reference, offset) => ({ ok: true, value: {
      version: reference.version!, text: reference.version === '2' ? 'Updated body' : offset ? 'Old second section' : 'Old first section',
      total_bytes: '50', truncated: reference.version === '1',
      next_offset: reference.version === '1' && !offset ? '20' : undefined,
    } }))
    vi.stubGlobal('termous', { deviceSharing: { refresh, readText } })
    const user = userEvent.setup()
    render(mount('cloud_current'))
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    await user.click(await screen.findByRole('button', { name: /Shared notes/ }))
    await user.click(await screen.findByRole('button', { name: 'Next section' }))
    expect(await screen.findByDisplayValue('Old second section')).toHaveAttribute('readonly')

    version = '2'
    const poll = timers.mock.calls.find(([, delay]) => delay === 15_000)?.[0]
    expect(poll).toBeTypeOf('function')
    await act(async () => { if (typeof poll === 'function') poll() })
    expect(await screen.findByDisplayValue('Updated body')).toBeVisible()
    expect(screen.queryByDisplayValue('Old second section')).not.toBeInTheDocument()
    expect(readText).toHaveBeenLastCalledWith('cloud_current', { source_id: 'device', share_id: 'sample', version: '2' }, undefined)
  })

  it('从我分享的行菜单同时修改正文和可见范围', async () => {
    const initial = view('Original title')
    if (!initial.ok) throw new Error('无法初始化共享数据')
    const original = { ...initial.value.received[0]!, audience: { all: true, device_ids: [] } }
    let published: DeviceShareItem = original
    const snapshot = (): RemoteResult<DeviceShareView> => ({
      ok: true, value: { ...initial.value, received: [], published: [published], peers: [
        { id: 'tablet', name: 'Tablet', online: 'online', capable: true },
      ] },
    })
    const readText = vi.fn<DeviceSharingBridge['readText']>(async (_generation, reference) => ({ ok: true, value: {
      version: reference.version!, text: reference.version === '2' ? 'Edited text' : 'Initial text', truncated: false, total_bytes: '11',
    } }))
    const editText = vi.fn<DeviceSharingBridge['editText']>(async (_gen, _id, value) => {
      published = { ...original, version: '2', title: 'Updated title', audience: {
        all: value.audience?.all ?? true, device_ids: value.audience?.device_ids ?? [],
      } }
      return { ok: true, value: published }
    })
    vi.stubGlobal('termous', { deviceSharing: { refresh: async () => snapshot(), view: async () => snapshot(), readText, editText } })
    const user = userEvent.setup()
    render(mount('cloud_current'))
    await user.click(screen.getByRole('button', { name: 'Sharing' }))
    await user.click(await screen.findByRole('tab', { name: 'My shares' }))
    await user.click(screen.getByRole('button', { name: 'Share actions' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit share' }))
    const content = await screen.findByRole('textbox', { name: 'Text content' })
    expect(content).toHaveValue('Initial text')
    await user.clear(content)
    await user.type(content, 'Edited text')
    await user.click(screen.getByRole('radio', { name: 'Selected devices' }))
    await user.click(screen.getByRole('checkbox', { name: /Tablet/ }))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(editText).toHaveBeenCalledExactlyOnceWith('cloud_current', 'sample', {
      expected_version: '1', text: 'Edited text', request_id: expect.any(String),
      audience: { all: false, device_ids: ['tablet'] },
    })
    expect(await screen.findByRole('heading', { name: 'Updated title' })).toBeVisible()
    expect(await screen.findByDisplayValue('Edited text')).toBeVisible()
  })
})
