import assert from 'node:assert/strict'
import fs, { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  applyUpdatePreferencesPatch,
  createDefaultUpdatePreferences,
  recordSuccessfulUpdateCheck,
  resolveAutomaticUpdateSchedule,
  UpdatePreferencesStore,
  UpdatePreferencesValidationError,
  validateUpdatePreferencesPatch,
} from './updatePreferences.ts'

test('更新偏好默认每天自动检查且不自动下载', () => {
  assert.deepEqual(createDefaultUpdatePreferences(), {
    automatic_check: true,
    check_interval: 'daily',
    automatic_download: false,
    last_checked_at: null,
    revision: 0,
  })
})

test('切换渠道后重新安排检查，重启保留选择并拒绝未知渠道', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'termous-release-channel-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = path.join(root, 'preferences.json')
  const store = new UpdatePreferencesStore(file)
  const beta = await store.update({ release_channel: 'beta' })
  assert.equal(beta.last_checked_at, null)
  assert.equal((await new UpdatePreferencesStore(file).load()).release_channel, 'beta')
  await store.update({ release_channel: 'stable' })
  assert.equal((await new UpdatePreferencesStore(file).load()).release_channel ?? 'stable', 'stable')
  assert.throws(() => validateUpdatePreferencesPatch({ release_channel: 'other' }), UpdatePreferencesValidationError)
})

test('偏好补丁严格校验并只在有效变化时递增序号', () => {
  const initial = createDefaultUpdatePreferences()
  const unchanged = applyUpdatePreferencesPatch(initial, {
    automatic_check: true,
  })
  const changed = applyUpdatePreferencesPatch(initial, {
    automatic_check: false,
    automatic_download: true,
  })

  assert.equal(unchanged.revision, 0)
  assert.equal(changed.revision, 1)
  assert.equal(changed.automatic_check, false)
  assert.equal(changed.automatic_download, true)
  assert.throws(
    () => validateUpdatePreferencesPatch({ automatic_check: 'yes' }),
    UpdatePreferencesValidationError,
  )
  assert.throws(
    () => validateUpdatePreferencesPatch({ feed_url: 'https://example.com' }),
    UpdatePreferencesValidationError,
  )
})

test('自动检查调度区分启动、每天、每周和禁用状态', () => {
  const now = Date.parse('2026-07-25T00:00:00.000Z')
  const defaults = createDefaultUpdatePreferences()

  assert.deepEqual(
    resolveAutomaticUpdateSchedule(defaults, {
      now,
      checked_this_launch: false,
    }),
    {
      due: true,
      next_check_at: '2026-07-25T00:00:00.000Z',
    },
  )

  const checked = recordSuccessfulUpdateCheck(defaults, '2026-07-25T00:00:00Z')
  assert.deepEqual(
    resolveAutomaticUpdateSchedule(checked, {
      now: now + 60_000,
      checked_this_launch: true,
    }),
    {
      due: false,
      next_check_at: '2026-07-26T00:00:00.000Z',
    },
  )
  assert.equal(
    resolveAutomaticUpdateSchedule(checked, {
      now: now + 24 * 60 * 60 * 1000,
      checked_this_launch: true,
    }).due,
    true,
  )

  const startup = applyUpdatePreferencesPatch(defaults, { check_interval: 'startup' })
  assert.equal(
    resolveAutomaticUpdateSchedule(startup, {
      now,
      checked_this_launch: false,
    }).due,
    true,
  )
  assert.deepEqual(
    resolveAutomaticUpdateSchedule(startup, {
      now,
      checked_this_launch: true,
    }),
    { due: false, next_check_at: null },
  )

  const disabled = applyUpdatePreferencesPatch(defaults, { automatic_check: false })
  assert.deepEqual(
    resolveAutomaticUpdateSchedule(disabled, {
      now,
      checked_this_launch: false,
    }),
    { due: false, next_check_at: null },
  )
})

test('损坏偏好文件回退默认值且后续写入使用原子替换', async () => {
  const fixtureRoot = await mkdtemp(path.join(tmpdir(), 'termous-update-preferences-'))
  const filePath = path.join(fixtureRoot, 'update-preferences.json')

  try {
    await writeFile(filePath, '{broken json', 'utf8')
    const store = new UpdatePreferencesStore(filePath)
    assert.deepEqual(await store.load(), createDefaultUpdatePreferences())

    const saved = await store.update({
      automatic_check: false,
      automatic_download: true,
    })
    assert.equal(saved.revision, 1)

    const persisted = JSON.parse(await readFile(filePath, 'utf8')) as Record<string, unknown>
    assert.equal(persisted.schema_version, 1)
    assert.equal(persisted.automatic_check, false)
    assert.equal(persisted.automatic_download, true)
    assert.deepEqual(
      await new UpdatePreferencesStore(filePath).load(),
      saved,
    )
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true })
  }
})

test('Windows 短暂占用偏好文件时重试，持续占用时保留已保存的偏好', { skip: process.platform !== 'win32' }, async (t) => {
  const fixtureRoot = await mkdtemp(path.join(tmpdir(), 'termous-update-preferences-'))
  t.after(() => rm(fixtureRoot, { recursive: true, force: true }))
  const filePath = path.join(fixtureRoot, 'update-preferences.json')
  await writeFile(filePath, '{"schema_version":1,"revision":0}', 'utf8')
  const originalRename = fs.rename
  const sharingError = Object.assign(new Error('文件被占用'), { code: 'EPERM' })
  let failNextRename = true
  let locked = false
  const replacement = t.mock.method(fs, 'rename', async (...args: Parameters<typeof fs.rename>) => {
    if (failNextRename || locked) {
      failNextRename = false
      throw sharingError
    }
    return originalRename(...args)
  })

  const store = new UpdatePreferencesStore(filePath)
  const saved = await store.update({ automatic_check: false })
  assert.equal(replacement.mock.callCount(), 2)
  assert.equal(saved.revision, 1)

  locked = true
  await assert.rejects(store.update({ automatic_download: true }), { code: 'EPERM' })
  assert.equal(replacement.mock.callCount(), 7)
  assert.deepEqual(store.getSnapshot(), saved)
  assert.deepEqual(await new UpdatePreferencesStore(filePath).load(), saved)
  assert.deepEqual(await readdir(fixtureRoot), ['update-preferences.json'])

  locked = false
  assert.equal((await store.update({ automatic_download: true })).revision, 2)
})

test('并发偏好写入串行合并且不会丢失较早字段', async () => {
  const fixtureRoot = await mkdtemp(path.join(tmpdir(), 'termous-update-preferences-'))
  const filePath = path.join(fixtureRoot, 'update-preferences.json')

  try {
    const store = new UpdatePreferencesStore(filePath)
    const [first, second] = await Promise.all([
      store.update({ automatic_check: false }),
      store.update({ automatic_download: true }),
    ])

    assert.equal(first.revision, 1)
    assert.equal(second.revision, 2)
    assert.deepEqual(store.getSnapshot(), {
      automatic_check: false,
      check_interval: 'daily',
      automatic_download: true,
      last_checked_at: null,
      revision: 2,
    })
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true })
  }
})

test('偏好读取异常时使用内存默认值且后续仍可恢复写入', async () => {
  const fixtureRoot = await mkdtemp(path.join(tmpdir(), 'termous-update-preferences-'))
  const filePath = path.join(fixtureRoot, 'update-preferences.json')
  const observedErrors: unknown[] = []

  try {
    await mkdir(filePath)
    const store = new UpdatePreferencesStore(filePath, {
      onReadError: (error) => observedErrors.push(error),
    })
    assert.deepEqual(await store.load(), createDefaultUpdatePreferences())
    assert.equal(observedErrors.length, 1)

    await rm(filePath, { recursive: true, force: true })
    const saved = await store.update({ automatic_check: false })
    assert.equal(saved.automatic_check, false)
    assert.equal(saved.revision, 1)
    assert.deepEqual(
      await new UpdatePreferencesStore(filePath).load(),
      saved,
    )
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true })
  }
})
