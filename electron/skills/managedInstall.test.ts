import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs, { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { createAgentSkillBundleSnapshot } from '../agent/contracts/skillBundle.ts'
import { SkillInstallHistory } from './installHistory.ts'
import { SkillInstaller } from './installer.ts'
import { createSessionSkillTarget, projectSkillRoot } from './sessionTarget.ts'
import { bundleSkillFingerprints, identity, inspectSkillTree } from './skillInventory.ts'
import { checkDirectory, skillStagingPrefixes } from './installPaths.ts'

function snapshot(version: string | undefined, contents: Record<string, string>) {
  const catalog = Object.keys(contents).map(name => ({ name, description: name, entry_uri: `skill://${name}/SKILL.md` }))
  const resources = catalog.map(entry => {
    const content = contents[entry.name]!
    return { uri: entry.entry_uri, content, size: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex'), media_type: 'text/markdown; charset=utf-8' as const }
  })
  return createAgentSkillBundleSnapshot(catalog, resources, version ? { version } : undefined)
}

async function setup(t: TestContext) {
  const fixture = await realpath(await mkdtemp(path.join(tmpdir(), 'termous-managed-skills-')))
  t.after(() => rm(fixture, { recursive: true, force: true }))
  const source = path.join(fixture, 'source'), project = path.join(fixture, 'project')
  await mkdir(source)
  await mkdir(project)
  const old = { 'termous-test': 'old text', 'termous-retired': 'retired text', 'termous-local-tools': 'assistant only' }
  let bundled = snapshot('1.1.1', old)
  const storage = new SkillInstallHistory(path.join(fixture, 'history.json'))
  const create = () => new SkillInstaller({ snapshot: async () => bundled }, source, storage)
  return { fixture, project, create, storage, source, old, setBundle: (next: typeof bundled) => { bundled = next } }
}

test('同一目标从两个入口安装后保留一条记录，自动更新保护本地改动', async t => {
  const { create, project, setBundle, old } = await setup(t)
  const installer = create()
  const projectOptions = { scope: 'project', managed: true } as const
  const opened = await installer.prepare(project, 'codex', 1, projectOptions)
  assert.deepEqual(opened.skills.map(item => item.name), ['termous-retired', 'termous-test'])
  assert.equal((await installer.install(opened.id, 'safe', 1)).items.filter(item => item.status === 'installed').length, 2)
  const manual = await installer.prepare(project, 'codex', 1)
  await installer.install(manual.id, 'skip', 1)
  const rows = await create().history()
  assert.equal(rows.length, 1)
  assert.equal(rows[0]?.installed_version, '1.1.1')
  assert.equal(rows[0]?.items.length, 3)

  setBundle(snapshot('1.2.0', { 'termous-test': 'new text', 'termous-local-tools': old['termous-local-tools'] }))
  const update = await installer.prepare(project, 'codex', 1, projectOptions)
  const file = path.join(update.target_directory, 'termous-test', 'SKILL.md')
  await writeFile(file, 'original directory, edited contents')
  const result = await installer.install(update.id, 'safe', 1)
  assert.equal(result.items.find(item => item.name === 'termous-test')?.error, 'target_changed')
  assert.equal(result.items.find(item => item.name === 'termous-retired')?.status, 'removed')
  assert.equal(await readFile(file, 'utf8'), 'original directory, edited contents')
  assert.equal(await readFile(path.join(update.target_directory, 'termous-local-tools', 'SKILL.md'), 'utf8'), 'assistant only')
  assert.equal((await create().history())[0]?.items.find(item => item.name === 'termous-test')?.state, 'modified')
})

test('移走部分或整个 Skills 目录后保留记录，并能按磁盘缺失项安全补齐', async t => {
  const { create, fixture, project, old } = await setup(t)
  const installer = create()
  const first = await installer.prepare(project, 'codex', 1)
  await installer.install(first.id, 'skip', 1)
  const [record] = await installer.history()
  assert.ok(record)
  const target = path.join(project, '.agents', 'skills')
  assert.equal(record.target_directory, target)

  const missing = path.join(target, 'termous-test')
  await rename(missing, path.join(fixture, 'removed-skill'))
  const [partial] = await installer.history()
  assert.ok(partial)
  assert.equal(partial.id, record.id)
  assert.deepEqual(Object.fromEntries(partial.items.map(item => [item.name, item.state])), {
    'termous-test': 'missing',
    'termous-retired': 'current',
    'termous-local-tools': 'current',
  })
  const fill = await installer.prepareHistory(record.id, 1)
  const result = await installer.install(fill.id, 'safe', 1)
  assert.deepEqual(result.items.filter(item => item.status === 'installed').map(item => item.name), ['termous-test'])
  assert.equal(await readFile(path.join(missing, 'SKILL.md'), 'utf8'), old['termous-test'])

  await rename(target, path.join(fixture, 'removed-installation'))
  const [removed] = await installer.history()
  assert.equal(removed?.id, record.id)
  assert.equal(removed?.installed_version, undefined)
  assert.deepEqual(removed?.items.map(item => item.state), ['missing', 'missing', 'missing'])

  const reinstall = await installer.prepareHistory(record.id, 1)
  await installer.install(reinstall.id, 'safe', 1)
  const [restored] = await installer.history()
  assert.equal(restored?.id, record.id)
  assert.equal(restored?.installed_version, '1.1.1')
  assert.deepEqual(restored?.items.map(item => item.state), ['current', 'current', 'current'])
})

test('重启收尾恢复尚未发布的旧目录并保留安装记录', async t => {
  const { create, project, storage } = await setup(t)
  const installer = create()
  const plan = await installer.prepare(project, 'codex', 1)
  await installer.install(plan.id, 'skip', 1)
  const name = 'termous-test', installed = path.join(plan.target_directory, name)
  const before = (await inspectSkillTree(installed))!
  const location = { client: plan.client, target_directory: plan.target_directory, base_directory: plan.base_directory }
  const stage = await mkdtemp(skillStagingPrefixes(location)[0]!)
  const next = snapshot('1.2.0', { [name]: 'next' })
  await storage.begin({
    location, scope: 'manual',
    name, stage, stageIdentity: identity((await checkDirectory(stage))!), baseIdentity: identity((await checkDirectory(project))!),
    targetIdentity: identity((await checkDirectory(plan.target_directory))!), before,
    after: { name, fingerprint: bundleSkillFingerprints(next, name).fingerprint, scopes: ['manual'], version: '1.2.0' },
  })
  await rename(installed, path.join(stage, 'previous'))
  const reopened = create()
  await reopened.recover()
  assert.equal(await readFile(path.join(installed, 'SKILL.md'), 'utf8'), 'old text')
  assert.equal((await storage.read()).pending.length, 0)
  assert.equal((await reopened.history())[0]?.installed_version, '1.1.1')
  assert.equal(await checkDirectory(stage), null)
})

test('切回旧版或无版本随包清单时保留清单之外的已装 Skills', async t => {
  const { create, project, setBundle } = await setup(t)
  const installer = create()
  const first = await installer.prepare(project, 'codex', 1)
  await installer.install(first.id, 'skip', 1)
  const [row] = await installer.history()

  for (const [version, expected] of [['1.1.0', 'newer'], [undefined, 'retained']] as const) {
    setBundle(snapshot(version, { 'termous-test': 'old text', 'termous-added': 'new file' }))
    const plan = await installer.prepareHistory(row!.id, 1)
    assert.equal(plan.installation?.items.find(item => item.name === 'termous-retired')?.state, expected)
    const result = await installer.install(plan.id, 'safe', 1)
    assert.equal(result.items.find(item => item.name === 'termous-retired')?.status, 'skipped')
    assert.equal(await readFile(path.join(plan.target_directory, 'termous-retired', 'SKILL.md'), 'utf8'), 'retired text')
  }
})

test('发布后目标发生变更时保留备份和未完成记录', async t => {
  const { create, project, storage, setBundle } = await setup(t)
  const installer = create()
  const first = await installer.prepare(project, 'codex', 1)
  await installer.install(first.id, 'skip', 1)
  setBundle(snapshot('1.2.0', { 'termous-test': 'updated text' }))
  const update = await installer.prepare(project, 'codex', 1)
  const target = path.join(update.target_directory, 'termous-test')

  t.mock.method(fs, 'rename', async (from: Parameters<typeof fs.rename>[0], to: Parameters<typeof fs.rename>[1]) => {
    await rename(from, to)
    if (String(to) === target && String(from).endsWith('incoming')) {
      await writeFile(path.join(target, 'SKILL.md'), 'concurrent changes')
    }
  })
  const result = await installer.install(update.id, 'replace', 1)
  const failed = result.items.find(item => item.name === 'termous-test')
  assert.equal(failed?.error, 'recovery_failed')
  assert.equal(await readFile(path.join(failed!.recovery_path!, 'previous', 'SKILL.md'), 'utf8'), 'old text')
  assert.equal(await readFile(path.join(target, 'SKILL.md'), 'utf8'), 'concurrent changes')
  const { pending, records } = await storage.read()
  assert.ok(pending.some(entry => entry.name === 'termous-test'))
  assert.equal(records[0]?.skills.find(item => item.name === 'termous-test')?.version, '1.1.1')
})

test('旧安装记录可重新定位，未验证过的同名文件仍由用户保管', async t => {
  const { create, fixture, project, storage } = await setup(t)
  const installer = create()
  const existing = path.join(project, 'termous-test')
  await mkdir(existing)
  await writeFile(path.join(existing, 'SKILL.md'), 'local version')
  const plan = await installer.prepare(project, 'custom', 1)
  const registered = await installer.remember(plan.id, 1)

  const moved = path.join(fixture, 'moved')
  await rename(project, moved)
  const relocated = await installer.relocate(registered.id, moved)
  assert.equal(relocated.target_directory, moved)
  assert.equal(relocated.items.find(item => item.name === 'termous-test')?.state, 'conflict')
  assert.deepEqual((await storage.read()).records[0]?.skills, [])
  assert.equal(await readFile(path.join(moved, 'termous-test', 'SKILL.md'), 'utf8'), 'local version')
})

test('项目目录使用各自 Git 工作树，非 Git 目录回退到当前目录', async t => {
  const { fixture, project } = await setup(t)
  const home = path.join(fixture, 'home'), other = path.join(fixture, 'worktree'), plain = path.join(fixture, 'plain')
  const metadata = path.join(project, '.git', 'worktrees', 'test')
  await Promise.all([mkdir(home), mkdir(other), mkdir(plain), mkdir(metadata, { recursive: true })])
  await writeFile(path.join(project, '.git', 'HEAD'), 'ref: refs/heads/main\n')
  await writeFile(path.join(metadata, 'HEAD'), 'ref: refs/heads/test\n')
  await writeFile(path.join(other, '.git'), `gitdir: ${metadata}\n`)
  const subdir = path.join(other, 'docs')
  await mkdir(subdir)
  assert.equal(await projectSkillRoot(subdir, home), other)
  assert.equal(await projectSkillRoot(project, home), project)
  assert.equal(await projectSkillRoot(plain, home), plain)
  await assert.rejects(projectSkillRoot(home, home), /unsafe_path/)
})

test('非本机 Core 的会话目录不能作为本机 Skills 安装目标', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }))
  const resolve = createSessionSkillTarget(async () => ({ apiBaseUrl: 'https://core.example.invalid', apiToken: 'test-token' }), () => '')

  await assert.rejects(resolve({ engine_id: 'codex', session_id: 'thread', source_id: 'source', generation: 'generation' }), /non_local_core/)
  assert.equal(fetch.mock.callCount(), 0)
})
