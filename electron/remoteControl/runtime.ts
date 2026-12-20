import type { ICEConfiguration } from '@termous/remote-protocol/connection-policy'
import { randomUUID } from 'node:crypto'
import { BrowserWindow, dialog, ipcMain, powerMonitor, type IpcMainInvokeEvent } from 'electron'
import { fromJson, toJson, type JsonValue } from '@bufbuild/protobuf'
import { RequestSchema } from '@termous/remote-protocol'
import type { AppLanguage, AppTheme, RemoteBootstrap, RemoteConnection, RemoteDevice, RemotePolicy, RemoteLocalTask, RemoteLocalSelection, RemoteDisconnectPromptData, SettingsSnapshot } from '#common/contracts'
import { appDebugModeArgument, remoteDisconnectChannels } from '#common/contracts'
import { RemoteCore, RemoteCoreError, result, validId } from './core'
import { automationCapability } from '#common/remote-automation'
import { registerWorkflowExchange } from '../workflow-exchange/ipc'
import { RemoteExchange } from '../workflow-exchange/remote'
import { ExchangeFailure } from '../workflow-exchange/files'
import { RemoteTerminalStream } from './stream'
import { RemoteLocalTransfers } from './files'
import { RemoteAgentContent } from './agentContent'
import { RemotePolicyEditorSession } from './policyEditor'
import { RemoteDisconnectPrompt } from './disconnectPrompt'
import { windowChrome } from '../platform/windowChrome'
import { DesktopDiagnosticLog } from './desktopDiagnostics'
import { DesktopAudioLifecycle } from './desktopAudioLifecycle'
import { desktopDiagnosticLevel } from '@termous/remote-protocol/desktop-diagnostics'
import { RemoteConnectionPresentation, type RemoteConnectionWindow } from './connectionPresentation'
import { registerDirectTransferIPC, supportsFileTransfer } from './directTransfer'

interface Options {
  core: RemoteCore
  trusted(event: IpcMainInvokeEvent): boolean
  preload: string; renderer: string; devURL?: string; icon?: string; debugMode?: boolean
  appearance(): { language: AppLanguage; theme: AppTheme }
  warn(code: string): void
  diagnostic(fields: Record<string, unknown>, level: 'debug' | 'info' | 'warn'): void
}
interface Entry extends RemoteConnectionWindow {
  opening: Promise<RemoteConnection>
  stream?: RemoteTerminalStream
  streamOpening?: Promise<void>
  reconnecting?: Promise<RemoteConnection>
  desktopResume?: AbortController
  files: RemoteLocalTransfers
  disconnectPrompt: RemoteDisconnectPrompt
  workflowDirty?: boolean
  allowClose?: boolean
  departure?: 'confirming' | 'committed'
  desktopDiagnostics?: DesktopDiagnosticLog
}

export class RemoteControlRuntime {
  private readonly closeWorkflowExchange: () => void
  private agentContent: RemoteAgentContent
  private entries = new Map<string, Entry>()
  private timer: ReturnType<typeof setInterval>
  private checking = false
  private readonly audioLifecycle: DesktopAudioLifecycle
  private readonly connectionPresentation: RemoteConnectionPresentation
  constructor(private options: Options) {
    this.agentContent = new RemoteAgentContent(options.core)
    this.connectionPresentation = new RemoteConnectionPresentation(options.core, () => this.entries.values())
    this.audioLifecycle = new DesktopAudioLifecycle(powerMonitor, available => {
      for (const { window } of this.entries.values()) {
        if (!window.isDestroyed()) window.webContents.send('remote:desktop-audio-available', available)
      }
    })
    this.register()
    this.closeWorkflowExchange = registerWorkflowExchange({
      ipc: ipcMain, language: () => options.appearance().language,
      trusted: event => { try { this.own(event); return true } catch { return false } },
      owner: (origin, event) => origin ? undefined : this.own(event).window,
      remote: (event, id) => this.workflowExchange(event, id),
    })
    registerDirectTransferIPC(options.core, async (event, generation, parent) => {
      if (options.trusted(event)) {
        if (parent) this.connectionPresentation.authorizeTransfer(parent)
        return
      }
      const entry = this.own(event)
      if (entry.bootstrap.generation !== generation) throw new RemoteCoreError('remote_account_unavailable')
      if (!parent) return
      const { connection } = await this.active(event, parent.connection_id)
      if (connection.scope.generation !== parent.connection_generation || !supportsFileTransfer(connection)) {
        throw new RemoteCoreError('remote_file_transfer_unsupported')
      }
    }, options.warn)
    this.timer = setInterval(() => { void this.checkAccount() }, 3000)
    this.timer.unref()
  }

  private async checkAccount() {
    if (this.checking || !this.entries.size) return
    if (process.platform === 'linux') this.audioLifecycle.check()
    this.checking = true
    try {
      const status = await this.options.core.request<{ generation: string; authenticated: boolean }>('/cloud/status')
      for (const entry of this.entries.values()) {
        if (!status.authenticated || status.generation !== entry.bootstrap.generation) { entry.allowClose = true; entry.window.close() }
      }
    } catch { this.options.warn('remote_account_check_failed') } finally { this.checking = false }
  }

  private own(event: Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>): Entry {
    for (const entry of this.entries.values()) {
      if (!entry.window.isDestroyed() && entry.window.webContents === event.sender && event.senderFrame === event.sender.mainFrame) return entry
    }
    throw new RemoteCoreError('remote_ipc_forbidden')
  }
  private async current(event: IpcMainInvokeEvent) {
    const entry = this.own(event)
    const opening = entry.opening
    const connection = await opening
    if (entry.window.isDestroyed() || entry.opening !== opening || entry.endedConnection === connection.id) throw new RemoteCoreError('remote_disconnected')
    return { entry, connection, opening, base: `/remote-control/connections/${encodeURIComponent(connection.id)}` }
  }
  private async active(event: IpcMainInvokeEvent, expected: unknown) {
    if (!validId(expected)) throw new RemoteCoreError('remote_disconnected')
    const current = await this.current(event)
    if (expected !== current.connection.id) throw new RemoteCoreError('remote_disconnected')
    return current
  }
  private main(event: IpcMainInvokeEvent, generation?: unknown) {
    if (!this.options.trusted(event) || generation !== undefined && !validId(generation)) throw new RemoteCoreError('remote_ipc_forbidden')
  }
  private policy(generation: string) {
    return this.options.core.request<RemotePolicy>(`/remote-control/policy?generation=${encodeURIComponent(generation)}`)
  }
  private saveDirectories(generation: string, revision: number, directories: { path: string; read: boolean; write: boolean }[]) {
    return this.options.core.request<RemotePolicy>('/remote-control/directories', { generation, revision, directories: directories.map(item => ({ Path: item.path, Read: item.read, Write: item.write })) }, 'PUT')
  }

  private async workflowExchange(event: IpcMainInvokeEvent, id: unknown) {
    const { entry, connection, opening, base } = await this.active(event, id)
    if (!connection.capabilities?.includes(automationCapability)) throw new ExchangeFailure('workflow_exchange_sender_denied')
    const ensureCurrent = () => {
      if (entry.opening !== opening || entry.endedConnection === connection.id || entry.window.isDestroyed() ||
          event.sender.isDestroyed() || event.sender.mainFrame !== event.senderFrame) throw new ExchangeFailure('remote_disconnected')
    }
    const core = new RemoteExchange(async automation => {
      ensureCurrent()
      const reply = await this.options.core.request<{ automation?: { payload: string }; error?: { code: string } }>(
        base + '/request', { generation: entry.bootstrap.generation, request: { automation } })
      ensureCurrent()
      if (!reply.automation || reply.error) throw new ExchangeFailure(reply.error?.code ?? 'workflow_exchange_response_invalid')
      return reply.automation.payload
    }, ensureCurrent)
    return { core, deviceName: entry.bootstrap.deviceName }
  }
  private register() {
    ipcMain.handle('remote:connection-status', event => {
      const entry = this.options.trusted(event) ? undefined : this.own(event)
      return this.connectionPresentation.subscribe(event.sender, entry)
    })
    ipcMain.handle('remote:view-connection-status', (event, target: unknown) => result(async () => {
      this.main(event)
      return this.connectionPresentation.view(target)
    }))
    ipcMain.handle('remote:stop-connection-status', (event, target: unknown) => result(async () => {
      this.main(event)
      return this.connectionPresentation.stop(target)
    }))
    ipcMain.on('remote:desktop-activity', (event, id: unknown, generation: unknown, value: unknown) => {
      try { this.connectionPresentation.report(this.own(event), id, generation, value) }
      catch { this.options.warn('remote_ipc_forbidden') }
    })
    ipcMain.handle('remote:desktop-audio-available', event => {
      this.own(event)
      return this.audioLifecycle.check()
    })
    ipcMain.on('remote:desktop-diagnostic', (event, id: unknown, input: unknown) => {
      let entry: Entry
      try { entry = this.own(event) } catch { return }
      if (!validId(id) || entry.connection?.id !== id) return
      entry.desktopDiagnostics ??= new DesktopDiagnosticLog()
      const value = entry.desktopDiagnostics.accept(input, this.options.debugMode)
      if (value) {
        const { event: phase, ...fields } = value
        this.options.diagnostic({ ...fields, phase, connection_id: id, role: 'controller' }, desktopDiagnosticLevel(phase))
      }
    })
    const editor = new RemotePolicyEditorSession(this.options.core)
    ipcMain.handle('remote:edit-policy', (event, generation: string, id: string) => result(() => {
      this.main(event, generation)
      return editor.open(event.sender.id, generation, id)
    }))
    ipcMain.handle('remote:close-policy-editor', (event, id: string) => result(async () => {
      this.main(event)
      return editor.close(event.sender.id, id)
    }))
    ipcMain.handle('remote:change-policy', (event, generation: string, id: string, revision: number, change: unknown) => result(() => {
      this.main(event, generation)
      return editor.change(event.sender.id, generation, id, revision, change)
    }))
    ipcMain.handle('remote:select-policy-directory', (event, generation: string, id: string) => result(() => {
      this.main(event, generation)
      return editor.select(event.sender.id, generation, id, async () => {
        const window = BrowserWindow.fromWebContents(event.sender)
        if (!window) throw new RemoteCoreError('remote_ipc_forbidden')
        const selection = await dialog.showOpenDialog(window, { properties: ['openDirectory'] })
        return selection.canceled ? undefined : selection.filePaths[0]
      })
    }))
    ipcMain.handle('remote:host-desktop-accesses', (event, generation: string) => result(async () => {
      this.main(event, generation)
      return this.options.core.request(`/remote-control/host-desktop-accesses?generation=${encodeURIComponent(generation)}`)
    }))
    ipcMain.handle('remote:stop-host-desktop-access', (event, generation: string, id: string) => result(async () => {
      this.main(event, generation)
      if (!validId(id)) throw new RemoteCoreError('remote_invalid_request')
      return this.options.core.request(`/remote-control/host-desktop-accesses/${encodeURIComponent(id)}/stop`, { generation })
    }))
    // 只允许远控窗口的主 frame 操作其自身窗口，窗口按钮不依赖远端连接状态。
    ipcMain.handle('remote:window-minimize', event => result(async () => {
      this.own(event).window.minimize()
      return true
    }))
    ipcMain.handle('remote:window-toggle-maximize', event => result(async () => {
      const window = this.own(event).window
      if (window.isMaximized()) window.unmaximize(); else window.maximize()
      return window.isMaximized()
    }))
    ipcMain.handle('remote:window-is-maximized', event => result(async () => this.own(event).window.isMaximized()))
    ipcMain.handle('remote:open-agent', (event, generation: string, target: unknown) => result(async () => {
      this.main(event, generation)
      if (!target || typeof target !== 'object' || !('account' in target) || !('device_id' in target) || !('session_id' in target) || !validId(target.account) || !validId(target.device_id) || !validId(target.session_id)) throw new RemoteCoreError('remote_invalid_request')
      const approval = 'approval_id' in target ? target.approval_id : undefined
      if (approval !== undefined && !validId(approval)) throw new RemoteCoreError('remote_invalid_request')
      const status = await this.options.core.request<{ generation: string; scope_id: string; available: boolean }>('/remote-control/status')
      if (!status.available || status.generation !== generation || status.scope_id !== target.account) throw new RemoteCoreError('remote_account_unavailable')
      const devices = await this.options.core.request<{ devices: RemoteDevice[] }>(`/remote-control/devices?generation=${encodeURIComponent(generation)}`)
      const device = devices.devices?.find(device => device.id === target.device_id)
      if (!device) throw new RemoteCoreError('remote_host_unavailable')
      await this.open(generation, device.id, device.name, { id: randomUUID(), sessionId: target.session_id, approvalId: approval })
      return true
    }))
    ipcMain.handle('remote:configure-agent', (event, generation: string, revision: number, enabled: boolean) => result(async () => {
      this.main(event, generation)
      if (!Number.isSafeInteger(revision) || revision < 0 || typeof enabled !== 'boolean') throw new RemoteCoreError('remote_invalid_request')
      return this.options.core.request<RemotePolicy>('/remote-control/agent-policy', { generation, revision, enabled }, 'PUT')
    }))
	  ipcMain.handle('remote:configure-host-desktop', (event, generation: string, revision: number, observe: boolean, control: boolean, secureCapture: boolean, secureControl: boolean) => result(async () => {
		this.main(event, generation)
		if (!Number.isSafeInteger(revision) || revision < 0 || typeof observe !== 'boolean' || typeof control !== 'boolean' || typeof secureCapture !== 'boolean' || typeof secureControl !== 'boolean' || control && !observe || secureCapture && !observe || secureControl && (!control || !secureCapture)) throw new RemoteCoreError('remote_invalid_request')
		return this.options.core.request<RemotePolicy>('/remote-control/host-desktop-policy', { generation, revision, observe, control, secure_capture: secureCapture, secure_control: secureControl }, 'PUT')
	  }))
    ipcMain.handle('remote:agent-upload', (event, data: unknown, mime: unknown, id: string) => result(async () => {
      const { entry, base } = await this.active(event, id)
      return this.agentContent.upload(base, entry.bootstrap.generation, data, mime)
    }))
    ipcMain.handle('remote:desktop-ice', (event, id: string) => result(async () => {
      const { entry, base } = await this.active(event, id)
      return this.options.core.request<ICEConfiguration>(`${base}/desktop-ice`, { generation: entry.bootstrap.generation })
    }))
    ipcMain.handle('remote:desktop-quality-defaults', (event, id: string) => result(async () => {
      await this.active(event, id)
      // 只读取观看端的固定模块，不向独立窗口开放任意设置路径或修改宿主策略的能力。
      return this.options.core.request<SettingsSnapshot>('/settings/desktop_presentation')
    }))
    ipcMain.handle('remote:configure-desktops', (event, generation: string, revision: number, profiles: unknown, exchangeProfiles: unknown) => result(async () => {
      this.main(event, generation)
      if (!Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(profiles) || profiles.length > 256 || !profiles.every(validId)) throw new RemoteCoreError('remote_invalid_request')
      if (exchangeProfiles !== undefined && (!Array.isArray(exchangeProfiles) || exchangeProfiles.length > 256 || !exchangeProfiles.every(validId))) throw new RemoteCoreError('remote_invalid_request')
      return this.options.core.request<RemotePolicy>('/remote-control/desktop-policy', { generation, revision, profile_ids: profiles, exchange_profile_ids: exchangeProfiles }, 'PUT')
    }))
    ipcMain.handle('remote:desktop-profiles', event => result(async () => {
      this.main(event)
      const profiles = await this.options.core.request<{ id: string; host_id: string; name: string; protocol: string }[]>('/remote-desktop-profiles')
      return profiles.map(({ id, host_id, name, protocol }) => ({ id, host_id, name, protocol }))
    }))
    ipcMain.handle('remote:agent-download', (event, content: unknown, id: string) => result(async () => {
      const { entry, base } = await this.active(event, id)
      return this.agentContent.download(base, entry.bootstrap.generation, content)
    }))
    ipcMain.handle('remote:open', (event, generation: string, deviceId: string, name: string) => result(async () => {
      this.main(event, generation)
      if (!validId(deviceId) || typeof name !== 'string' || name.length > 256) throw new RemoteCoreError('remote_invalid_request')
      await this.open(generation, deviceId, name)
      return true
    }))
    ipcMain.handle('remote:devices', (event, generation: string) => result(async () => {
      this.main(event, generation)
      const { devices, local_device } = await this.options.core.request<{ devices: RemoteDevice[]; local_device?: RemoteDevice }>(`/remote-control/devices?generation=${encodeURIComponent(generation)}`)
      if (!this.options.devURL || !local_device) return devices ?? []
      return [...(devices ?? []).filter(device => device.id !== local_device.id), { ...local_device, local_debug: true }]
    }))
    ipcMain.handle('remote:policy', (event, generation: string) => result(async () => { this.main(event, generation); return this.policy(generation) }))
    ipcMain.handle('remote:configure', (event, generation: string, revision: number, enabled: boolean, ids: unknown, accessMode: unknown) => result(async () => {
      this.main(event, generation)
      if (!Number.isSafeInteger(revision) || revision < 0 || typeof enabled !== 'boolean' || (accessMode !== 'full' && accessMode !== 'custom')) throw new RemoteCoreError('remote_invalid_request')
      if (ids !== undefined && (!Array.isArray(ids) || ids.length > 256 || !ids.every(validId))) throw new RemoteCoreError('remote_invalid_request')
      return this.options.core.request<RemotePolicy>('/remote-control/policy', { generation, revision, enabled, host_ids: ids, access_mode: accessMode }, 'PUT')
    }))
    ipcMain.handle('remote:hosts', event => result(async () => {
      this.main(event)
      const hosts = await this.options.core.request<{ id: string; name: string }[]>('/host-assets')
      return (hosts ?? []).map(({ id, name }) => ({ id, name }))
    }))
    ipcMain.handle('remote:add-directory', (event, generation: string, revision: number, write: boolean) => result(async () => {
      this.main(event, generation)
      if (!Number.isSafeInteger(revision) || typeof write !== 'boolean') throw new RemoteCoreError('remote_invalid_request')
      const window = BrowserWindow.fromWebContents(event.sender)
      if (!window) throw new RemoteCoreError('remote_ipc_forbidden')
      const selected = await dialog.showOpenDialog(window, { properties: ['openDirectory'] })
      if (selected.canceled || !selected.filePaths[0]) return null
      const policy = await this.policy(generation)
      if (policy.revision !== revision) throw new RemoteCoreError('remote_policy_changed')
      return this.saveDirectories(generation, revision, [...(policy.directories ?? []), { path: selected.filePaths[0], read: true, write }])
    }))
    ipcMain.handle('remote:remove-directory', (event, generation: string, revision: number, id: string) => result(async () => {
      this.main(event, generation)
      if (!validId(id) || !Number.isSafeInteger(revision)) throw new RemoteCoreError('remote_invalid_request')
      const policy = await this.policy(generation)
      if (policy.revision !== revision) throw new RemoteCoreError('remote_policy_changed')
      return this.saveDirectories(generation, revision, (policy.directories ?? []).filter(value => value.id !== id))
    }))
    ipcMain.handle('remote:bootstrap', event => this.own(event).bootstrap)
    ipcMain.handle('remote:reconnect', (event, resume?: unknown) => result(() => this.reconnect(this.own(event), resume)))
    ipcMain.handle('remote:select-transfer', (event, input: RemoteLocalSelection, id: string) => result(async () => {
      const { entry, base } = await this.active(event, id)
      return entry.files.select(entry.window, base, entry.bootstrap.generation, input)
    }))
    ipcMain.handle('remote:local-transfers', (event, id: string) => result(async () => {
      const { entry, base } = await this.active(event, id)
      return (await this.options.core.request<{ tasks: RemoteLocalTask[] }>(`${base}/local-transfers?generation=${encodeURIComponent(entry.bootstrap.generation)}`)).tasks ?? []
    }))
    ipcMain.handle('remote:local-transfer-action', (event, id: string, action: string, connection: string) => result(async () => {
      const { entry, base } = await this.active(event, connection)
      if (!validId(id) || !['resume', 'cancel'].includes(action)) throw new RemoteCoreError('remote_invalid_request')
      return this.options.core.request<RemoteLocalTask>(`${base}/local-transfers/${encodeURIComponent(id)}/action`, { generation: entry.bootstrap.generation, action })
    }))
    ipcMain.handle('remote:connection', event => result(async () => {
      const { entry, base } = await this.current(event)
      return this.options.core.request<RemoteConnection>(`${base}?generation=${encodeURIComponent(entry.bootstrap.generation)}`)
    }))
    ipcMain.handle('remote:request', (event, input: JsonValue, id: string) => result(async () => {
      const { entry, base } = await this.active(event, id)
      if (JSON.stringify(input).length > 65536) {
        const coding = input !== null && typeof input === 'object' && 'coding' in input
        throw new RemoteCoreError(coding ? 'coding_request_too_large' : 'remote_invalid_request')
      }
      const request = fromJson(RequestSchema, input)
      if (!request.operation.case || request.operation.case === 'hello') throw new RemoteCoreError('remote_invalid_request')
      if (request.operation.case === 'desktop' && request.operation.value.audio?.enabled && !this.audioLifecycle.check()) {
        throw new RemoteCoreError('desktop_audio_unavailable')
      }
      if (request.operation.case === 'transfer') {
        const transfer = request.operation.value
        if (!['create', 'read', 'cancel'].includes(transfer.action) || transfer.sources.some(value => value.kind === 'controller_local') || transfer.target?.kind === 'controller_local') throw new RemoteCoreError('remote_invalid_request')
      }
      return this.options.core.request<JsonValue>(`${base}/request`, { generation: entry.bootstrap.generation, request: toJson(RequestSchema, request) })
    }))
    ipcMain.handle('remote:subscribe', (event, id: string) => result(async () => {
      const { entry, connection, opening: connectionOpening } = await this.active(event, id)
      // 异步校验返回后可能已开始重连，旧订阅不能重新占用窗口的唯一二进制通道。
      if (entry.opening !== connectionOpening || entry.window.isDestroyed()) throw new RemoteCoreError('remote_disconnected')
      if (entry.streamOpening) { await entry.streamOpening; return true }
      if (entry.stream) return true
      const stream = new RemoteTerminalStream((sequence, data) => {
        if (entry.stream === stream && !entry.window.isDestroyed()) entry.window.webContents.send('remote:frame', connection.id, sequence, data)
      }, () => {
        if (entry.stream !== stream) return
        entry.stream = undefined
        if (!entry.window.isDestroyed()) entry.window.webContents.send('remote:stream-closed', connection.id)
      })
      entry.stream = stream
      const opening = this.options.core.config().then(config => stream.open(config, entry.bootstrap.generation, connection.id))
      entry.streamOpening = opening
      try { await opening } catch (error) {
        stream.close()
        throw error
      } finally { if (entry.streamOpening === opening) entry.streamOpening = undefined }
      return true
    }))
    ipcMain.handle('remote:send', (event, data: Uint8Array, id: string) => result(async () => {
      const entry = this.own(event)
      if (!entry.stream || entry.connection?.id !== id) throw new RemoteCoreError('remote_stream_unavailable')
      return entry.stream.send(data)
    }))
    ipcMain.on('remote:consume', (event, sequence: number, id: string) => {
      try {
        const entry = this.own(event)
        if (Number.isSafeInteger(sequence) && entry.connection?.id === id) entry.stream?.consume(sequence)
      } catch { this.options.warn('remote_ipc_forbidden') }
    })
    ipcMain.on(remoteDisconnectChannels.workflowDirty, (event, dirty: unknown) => {
      if (typeof dirty !== 'boolean') return
      try { this.own(event).workflowDirty = dirty }
      catch { this.options.warn('remote_ipc_forbidden') }
    })
    ipcMain.on(remoteDisconnectChannels.reply, (event, id: unknown, reply: unknown) => {
      try { this.own(event).disconnectPrompt.reply(event.senderFrame, id, reply) }
      catch { this.options.warn('remote_ipc_forbidden') }
    })
    ipcMain.handle('remote:disconnect', event => result(() => this.requestDeparture(this.own(event), 'disconnect')))
    ipcMain.handle('remote:close', event => { this.own(event).window.close() })
  }

  private async open(generation: string, deviceId: string, name: string, agentTarget?: RemoteBootstrap['agentTarget']) {
    const status = await this.options.core.request<{ generation: string; available: boolean; scope_id?: string }>('/remote-control/status')
    if (!status.available || status.generation !== generation) throw new RemoteCoreError('remote_account_unavailable')
    const key = `${generation}:${deviceId}`
    const existing = this.entries.get(key)
    if (existing && !existing.window.isDestroyed()) {
      if (agentTarget) { existing.bootstrap = { ...existing.bootstrap, agentTarget }; existing.window.webContents.send('remote:appearance', existing.bootstrap) }
      existing.window.show(); existing.window.focus(); return
    }
    const appearance = this.options.appearance()
    const window = new BrowserWindow({
      width: 1220, height: 800, minWidth: 860, minHeight: 560,
      ...windowChrome(process.platform, 56),
      show: false, title: `Termous · ${name}`, icon: this.options.icon, autoHideMenuBar: true,
      backgroundColor: appearance.theme === 'dark' ? '#0f1116' : '#f4f5f7',
      webPreferences: { preload: this.options.preload, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, additionalArguments: this.options.debugMode ? [appDebugModeArgument] : [] },
    })
    const operationId = randomUUID()
    const opening = this.options.core.request<RemoteConnection>('/remote-control/connections', { generation, device_id: deviceId, operation_id: operationId })
    const entry: Entry = {
      window, bootstrap: { generation, accountScope: status.scope_id, deviceId, deviceName: name, agentTarget, platform: process.platform, ...appearance }, opening, operationId,
      files: new RemoteLocalTransfers(this.options.core, this.options.warn),
      disconnectPrompt: new RemoteDisconnectPrompt(window),
    }
    this.entries.set(key, entry)
    void opening.then(async connection => {
      entry.connection = connection
      this.connectionPresentation.changed()
      if (window.isDestroyed()) await this.disconnect(entry)
    }).catch(() => this.options.warn('remote_connection_failed'))
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', event => event.preventDefault())
    window.webContents.on('will-redirect', event => event.preventDefault())
    window.webContents.on('will-attach-webview', event => event.preventDefault())
    window.once('ready-to-show', () => window.show())
    window.on('maximize', () => window.webContents.send('remote:maximize-state', true))
    window.on('unmaximize', () => window.webContents.send('remote:maximize-state', false))
    window.on('close', event => {
      if (entry.allowClose) return
      event.preventDefault()
      void this.requestDeparture(entry, 'close').catch(() => this.options.warn('remote_close_check_failed'))
    })
    // 仅放行已经确认的关窗或账号失效、应用退出。页面重新加载仍受草稿保护。
    window.webContents.on('will-prevent-unload', event => {
      if (entry.allowClose) event.preventDefault()
    })
    window.once('closed', () => {
      entry.desktopResume?.abort()
      if (this.entries.get(key) === entry) this.entries.delete(key)
      this.connectionPresentation.changed()
      void this.disconnect(entry).catch(() => this.options.warn('remote_disconnect_failed'))
    })
    try {
      if (this.options.devURL) { const url = new URL(this.options.devURL); url.searchParams.set('surface', 'remote'); await window.loadURL(url.toString()) }
      else await window.loadFile(this.options.renderer, { query: { surface: 'remote' } })
    } catch { window.destroy(); throw new RemoteCoreError('remote_window_unavailable') }
  }

  private closeStream(entry: Entry) {
    const stream = entry.stream
    entry.stream = undefined
    stream?.close()
    if (stream && entry.connection && !entry.window.isDestroyed()) entry.window.webContents.send('remote:stream-closed', entry.connection.id)
  }

  private async disconnect(entry: Entry) {
    const connection = entry.connection
    // 状态流已确认本机进入关闭流程，重新连接无需等待旧连接的云端通知。
    if (!connection || entry.endedConnection === connection.id) return this.closeStream(entry)
    // 主动断开若被 Core 拒绝，应保留可用的数据流。销毁窗口和替换连接时仍立即释放旧流。
    if (entry.window.isDestroyed() || entry.departure !== 'committed') this.closeStream(entry)
    try {
      await this.options.core.request(`/remote-control/connections/${encodeURIComponent(connection.id)}/close`, { generation: entry.bootstrap.generation })
    } catch (error) {
      const unavailable = error instanceof RemoteCoreError && error.code === 'remote_connection_unavailable'
      if (!unavailable && entry.endedConnection !== connection.id) throw error
    }
    if (entry.connection !== connection) return
    this.closeStream(entry)
    if (entry.endedConnection !== connection.id) {
      entry.endedConnection = connection.id
      entry.activity = undefined
      if (!entry.window.isDestroyed()) this.connectionPresentation.changed()
    }
  }

  private reconnect(entry: Entry, resume?: unknown): Promise<RemoteConnection> {
    if (entry.departure === 'committed' || entry.allowClose || entry.window.isDestroyed()) return Promise.reject(new RemoteCoreError('remote_disconnected'))
    if (entry.reconnecting) return entry.reconnecting
    let previousDesktop: Record<string, string> | undefined
    let deadline: AbortSignal | undefined
    if (resume !== undefined) {
      const old = entry.connection
      if (!old?.capabilities?.includes('desktop-resume-v1') || !resume || typeof resume !== 'object' ||
          !('connectionId' in resume) || resume.connectionId !== old.id ||
          !('attachmentId' in resume) || !validId(resume.attachmentId) ||
          !('remainingMs' in resume) || typeof resume.remainingMs !== 'number' ||
          !Number.isSafeInteger(resume.remainingMs) || resume.remainingMs < 1 || resume.remainingMs > 60_000) {
        return Promise.reject(new RemoteCoreError('remote_invalid'))
      }
      previousDesktop = { previous_connection_id: old.id, previous_connection_generation: old.scope.generation, previous_attachment_id: resume.attachmentId }
      entry.desktopResume = new AbortController()
      deadline = AbortSignal.any([entry.desktopResume.signal, AbortSignal.timeout(resume.remainingMs)])
    }
    const previous = entry.opening
    const opening = (async () => {
      // 等初次连接结束后再清理，失败的连接也允许用户原地重试。
      await previous.catch(() => undefined)
      if (!previousDesktop) await this.disconnect(entry)
      else {
        const stream = entry.stream
        entry.stream = undefined
        stream?.close()
      }
      if (entry.streamOpening) await entry.streamOpening.catch(() => undefined)
      const status = await this.options.core.request<{ generation: string; available: boolean }>('/remote-control/status', undefined, 'GET', deadline)
      if (!status.available || status.generation !== entry.bootstrap.generation) throw new RemoteCoreError('remote_account_unavailable')
      if (entry.window.isDestroyed() || deadline?.aborted) throw new RemoteCoreError('remote_disconnected')
      entry.operationId = randomUUID()
      const connection = await this.options.core.request<RemoteConnection>('/remote-control/connections', { generation: entry.bootstrap.generation, device_id: entry.bootstrap.deviceId, operation_id: entry.operationId, ...previousDesktop }, 'POST', deadline)
      entry.connection = connection
      entry.activity = undefined
      this.connectionPresentation.changed()
      if (entry.window.isDestroyed() || deadline?.aborted) {
        await this.disconnect(entry)
        throw new RemoteCoreError('remote_disconnected')
      }
      return connection
    })()
    entry.opening = opening
    entry.reconnecting = opening
    // 等待确认期间允许桌面自动恢复。旧确认无权关闭新连接。
    entry.disconnectPrompt.cancel()
    void opening.finally(() => {
      if (entry.reconnecting === opening) { entry.reconnecting = undefined; entry.desktopResume = undefined }
    }).catch(() => this.options.warn('remote_reconnect_failed'))
    return opening
  }

  private async requestDeparture(entry: Entry, intent: RemoteDisconnectPromptData['intent']): Promise<boolean> {
    if (entry.departure || entry.allowClose || entry.window.isDestroyed()) return false
    entry.departure = 'confirming'
    const opening = entry.opening
    const obsolete = () => entry.window.isDestroyed() || entry.allowClose || entry.opening !== opening
    try {
      // 建连或恢复中也先确认。取消时不终止恢复，关窗后由原有清理逻辑回收迟到的连接。
      const activeTransfers = entry.reconnecting || !entry.connection ? 0 : await this.activeTransferCount(entry)
      if (obsolete()) return false
      // 已经断开的窗口只需保护未保存的草稿。确认期间新出现的修改不能沿用旧确认。
      const prompt = { intent, activeTransfers: activeTransfers === undefined ? 0 : activeTransfers, workflowDirty: entry.workflowDirty === true }
      if (activeTransfers !== undefined || (intent === 'close' && prompt.workflowDirty)) {
        if (!await entry.disconnectPrompt.ask(prompt, entry.bootstrap.language)) return false
      }
      if (obsolete()) return false
      if (intent === 'close' && !prompt.workflowDirty && entry.workflowDirty) {
        if (!await entry.disconnectPrompt.ask({ ...prompt, workflowDirty: true }, entry.bootstrap.language) || obsolete()) return false
      }
      entry.departure = 'committed'
      entry.desktopResume?.abort()
      if (intent === 'close') {
        entry.allowClose = true
        entry.window.close()
      } else {
        await opening.catch(() => undefined)
        if (obsolete()) return false
        await this.disconnect(entry)
      }
      return true
    } finally {
      entry.departure = undefined
    }
  }

  private async activeTransferCount(entry: Entry): Promise<number | null | undefined> {
    if (!entry.connection || entry.endedConnection === entry.connection.id) return undefined
    try {
      const base = `/remote-control/connections/${encodeURIComponent(entry.connection.id)}`
      const { tasks } = await this.options.core.request<{ tasks: RemoteLocalTask[] }>(`${base}/local-transfers?generation=${encodeURIComponent(entry.bootstrap.generation)}`, undefined, 'GET', AbortSignal.timeout(1200))
      const active = (tasks ?? []).filter(task => ['preparing', 'running', 'publishing', 'published'].includes(task.state)).length
      return active
    } catch (error) {
      // Core 确认连接已不存在时，关闭窗口无需再次确认断开。
      if (error instanceof RemoteCoreError && error.code === 'remote_connection_unavailable') return undefined
      this.options.warn('remote_transfer_status_unavailable')
      return null
    }
  }

  updateAppearance() {
    for (const entry of this.entries.values()) {
      entry.bootstrap = { ...entry.bootstrap, ...this.options.appearance() }
      if (!entry.window.isDestroyed()) entry.window.webContents.send('remote:appearance', entry.bootstrap)
    }
  }
  close() {
    clearInterval(this.timer)
    this.closeWorkflowExchange()
    this.connectionPresentation.close()
    this.audioLifecycle.close()
    for (const entry of this.entries.values()) {
      entry.allowClose = true
      entry.window.close()
    }
  }
}
