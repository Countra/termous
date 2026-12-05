import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import { skillInstallIPCChannels, type SkillInstallClient, type SkillInstallRemovalRequest, type SkillInstallResponse, type SkillSessionTarget } from '#common/contracts'
import type { SkillInstaller } from './installer.ts'
import { isSkillInstallClient, skillInstallError, SkillInstallFailure } from './installPaths.ts'
import type { SessionSkillLocation } from './sessionTarget.ts'

export function registerSkillInstallIPC(options: {
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  installer: Pick<SkillInstaller, 'prepare' | 'install'>
  isTrustedSender: (event: IpcMainInvokeEvent) => boolean
  pickDirectory: (event: IpcMainInvokeEvent, client: SkillInstallClient) => Promise<string | null>
  manage?: {
    installer: Pick<SkillInstaller, 'inspectProject' | 'prepareHistory' | 'remember' | 'history' | 'relocationClient' | 'relocate' | 'remove'>
    resolveSession: (session: SkillSessionTarget) => Promise<SessionSkillLocation>
  }
}) {
  let picking = false
  const run = async <T>(event: IpcMainInvokeEvent, operation: () => Promise<T>): Promise<SkillInstallResponse<T>> => {
    if (!options.isTrustedSender(event)) throw new Error('SKILL_INSTALL_IPC_NOT_ALLOWED')
    try { return { ok: true, value: await operation() } } catch (error) {
      return { ok: false, error: skillInstallError(error) }
    }
  }
  options.ipcMain.handle(skillInstallIPCChannels.selectDirectory, (event, client: unknown) => run(event, async () => {
    if (!isSkillInstallClient(client)) throw new SkillInstallFailure('invalid_request')
    if (picking) throw new SkillInstallFailure('busy')
    picking = true
    try {
      const directory = await options.pickDirectory(event, client)
      if (!directory) return null
      if (!options.isTrustedSender(event)) throw new SkillInstallFailure('invalid_request')
      return await options.installer.prepare(directory, client, event.sender.id)
    } finally { picking = false }
  }))
  options.ipcMain.handle(skillInstallIPCChannels.install, (event, request: unknown) => run(event, async () => {
    if (!request || typeof request !== 'object' || Array.isArray(request)) throw new SkillInstallFailure('invalid_request')
    const value = request as Record<string, unknown>
    if (Object.keys(value).some((key) => key !== 'plan_id' && key !== 'policy')
      || typeof value.plan_id !== 'string' || value.plan_id.length > 64 || !value.plan_id
      || (value.policy !== 'skip' && value.policy !== 'replace' && value.policy !== 'safe')) throw new SkillInstallFailure('invalid_request')
    return options.installer.install(value.plan_id, value.policy, event.sender.id)
  }))
  const { manage } = options
  if (manage) {
    options.ipcMain.handle(skillInstallIPCChannels.inspectSession, (event, request: unknown) => run(event, async () => {
      const { directory, client } = await manage.resolveSession(sessionTarget(request))
      return manage.installer.inspectProject(directory, client)
    }))
    options.ipcMain.handle(skillInstallIPCChannels.history, event => run(event, () => manage.installer.history()))
    options.ipcMain.handle(skillInstallIPCChannels.prepare, (event, request: unknown) => run(event, async () => {
      if (!request || typeof request !== 'object' || Object.keys(request).length !== 1) throw new SkillInstallFailure('invalid_request')
      if ('installation_id' in request) return manage.installer.prepareHistory(installationID(request.installation_id), event.sender.id)
      if (!('session' in request)) throw new SkillInstallFailure('invalid_request')
      const { directory, client, recheck } = await manage.resolveSession(sessionTarget(request.session))
      if (!options.isTrustedSender(event)) throw new SkillInstallFailure('invalid_request')
      return options.installer.prepare(directory, client, event.sender.id, { scope: 'project', managed: true, recheck })
    }))
    options.ipcMain.handle(skillInstallIPCChannels.remember, (event, request: unknown) => run(event, async () => {
      if (typeof request !== 'string' || request.length > 64 || !request) throw new SkillInstallFailure('invalid_request')
      return manage.installer.remember(request, event.sender.id)
    }))
    options.ipcMain.handle(skillInstallIPCChannels.remove, (event, request: unknown) => run(event, () => (
      manage.installer.remove(removalRequest(request))
    )))
    options.ipcMain.handle(skillInstallIPCChannels.relocate, (event, request: unknown) => run(event, async () => {
      const id = installationID(request)
      if (picking) throw new SkillInstallFailure('busy')
      picking = true
      try {
        const directory = await options.pickDirectory(event, await manage.installer.relocationClient(id))
        if (!directory) return null
        if (!options.isTrustedSender(event)) throw new SkillInstallFailure('invalid_request')
        return manage.installer.relocate(id, directory)
      } finally { picking = false }
    }))
  }
  return () => { for (const channel of Object.values(skillInstallIPCChannels)) options.ipcMain.removeHandler(channel) }
}

function installationID(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) throw new SkillInstallFailure('invalid_request')
  return value
}

function removalRequest(value: unknown): SkillInstallRemovalRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SkillInstallFailure('invalid_request')
  const { installation_id, recorded_at, mode } = value as Record<string, unknown>
  if (Object.keys(value).length !== 3 || typeof recorded_at !== 'string'
    || recorded_at.length > 64
    || !Number.isFinite(Date.parse(recorded_at)) || (mode !== 'keep_files' && mode !== 'remove_files')) {
    throw new SkillInstallFailure('invalid_request')
  }
  return { installation_id: installationID(installation_id), recorded_at, mode }
}

function sessionTarget(value: unknown): SkillSessionTarget {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SkillInstallFailure('invalid_request')
  const { session_id, source_id, generation, engine_id } = value as Record<string, unknown>
  if (Object.keys(value).length !== 4 || !identity(session_id) || !identity(source_id) || !identity(generation)
    || typeof engine_id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(engine_id)) throw new SkillInstallFailure('invalid_request')
  return { session_id, source_id, generation, engine_id }
}

function identity(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 256
    && [...value].every(character => character.charCodeAt(0) >= 32)
}
