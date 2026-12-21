import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, normalize } from 'node:path'
import { BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent, type OpenDialogOptions } from 'electron'
import { remoteFileTransferCapability, remoteFileTransferChannel, type RemoteTransferDirectory, type RemoteTransferParent } from '#common/contracts'
import { RemoteCore, RemoteCoreError, result, validId } from './core'

const base = '/remote-file-transfers'
const directoryBase = `${base}/directory`
const parentOperations = new Set(['view', 'destination', 'send', 'action', 'reveal', 'delete'])
const directoryOperations = new Set(['directory', 'open_directory', 'choose', 'default'])

export function registerDirectTransferIPC(core: RemoteCore,
  authorize: (event: IpcMainInvokeEvent, generation: string, parent?: RemoteTransferParent) => Promise<void>,
  warn: (code: string) => void) {
  let pickerOwner: BrowserWindow | undefined
  ipcMain.handle(remoteFileTransferChannel, (event, operation: unknown, scope: Partial<RemoteTransferParent>, id?: unknown, value?: unknown) => result(async () => {
    if (typeof operation !== 'string' || !validId(scope?.generation)) throw new RemoteCoreError('remote_ipc_forbidden')
    const generation = scope.generation
    const parent = parentOperations.has(operation) ? transferParent(scope) : undefined
    if (!parent && !directoryOperations.has(operation)) throw new RemoteCoreError('remote_ipc_forbidden')
    await authorize(event, generation, parent)
    const query = new URLSearchParams(parent ? { ...parent } : { generation })
    switch (operation) {
      case 'view':
        return core.request(`${base}?${query}`)
      case 'destination':
        return core.request(`${base}/destination?${query}`)
      case 'send': {
        const source = id === undefined ? 'picker' : id
        if (source !== 'picker' && source !== 'drop' && source !== 'clipboard') throw new RemoteCoreError('remote_ipc_forbidden')
        if (source !== 'picker') {
          // 从文件管理器拖入时焦点可能仍在源窗口，粘贴则必须来自当前焦点窗口。
          const owner = BrowserWindow.fromWebContents(event.sender)
          if (!owner?.isVisible() || !owner.isEnabled() || owner.isMinimized() || source === 'clipboard' && !owner.isFocused()) {
            throw new RemoteCoreError('remote_ipc_forbidden')
          }
        }
        const paths = source === 'picker' ? await pick(event, ['openFile', 'multiSelections']) : value
        if (source === 'picker' && paths === null) return null
        if (!Array.isArray(paths) || !paths.length || paths.length > 128 ||
          paths.some(path => typeof path !== 'string' || path.includes('\0') || !isAbsolute(path))) {
          throw new RemoteCoreError('share_file_selection_invalid')
        }
        await authorize(event, generation, parent)
        const grant = await core.request<{ id: string }>('/local-file-grants', { source, paths })
        try {
          await authorize(event, generation, parent)
          const input = { ...parent, request_id: randomUUID(), grant_id: grant.id }
          try {
            return await core.request(base, input)
          } catch (error) {
            if (!(error instanceof RemoteCoreError) || !error.uncertain) throw error
            await authorize(event, generation, parent)
            return await core.request(base, input)
          }
        } finally {
          try {
            await core.request(`/local-file-grants/${encodeURIComponent(grant.id)}`, undefined, 'DELETE')
          } catch {
            warn('remote_file_transfer_grant_release_failed')
          }
        }
      }
      case 'action':
        if (!validId(id) || typeof value !== 'string' || !['pause', 'resume', 'cancel', 'reconcile'].includes(value)) {
          throw new RemoteCoreError('remote_ipc_forbidden')
        }
        return core.request(`${base}/${id}/action`, { ...parent, action: value })
      case 'delete':
        if (!validId(id)) throw new RemoteCoreError('remote_ipc_forbidden')
        return core.request(`${base}/${id}?${query}`, undefined, 'DELETE')
      case 'reveal': {
        if (!validId(id) || value !== undefined && !validId(value)) throw new RemoteCoreError('remote_ipc_forbidden')
        if (value) query.set('file_id', value)
        const location = await core.request<{ directory: string; file?: string }>(`${base}/${id}/location?${query}`)
        await authorize(event, generation, parent)
        return reveal(location.directory, location.file)
      }
      case 'choose': {
        const paths = await pick(event, ['openDirectory', 'createDirectory'])
        if (!paths) return null
        await authorize(event, generation)
        return core.request(directoryBase, { generation, path: paths[0] }, 'PUT')
      }
      case 'default':
        return core.request(directoryBase, { generation, path: '' }, 'PUT')
      case 'open_directory': {
        const directory = await core.request<RemoteTransferDirectory>(`${directoryBase}?${query}`)
        await authorize(event, generation)
        return reveal(directory.path)
      }
      case 'directory':
        return core.request(`${directoryBase}?${query}`)
    }
  }))

  async function pick(event: IpcMainInvokeEvent, properties: OpenDialogOptions['properties']) {
    const owner = BrowserWindow.fromWebContents(event.sender)
    if (!owner?.isFocused()) throw new RemoteCoreError('remote_ipc_forbidden')
    if (pickerOwner) throw new RemoteCoreError('share_picker_busy')
    pickerOwner = owner
    try {
      const chosen = await dialog.showOpenDialog(owner, { properties })
      return !owner.isDestroyed() && !chosen.canceled && chosen.filePaths.length ? chosen.filePaths : null
    } finally {
      pickerOwner = undefined
    }
  }
}

function transferParent(scope: Partial<RemoteTransferParent>): RemoteTransferParent {
  if (!validId(scope.generation) || !validId(scope.connection_id) ||
    typeof scope.connection_generation !== 'string' || !/^[1-9][0-9]{0,19}$/.test(scope.connection_generation)) {
    throw new RemoteCoreError('remote_ipc_forbidden')
  }
  return { generation: scope.generation, connection_id: scope.connection_id, connection_generation: scope.connection_generation }
}

export function supportsFileTransfer(connection: { capabilities?: string[] }) {
  return connection.capabilities?.includes(remoteFileTransferCapability) === true
}

async function reveal(directory: string, file?: string) {
  if (typeof directory !== 'string' || !isAbsolute(directory) ||
    file !== undefined && (typeof file !== 'string' || !isAbsolute(file) || dirname(file) !== normalize(directory))) {
    throw new RemoteCoreError('share_location_unavailable')
  }
  if (file) {
    shell.showItemInFolder(file)
    return { selected: true }
  }
  if (await shell.openPath(directory)) throw new RemoteCoreError('share_location_unavailable')
  return { selected: false }
}
