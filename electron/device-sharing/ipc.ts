import { BrowserWindow, dialog, shell, type IpcMain, type IpcMainInvokeEvent, type OpenDialogOptions } from 'electron'
import { dirname, isAbsolute, normalize } from 'node:path'
import { deviceShareChannels as channels, deviceShareTextBytes, isTransferCompletionOperation, isTransferNoticeScope, type DeviceShareAudience, type DeviceShareFileKind, type DeviceSharePublish, type DeviceShareRef, type DeviceShareSelection, type DeviceShareTextEdit, type TransferCompletionTarget } from '#common/contracts'
import { RemoteCore, RemoteCoreError, result, validId } from '../remoteControl/core'
import { previewSelectedText } from './textPreview'

const base = '/device-shares'
const maxFiles = 128

interface Options {
  ipc: IpcMain
  core: RemoteCore
  trusted: (event: IpcMainInvokeEvent) => boolean
  warn: (code: string) => void
}

interface Selection {
  id: string
  owner: number
  generation: string
  kind: DeviceShareFileKind
  dispose(): void
}

function invalid(): never {
  throw new RemoteCoreError('share_invalid_request')
}

function id(value: unknown): string {
  return validId(value) ? value : invalid()
}

function ids(value: unknown, max: number): string[] {
  if (!Array.isArray(value) || !value.every(validId) || value.length > max || new Set(value).size !== value.length) invalid()
  return value
}

function audience(value: DeviceShareAudience): DeviceShareAudience {
  if (!value || typeof value.all !== 'boolean') invalid()
  const devices = ids(value.device_ids ?? [], 256)
  if (!value.all && !devices.length) invalid()
  return { all: value.all, device_ids: value.all ? [] : devices }
}

function reference(value: DeviceShareRef): DeviceShareRef {
  if (!value) invalid()
  return { source_id: id(value.source_id), share_id: id(value.share_id), version: value.version === undefined ? undefined : id(value.version) }
}

export function registerDeviceSharingIPC({ ipc, core, trusted, warn }: Options) {
  let selecting = false
  let selection: Selection | undefined
  const watches = new Map<string, { generation: string; id: string; cancel: AbortController }>()

  function assertSender(event: IpcMainInvokeEvent) {
    if (event.sender.isDestroyed() || !trusted(event)) throw new RemoteCoreError('share_sender_not_allowed')
  }

  function handle<Args extends unknown[]>(channel: string, operation: (generation: string, event: IpcMainInvokeEvent, ...args: Args) => unknown) {
    ipc.handle(channel, (event, generation: unknown, ...args: Args) => result(async () => {
      assertSender(event)
      return operation(id(generation), event, ...args)
    }))
  }

  async function selectPaths<T>(event: IpcMainInvokeEvent, properties: OpenDialogOptions['properties'], accept: (paths: string[]) => T | Promise<T>): Promise<T | null> {
    if (selecting) throw new RemoteCoreError('share_picker_busy')
    const owner = BrowserWindow.fromWebContents(event.sender)
    if (!owner?.isFocused()) throw new RemoteCoreError('share_sender_not_allowed')
    selecting = true
    try {
      const chosen = await dialog.showOpenDialog(owner, { properties })
      assertSender(event)
      return chosen.canceled || !chosen.filePaths.length ? null : await accept(chosen.filePaths)
    } finally {
      selecting = false
    }
  }

  async function release(grantID: string) {
    try {
      await core.request(`/local-file-grants/${encodeURIComponent(grantID)}`, undefined, 'DELETE')
    } catch {
      warn('share_file_grant_release_failed')
    }
  }

  handle(channels.view, generation => core.request(`${base}?generation=${encodeURIComponent(generation)}`))
  handle(channels.status, generation => core.request(
    `${base}/status?generation=${encodeURIComponent(generation)}`, undefined, 'GET', AbortSignal.timeout(4_000),
  ))
  handle(channels.refresh, generation => core.request(`${base}/refresh`, { generation }))
  async function readOwned(generation: string, event: IpcMainInvokeEvent, scope: string, requestID: string,
    read: (signal: AbortSignal) => Promise<unknown>) {
    const owner = `${event.sender.id}/${scope}`
    const request = { generation, id: id(requestID), cancel: new AbortController() }
    watches.get(owner)?.cancel.abort()
    watches.set(owner, request)
    const gone = () => request.cancel.abort()
    event.sender.once('destroyed', gone)
    event.sender.once('render-process-gone', gone)
    try {
      return await read(request.cancel.signal)
    } finally {
      event.sender.removeListener('destroyed', gone)
      event.sender.removeListener('render-process-gone', gone)
      if (watches.get(owner) === request) watches.delete(owner)
    }
  }
  function registerStop(channel: string, scope: string) {
    handle(channel, (generation, event, requestID: string) => {
      const request = watches.get(`${event.sender.id}/${scope}`)
      if (request && request.generation === generation && request.id === id(requestID)) request.cancel.abort()
    })
  }
  function registerWatch(start: string, stop: string, path: string) {
    handle(start, (generation, event, watchID: string, after?: string) => {
      const query = new URLSearchParams({ generation })
      if (after !== undefined) query.set('after', id(after))
      return readOwned(generation, event, path, watchID, signal => core.request(`${base}/${path}?${query}`, undefined, 'GET', signal))
    })
    registerStop(stop, path)
  }
  registerWatch(channels.watchPeers, channels.stopPeerWatch, 'peers')
  registerWatch(channels.watchCatalog, channels.stopCatalogWatch, 'catalog/changes')

  handle(channels.pick, async (generation, event, kind: DeviceShareFileKind): Promise<DeviceShareSelection | null> => {
    if (kind !== 'text_file' && kind !== 'files') invalid()
    return selectPaths(event, kind === 'files' ? ['openFile', 'multiSelections'] : ['openFile'], async paths => {
      if (paths.length > (kind === 'files' ? maxFiles : 1)) throw new RemoteCoreError('share_file_selection_invalid')
      const grant = await core.request<{ id: string; expires_at: string; items: { name: string; size?: number; kind: string }[] }>('/local-file-grants', { source: 'picker', paths })
      const grantID = id(grant.id)
      let text: DeviceShareSelection['text']
      try {
        assertSender(event)
        if (grant.items.length !== paths.length || grant.items.some(item => item.kind !== 'file')) throw new RemoteCoreError('share_file_selection_invalid')
        if (kind === 'text_file') text = await previewSelectedText(paths[0])
        assertSender(event)
      } catch (error) {
        await release(grantID)
        throw error
      }
      selection?.dispose()
      const sender = event.sender
      const expiresAt = Date.parse(grant.expires_at)
      const timeout = Number.isFinite(expiresAt) ? Math.max(0, Math.min(expiresAt - Date.now(), 600_000)) : 600_000
      // Renderer 仅持有选择的文件名和授权 ID。主进程按窗口、账号代次及类型核验消费。
      const dispose = () => {
        if (selection?.id !== grantID) return
        selection = undefined
        clearTimeout(timer)
        sender.removeListener('destroyed', dispose)
        sender.removeListener('render-process-gone', dispose)
        sender.removeListener('did-start-navigation', navigation)
        void release(grantID)
      }
      const navigation = (_event: unknown, _url: string, inPlace: boolean, mainFrame: boolean) => {
        if (!inPlace && mainFrame) dispose()
      }
      const timer = setTimeout(dispose, timeout)
      timer.unref()
      selection = { id: grantID, generation, owner: sender.id, kind, dispose }
      sender.once('destroyed', dispose)
      sender.once('render-process-gone', dispose)
      sender.on('did-start-navigation', navigation)
      return { id: grantID, files: grant.items.map(item => ({ name: item.name, size: item.size ?? 0 })), text }
    })
  })

  handle(channels.release, (generation, event, grantID: string) => {
    if (selection?.id === id(grantID) && selection.generation === generation && selection.owner === event.sender.id) selection.dispose()
  })

  handle(channels.publish, async (generation, event, input: DeviceSharePublish) => {
    if (!input || ![1, 24, 168].includes(input.ttl_hours)) invalid()
    const body = { generation, kind: input.kind, request_id: id(input.request_id), audience: audience(input.audience), ttl_hours: input.ttl_hours }
    if (input.kind === 'text') {
      if (typeof input.text !== 'string' || !input.text || Buffer.byteLength(input.text, 'utf8') > deviceShareTextBytes) invalid()
      return core.request(`${base}/publish`, { ...body, text: input.text })
    }
    const grant = selection
    if (!grant || grant.id !== id(input.selection_id) || grant.owner !== event.sender.id || grant.generation !== generation || grant.kind !== input.kind) {
      throw new RemoteCoreError('share_file_selection_invalid')
    }
    // Core 消费一次性授权。保留短期选择凭据，以便 IPC 回执丢失后用相同请求 ID 重查。
    return core.request(`${base}/publish`, { ...body, grant_id: grant.id })
  })

  handle(channels.visibility, (generation, _event, shareID: string, value: DeviceShareAudience) => core.request(
    `${base}/${encodeURIComponent(id(shareID))}/visibility`, { generation, audience: audience(value) }, 'PATCH',
  ))
  handle(channels.revoke, (generation, _event, shareID: string) => core.request(
    `${base}/${encodeURIComponent(id(shareID))}?generation=${encodeURIComponent(generation)}`, undefined, 'DELETE',
  ))
  registerStop(channels.stopDetailRead, 'detail')
  handle(channels.inspect, (generation, event, item: DeviceShareRef, requestID?: string) => {
    const body = { generation, ...reference(item) }
    if (requestID === undefined) return core.request(`${base}/inspect`, body)
    return readOwned(generation, event, 'detail', requestID, signal => core.request(`${base}/inspect`, body, 'POST', signal))
  })
  handle(channels.readText, (generation, event, item: DeviceShareRef, offset?: string, requestID?: string) => {
    if (offset !== undefined && (typeof offset !== 'string' || !/^\d{1,19}$/.test(offset))) invalid()
    const body = { generation, ...reference(item), offset }
    if (requestID === undefined) return core.request(`${base}/read-text`, body)
    return readOwned(generation, event, 'detail', requestID, signal => core.request(`${base}/read-text`, body, 'POST', signal))
  })
  handle(channels.editText, (generation, _event, shareID: string, value: DeviceShareTextEdit) => {
    if (!value || typeof value.text !== 'string' || !value.text || Buffer.byteLength(value.text, 'utf8') > deviceShareTextBytes) invalid()
    return core.request(`${base}/${encodeURIComponent(id(shareID))}/text`, {
      generation, request_id: id(value.request_id), expected_version: id(value.expected_version), text: value.text,
      audience: value.audience === undefined ? undefined : audience(value.audience),
    }, 'PATCH')
  })
  handle(channels.download, async (generation, event, item: DeviceShareRef, requestID: string, files?: string[]) => {
    const input = { generation, ...reference(item), request_id: id(requestID), file_ids: files === undefined ? undefined : ids(files, maxFiles) }
    if (input.file_ids?.length === 0) invalid()
    const directory = await selectPaths(event, ['openDirectory', 'createDirectory'], paths => paths[0])
    return directory ? core.request(`${base}/download`, { ...input, directory }) : null
  })
  handle(channels.taskAction, (generation, _event, taskID: string, action: string) => {
    if (!['pause', 'resume', 'cancel', 'reconcile'].includes(action)) invalid()
    return core.request(`${base}/tasks/${encodeURIComponent(id(taskID))}/action`, { generation, action })
  })
  handle(channels.deleteTask, (generation, _event, taskID: string) => core.request(
    `${base}/tasks/${encodeURIComponent(id(taskID))}?generation=${encodeURIComponent(generation)}`, undefined, 'DELETE',
  ))
  handle(channels.revealTask, async (generation, event, taskID: string, fileID?: string) => {
    const query = new URLSearchParams({ generation })
    if (fileID !== undefined) query.set('file_id', id(fileID))
    const location = await core.request<{ directory: string; file?: string }>(
      `${base}/tasks/${encodeURIComponent(id(taskID))}/location?${query}`,
    )
    assertSender(event)
    return revealLocation(location)
  })
  handle(channels.revealCompletion, async (generation, event, target: TransferCompletionTarget) => {
    if (target?.kind !== 'device_transfer' || !isTransferCompletionOperation(target.operation) ||
      !isTransferNoticeScope(target.scope)) invalid()
    const query = new URLSearchParams({ generation, scope: target.scope, operation: target.operation })
    const location = await core.request<{ directory: string; file?: string }>(
      `/device-transfer-completions/${encodeURIComponent(id(target.transfer_id))}/location?${query}`,
    )
    assertSender(event)
    return revealLocation(location)
  })
}

async function revealLocation(location: { directory: string; file?: string }) {
  if (!location || typeof location.directory !== 'string' || !isAbsolute(location.directory)) {
    throw new RemoteCoreError('share_location_unavailable')
  }
  if (location.file) {
    if (typeof location.file !== 'string' || !isAbsolute(location.file) || dirname(location.file) !== normalize(location.directory)) {
      throw new RemoteCoreError('share_location_unavailable')
    }
    shell.showItemInFolder(location.file)
    return { selected: true }
  }
  if (await shell.openPath(location.directory)) throw new RemoteCoreError('share_location_unavailable')
  return { selected: false }
}
