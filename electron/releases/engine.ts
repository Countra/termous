import updaterModule from 'electron-updater'
import { unlink } from 'node:fs/promises'
import path from 'node:path'
import type { ProviderRuntimeOptions } from 'electron-updater/out/providers/Provider'
import type { UpdateEngine } from '#common/contracts'
import { createElectronUpdaterEngine } from '../electronUpdaterEngine.ts'
import { UpdateOperationError } from '../updateManager.ts'
import { cohort, request, validateEntry, verifyFile, type GetOrigin, type ReleaseEntry } from './client.ts'

type CheckResult = { status: string; reason?: string; update: ReleaseEntry }
export function createReleaseEngine(
  origin: GetOrigin,
  dir: string,
  language: () => string,
  onInstallError: (code: string) => void,
  openManualDownload: (url: string) => Promise<void>,
): UpdateEngine {
  const updater = updaterModule.autoUpdater
  const platform =
    process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux'
  const arch = process.arch
  let pending: { origin: string; entry: ReleaseEntry; file?: string } | undefined
  let downloaded: readonly string[] = []
  const engine = createElectronUpdaterEngine({
    onInstallError,
    onDownloadedFiles: (paths) => {
      downloaded = paths
    },
  })
  // 更新器使用独立的网络会话，禁止 HTTPS 下载被重定向到明文地址。
  updater.netSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, ({ url }, cb) => {
    const target = new URL(url)
    cb({
      cancel:
        !pending ||
        !!target.username ||
        !!target.password ||
        (target.protocol === 'http:' && !pending.origin.startsWith('http:')),
    })
  })
  const ensureSource = async () => {
    const state = pending
    if (!state || (await origin()) !== state.origin || pending !== state)
      throw new UpdateOperationError('UPDATE_METADATA_INVALID', '更新来源已变化', false)
    return state
  }
  async function validate() {
    const state = await ensureSource()
    const { publication: p, artifact: a } = state.entry
    const e = await request<ReleaseEntry>(state.origin, 'validate', {
      id: p.id,
      artifact_id: a.id,
      sha256: a.sha256,
      channel: p.channel,
    })
    validateEntry(e, platform, arch, p.channel)
    if (
      e.publication.id !== p.id ||
      e.artifact.sha256 !== a.sha256 ||
      e.artifact.id !== a.id ||
      e.release.version !== state.entry.release.version ||
      e.size !== state.entry.size ||
      e.sha512 !== state.entry.sha512 ||
      e.download_path !== state.entry.download_path ||
      state !== (await ensureSource())
    )
      throw new UpdateOperationError('UPDATE_METADATA_INVALID', '发布信息已变化', false)
    return state
  }
  return {
    ...engine,
    get pendingOrigin() { return pending?.origin },
    async discardPendingUpdate() {
      const file = pending?.file
      pending = undefined
      downloaded = []
      // 只清理更新器已返回并通过摘要校验的暂存文件，不触及用户另存的安装包。
      if (!file || path.basename(path.dirname(file)) !== 'pending') return
      try {
        await unlink(file)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    },
    async checkForUpdates(source = 'manual', channel = 'stable') {
      pending = undefined
      const base = await origin()
      const result = await request<CheckResult>(base, 'check', {
        application: 'desktop',
        platform,
        arch,
        channel,
        version: engine.currentVersion,
        automatic: source === 'automatic',
        cohort: await cohort(dir, base),
      })
      if (result.status === 'up_to_date')
        return { update_available: false, check_reason: result.reason === 'ahead' ? 'ahead' : undefined }
      if (result.status === 'no_compatible_release' && result.reason === 'unpublished')
        return { update_available: false, check_reason: 'unpublished' }
      if (result.status === 'no_compatible_release')
        throw new UpdateOperationError('UPDATE_ASSET_NOT_FOUND', '暂无适用版本', false)
      if (result.status !== (platform === 'macos' ? 'manual_download' : 'update_available'))
        throw new UpdateOperationError('UPDATE_METADATA_INVALID', '更新信息无效', false)
      const e = validateEntry(result.update, platform, arch, channel)
      const r = e.release
      const notes = language().startsWith('zh') ? r.notes || r.notes_en : r.notes_en || r.notes
      pending = { origin: base, entry: e }
      await ensureSource()
      if (platform === 'macos')
        return {
          update_available: true,
          manual_download: true,
          release: {
            version: r.version,
            release_name: r.title,
            release_notes: notes,
            release_date: e.publication.published_at,
          },
        }
      const file = {
        url: base + e.download_path,
        size: e.size,
        sha512: e.sha512,
        isAdminRightsRequired: platform === 'windows',
      }
      const info = {
        version: r.version,
        files: [file],
        path: file.url,
        sha512: file.sha512,
        releaseDate: e.publication.published_at,
        releaseName: r.title,
        releaseNotes: notes,
      }
      class TermousUpdateProvider extends updaterModule.Provider<typeof info> {
        constructor(_config: unknown, _updater: unknown, options: ProviderRuntimeOptions) {
          super(options)
        }
        async getLatestVersion() {
          return info
        }
        resolveFiles() {
          return [{ url: new URL(file.url), info: file }]
        }
      }
      updater.setFeedURL({ provider: 'custom', updateProvider: TermousUpdateProvider })
      updater.allowPrerelease = channel === 'beta'
      updater.allowDowngrade = false
      return engine.checkForUpdates()
    },
    async downloadUpdate(context) {
      const state = await validate()
      context.signal.throwIfAborted()
      if (platform === 'macos') {
        // 只使用本次检查并复核过的固定发布路径，不接受渲染进程传入的地址。
        await openManualDownload(state.origin + state.entry.download_path)
        return
      }
      downloaded = []
      await engine.downloadUpdate(context)
      context.signal.throwIfAborted()
      if (!downloaded[0]) throw new UpdateOperationError('UPDATE_DOWNLOAD_FAILED', '找不到安装包', true)
      await verifyFile(downloaded[0], state.entry, context.signal)
      if (state !== await ensureSource()) throw new UpdateOperationError('UPDATE_METADATA_INVALID', '更新来源已变化', false)
      context.signal.throwIfAborted()
      state.file = downloaded[0]
    },
    async validateInstall() {
      const state = await ensureSource()
      if (!state.file) throw new UpdateOperationError('UPDATE_DOWNLOAD_FAILED', '找不到安装包', true)
      await verifyFile(state.file, state.entry)
      await validate()
    },
  }
}
