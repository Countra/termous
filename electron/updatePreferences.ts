import { randomUUID } from 'node:crypto'
import fs, { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { localUpdateDay, normalizeReminders, type UpdateReminderPreferences } from './updateReminder.ts'
import type {
  UpdateCheckInterval,
  UpdatePreferences,
  UpdatePreferencesPatch,
} from '#common/contracts'

const updatePreferencesSchemaVersion = 1
const dailyIntervalMs = 24 * 60 * 60 * 1000
const weeklyIntervalMs = 7 * dailyIntervalMs
const windowsRenameRetryDelaysMs = [25, 50, 100, 200]
const allowedIntervals = new Set<UpdateCheckInterval>(['startup', 'daily', 'weekly'])

interface PersistedUpdatePreferences extends UpdatePreferences {
  schema_version: number
  reminders?: UpdateReminderPreferences
}

export interface AutomaticUpdateSchedule {
  due: boolean
  next_check_at: string | null
}

export interface AutomaticUpdateScheduleInput {
  now: number
  checked_this_launch: boolean
}

export interface UpdatePreferencesStoreOptions {
  onReadError?: (error: unknown) => void
}

export class UpdatePreferencesValidationError extends Error {
  readonly code = 'UPDATE_PREFERENCES_INVALID'

  constructor() {
    super('更新偏好设置无效')
    this.name = 'UpdatePreferencesValidationError'
  }
}

export function createDefaultUpdatePreferences(): UpdatePreferences {
  return {
    automatic_check: true,
    check_interval: 'daily',
    automatic_download: false,
    last_checked_at: null,
    revision: 0,
  }
}

export function normalizeUpdatePreferences(value: unknown): UpdatePreferences {
  if (!isRecord(value)) {
    return createDefaultUpdatePreferences()
  }

  const defaults = createDefaultUpdatePreferences()
  const schemaVersion = toSafeInteger(value.schema_version)
  if (schemaVersion !== null && schemaVersion !== updatePreferencesSchemaVersion) {
    return defaults
  }

  return {
    ...(value.release_channel === 'beta' ? { release_channel: 'beta' as const } : {}),
    automatic_check: typeof value.automatic_check === 'boolean'
      ? value.automatic_check
      : defaults.automatic_check,
    check_interval: isUpdateCheckInterval(value.check_interval)
      ? value.check_interval
      : defaults.check_interval,
    automatic_download: typeof value.automatic_download === 'boolean'
      ? value.automatic_download
      : defaults.automatic_download,
    last_checked_at: normalizeDate(value.last_checked_at),
    revision: toSafeInteger(value.revision) ?? defaults.revision,
  }
}

export function validateUpdatePreferencesPatch(value: unknown): UpdatePreferencesPatch {
  if (!isRecord(value)) {
    throw new UpdatePreferencesValidationError()
  }

  const allowedKeys = new Set(['automatic_check', 'check_interval', 'automatic_download', 'release_channel'])
  if (Object.keys(value).some((key) => !allowedKeys.has(key))) {
    throw new UpdatePreferencesValidationError()
  }

  const patch: UpdatePreferencesPatch = {}
  if ('automatic_check' in value) {
    if (typeof value.automatic_check !== 'boolean') {
      throw new UpdatePreferencesValidationError()
    }
    patch.automatic_check = value.automatic_check
  }
  if ('check_interval' in value) {
    if (!isUpdateCheckInterval(value.check_interval)) {
      throw new UpdatePreferencesValidationError()
    }
    patch.check_interval = value.check_interval
  }
  if ('automatic_download' in value) {
    if (typeof value.automatic_download !== 'boolean') {
      throw new UpdatePreferencesValidationError()
    }
    patch.automatic_download = value.automatic_download
  }
  if ('release_channel' in value) {
    if (value.release_channel !== 'stable' && value.release_channel !== 'beta') throw new UpdatePreferencesValidationError()
    patch.release_channel = value.release_channel
  }
  return patch
}

export function applyUpdatePreferencesPatch(
  current: UpdatePreferences,
  patch: UpdatePreferencesPatch,
): UpdatePreferences {
  const next = {
    ...current,
    ...patch,
  }
  if (
    next.automatic_check === current.automatic_check
    && (next.release_channel ?? 'stable') === (current.release_channel ?? 'stable')
    && next.check_interval === current.check_interval
    && next.automatic_download === current.automatic_download
  ) {
    return { ...current }
  }
  return {
    ...next,
    last_checked_at: (next.release_channel ?? 'stable') === (current.release_channel ?? 'stable') ? current.last_checked_at : null,
    revision: current.revision + 1,
  }
}

export function recordSuccessfulUpdateCheck(
  current: UpdatePreferences,
  checkedAt: string,
): UpdatePreferences {
  const normalizedCheckedAt = normalizeDate(checkedAt)
  if (!normalizedCheckedAt) {
    throw new UpdatePreferencesValidationError()
  }
  if (normalizedCheckedAt === current.last_checked_at) {
    return { ...current }
  }
  return {
    ...current,
    last_checked_at: normalizedCheckedAt,
    revision: current.revision + 1,
  }
}

export function resolveAutomaticUpdateSchedule(
  preferences: UpdatePreferences,
  input: AutomaticUpdateScheduleInput,
): AutomaticUpdateSchedule {
  if (!preferences.automatic_check) {
    return { due: false, next_check_at: null }
  }

  const now = normalizeTimestamp(input.now)
  // 启动检查独立于运行期间的复查间隔，跨日重启不受上次检查时间限制。
  if (!input.checked_this_launch) {
    return { due: true, next_check_at: new Date(now).toISOString() }
  }
  if (preferences.check_interval === 'startup') {
    return { due: false, next_check_at: null }
  }

  const interval = preferences.check_interval === 'weekly'
    ? weeklyIntervalMs
    : dailyIntervalMs
  const lastCheckedAt = preferences.last_checked_at
    ? Date.parse(preferences.last_checked_at)
    : Number.NaN
  const nextCheckAt = Number.isFinite(lastCheckedAt)
    ? lastCheckedAt + interval
    : now

  return {
    due: now >= nextCheckAt,
    next_check_at: new Date(nextCheckAt).toISOString(),
  }
}

export class UpdatePreferencesStore {
  private readonly filePath: string
  private readonly options: UpdatePreferencesStoreOptions
  private snapshot: UpdatePreferences | null = null
  private reminders: UpdateReminderPreferences = {}
  private loadPromise: Promise<UpdatePreferences> | null = null
  private writeTail: Promise<void> = Promise.resolve()

  constructor(
    filePath: string,
    options: UpdatePreferencesStoreOptions = {},
  ) {
    this.filePath = filePath
    this.options = options
  }

  load(): Promise<UpdatePreferences> {
    if (this.snapshot) {
      return Promise.resolve({ ...this.snapshot })
    }
    if (!this.loadPromise) {
      this.loadPromise = this.loadOnce().then((preferences) => {
        this.snapshot = preferences
        return { ...preferences }
      })
    }
    return this.loadPromise.then((preferences) => ({ ...preferences }))
  }

  getSnapshot(): UpdatePreferences {
    return { ...(this.snapshot ?? createDefaultUpdatePreferences()) }
  }

  update(patchInput: unknown): Promise<UpdatePreferences> {
    const patch = validateUpdatePreferencesPatch(patchInput)
    return this.enqueueWrite(async () => {
      const current = await this.load()
      const next = applyUpdatePreferencesPatch(current, patch)
      if (next.revision === current.revision) {
        return next
      }
      await this.writeAtomic(next)
      this.snapshot = next
      return { ...next }
    })
  }

  recordSuccessfulCheck(checkedAt: string): Promise<UpdatePreferences> {
    return this.enqueueWrite(async () => {
      const current = await this.load()
      const next = recordSuccessfulUpdateCheck(current, checkedAt)
      if (next.revision === current.revision) {
        return next
      }
      await this.writeAtomic(next)
      this.snapshot = next
      return { ...next }
    })
  }

  shouldRemind(key: string, now = new Date()) {
    return this.reminders.mutedDay !== localUpdateDay(now) && !this.reminders.ignored?.includes(key)
  }

  dismissReminder(key: string, choice: 'today' | 'version', now = new Date()) {
    return this.enqueueWrite(async () => {
      const current = await this.load()
      const next = { ...this.reminders }
      if (choice === 'today') next.mutedDay = localUpdateDay(now)
      else next.ignored = [...new Set([...(next.ignored ?? []), key])]
      // 提醒不参与设置页的修订号和同步，只与检查时间、用户设置共用原子写入队列。
      await this.writeAtomic(current, next)
      this.reminders = next
    })
  }

  private enqueueWrite<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.writeTail.then(operation)
    this.writeTail = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  private async loadOnce(): Promise<UpdatePreferences> {
    try {
      const contents = await readFile(this.filePath, 'utf8')
      const value: unknown = JSON.parse(contents)
      if (isRecord(value) && value.schema_version === updatePreferencesSchemaVersion) {
        this.reminders = normalizeReminders(value.reminders)
      }
      return normalizeUpdatePreferences(value)
    } catch (error) {
      if (error instanceof SyntaxError || isFileNotFoundError(error)) {
        return createDefaultUpdatePreferences()
      }
      try {
        this.options.onReadError?.(error)
      } catch {
        // 诊断回调不得反向阻断关于窗口和手动更新能力。
      }
      return createDefaultUpdatePreferences()
    }
  }

  private async writeAtomic(preferences: UpdatePreferences, reminders = this.reminders) {
    await mkdir(path.dirname(this.filePath), { recursive: true })
    const temporaryPath = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`
    const persisted: PersistedUpdatePreferences = {
      schema_version: updatePreferencesSchemaVersion,
      ...preferences,
      ...(reminders.mutedDay || reminders.ignored ? { reminders } : {}),
    }
    try {
      await writeFile(temporaryPath, `${JSON.stringify(persisted, null, 2)}\n`, {
        encoding: 'utf8',
        flag: 'wx',
        mode: 0o600,
      })
      await replacePreferencesFile(temporaryPath, this.filePath)
    } catch (error) {
      await unlink(temporaryPath).catch((cleanupError: unknown) => {
        if (!isFileNotFoundError(cleanupError)) {
          throw Object.assign(new Error('写入更新偏好和清理临时文件均失败'), { cause: error, cleanupError })
        }
      })
      throw error
    }
  }
}

async function replacePreferencesFile(source: string, destination: string) {
  // Windows 文件共享冲突可能短暂阻止重命名。重试期间保留原文件，成功后再更新内存快照。
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(source, destination)
      return
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? error.code : undefined
      const retryDelayMs = windowsRenameRetryDelaysMs[attempt]
      if (process.platform !== 'win32' || retryDelayMs === undefined || (code !== 'EPERM' && code !== 'EBUSY')) {
        throw error
      }
      await delay(retryDelayMs)
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isUpdateCheckInterval(value: unknown): value is UpdateCheckInterval {
  return typeof value === 'string' && allowedIntervals.has(value as UpdateCheckInterval)
}

function normalizeDate(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null
}

function normalizeTimestamp(value: number) {
  return Number.isFinite(value) && value >= 0 ? value : 0
}

function toSafeInteger(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : null
}

function isFileNotFoundError(error: unknown) {
  return (
    typeof error === 'object'
    && error !== null
    && 'code' in error
    && error.code === 'ENOENT'
  )
}
