import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { parseDocument } from 'yaml'

async function load(name) {
  const document = parseDocument(await readFile(new URL(`../../.github/${name}`, import.meta.url), 'utf8'), { uniqueKeys: true })
  assert.deepEqual(document.errors, [])
  return document.toJS()
}

test('CI 与 Release 从对应源码声明读取完整固定的 Node 版本', async () => {
  const packageJson = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'))
  assert.match(packageJson.engines.node, /^\d+\.\d+\.\d+$/)
  for (const [name, versionFile] of [
    ['buildtoolchain', 'termous-buildtools/build/work/sources/web/package.json'],
    ['release-tools', 'web/package.json'],
  ]) {
    const action = await load(`actions/${name}/action.yml`)
    const setup = action.runs.steps.filter(step => step.uses?.startsWith('actions/setup-node@'))
    assert.equal(setup.length, 1)
    assert.equal(setup[0].with['node-version-file'], versionFile)
    assert.equal(setup[0].with['node-version'], undefined)
  }
})

test('CI 与 Release 共用三平台构建和同一份提交锁', async () => {
  const ci = await load('workflows/ci.yml')
  const release = await load('workflows/release.yml')
  const targets = [ ['windows', 'x64'], ['linux', 'x64'], ['macos', 'arm64'] ]
  for (const workflow of [ci, release]) {
    assert.deepEqual(workflow.jobs.build.strategy.matrix.include.map(v => [v.platform, v.arch]), targets)
    const setup = workflow.jobs.build.steps.find(s => s.uses === './web/.github/actions/buildtoolchain')
    assert.match(setup.with['source-lock'], /needs\..*outputs\.source_lock/)
    assert.equal(workflow.jobs.build.steps.filter(s => s.run?.includes('build.py build')).length, 1)
    assert.doesNotMatch(JSON.stringify(workflow), /macos-15-intel|merge-macos|resolve-core-dependencies/)
  }
  const ordinary = ci.jobs.sources.steps.find(s => s.id === 'sources')
  assert.match(ordinary.run, /--matching-branch/)
  assert.doesNotMatch(ordinary.run, /--release-tags/)
  const publishing = release.jobs.metadata.steps.find(s => s.id === 'sources')
  assert.doesNotMatch(publishing.run, /--matching-branch/)
  assert.match(publishing.run, /--web-sha/)
  assert.match(publishing.run, /--release-tags web\/\.github\/release-tags\.json/)
  assert.match(publishing.run, /"\$declared_version" != "\$RELEASE_VERSION"/)
  assert.equal(publishing.env.RELEASE_VERSION, '${{ steps.release.outputs.version }}')
  const tags = JSON.parse(await readFile(new URL('../../.github/release-tags.json', import.meta.url), 'utf8'))
  for (const component of ['core', 'remote', 'rdp', 'libwebrtc', 'video']) {
    assert.match(tags[component], /^v\d+\.\d+\.\d+(?:-[\w.-]+)?$/)
  }
})

test('CI 保持只读且不消费 GitHub 发布凭据', async () => {
  const ci = await load('workflows/ci.yml')
  assert.deepEqual(ci.permissions, { contents: 'read' })
  assert.match(ci.jobs.sources.if, /head.repo.full_name == github.repository/)
  assert.doesNotMatch(JSON.stringify(ci), /contents.*write|gh release|upload-artifact|download-artifact|actions\/cache/)
  for (const job of Object.values(ci.jobs)) for (const step of job.steps ?? []) {
    if (step.uses?.startsWith('actions/checkout@')) assert.equal(step.with['persist-credentials'], false)
  }
})

test('CI 与 Release 仅在 Linux 构建步骤显式配置 Worker 隔离验收', async () => {
  for (const name of ['ci', 'release']) {
    const workflow = await load(`workflows/${name}.yml`)
    const configured = Object.values(workflow.jobs).flatMap(job => job.steps ?? [])
      .filter(step => step.env?.TERMOUS_ELECTRON_ACCEPTANCE_NO_SANDBOX !== undefined)
    assert.equal(configured.length, 1)
    assert.match(configured[0].run, /build\.py build/)
    assert.match(configured[0].run, /xvfb-run/)
    assert.equal(configured[0].env.TERMOUS_ELECTRON_ACCEPTANCE_NO_SANDBOX,
      "${{ matrix.platform == 'linux' && '1' || '0' }}")
    assert.doesNotMatch(JSON.stringify(workflow.env ?? {}), /ACCEPTANCE_NO_SANDBOX/)
  }
})

test('工具准备在固定源码检出后读取版本，Git 令牌不流入编译工具', async () => {
  const action = await load('actions/buildtoolchain/action.yml')
  const steps = action.runs.steps
  const checkout = steps.findIndex(s => s.name === 'Checkout locked sources')
  assert.ok(checkout >= 0)
  for (const name of ['setup-go', 'setup-node', 'action-setup']) {
    assert.ok(steps.findIndex(s => s.uses?.includes(name + '@')) > checkout)
  }
  const tokenSteps = steps.filter(s => s.env?.TERMOUS_REPOSITORIES_READ_TOKEN)
  assert.deepEqual(tokenSteps.map(s => s.name), ['Checkout locked sources'])
  assert.ok(steps.some(s => s.run?.includes('libfuse3-dev')))
  assert.ok(steps.some(s => s.run?.includes('macfuse')))
})

test('Linux 构建准备提供合成 HDR 测试所需的 Vulkan 运行库和软件驱动', async () => {
  const action = await load('actions/buildtoolchain/action.yml')
  const linux = action.runs.steps.find(s => s.name === 'Install Linux native prerequisites')
  assert.equal(linux.if, "inputs.platform == 'linux'")
  const install = linux.run.replace(/\\\n/g, ' ').split('\n')
    .find(line => line.includes('apt-get install'))
  assert.ok(install)
  const packages = new Set(install.trim().split(/\s+/))
  for (const name of ['libvulkan1', 'mesa-vulkan-drivers']) {
    assert.ok(packages.has(name), `Linux 缺少 HDR 测试运行依赖: ${name}`)
  }
})

test('MinIO 归档遵循分支与发布规则，仅使用本次报告且取消后停止', async () => {
  for (const name of ['ci', 'release']) {
    const w = await load(`workflows/${name}.yml`)
    const steps = w.jobs.build.steps
    const build = steps.find(s => s.id === 'desktop-build')
    const archive = steps.find(s => s.name === 'Archive build artifacts')
    assert.match(build.run, /build\.py build --no-upload/)
    assert.equal(build.env.TERMOUS_ARCHIVE_KIND, name)
    assert.equal(build.env.TERMOUS_ARCHIVE_STARTED, undefined)
    const context = steps.find(s => s.name === 'Resolve archive attempt context')
    assert.equal(context.run, 'python termous-buildtools/ci.py archive-context')
    assert.equal(context.env.GH_TOKEN, '${{ github.token }}')
    assert.ok(steps.indexOf(context) < steps.indexOf(build))
    assert.equal(w.jobs.build.permissions.actions, 'read')
    assert.match(archive.if, /!cancelled\(\)/)
    assert.match(archive.if, /steps.desktop-build.outputs.run_report != ''/)
    if (name === 'ci') {
      assert.equal(w.on.workflow_dispatch, null)
      assert.equal(archive.if, "${{ !cancelled() && github.ref == 'refs/heads/main' && steps.desktop-build.outputs.run_report != '' }}")
    } else {
      assert.equal(w.on.workflow_dispatch.inputs.upload.type, 'boolean')
      assert.equal(w.on.workflow_dispatch.inputs.upload.default, false)
      assert.match(archive.if, /inputs.upload == true/)
      assert.match(archive.if, /vars.TERMOUS_UPLOAD_ARTIFACTS == 'true'/)
    }
    assert.equal(archive.env.RUN_REPORT, '${{ steps.desktop-build.outputs.run_report }}')
    assert.match(archive.run, /build\.py upload.*--report "\$RUN_REPORT"/)
    assert.equal(archive['continue-on-error'], undefined)
    assert.ok(steps.indexOf(archive) > steps.indexOf(build))
    const credentialSteps = Object.values(w.jobs).flatMap(job => job.steps ?? [])
      .filter(s => Object.keys(s.env ?? {}).some(key => key.startsWith('TERMOUS_MINIO_')))
    assert.deepEqual(credentialSteps.map(s => s.name), ['Archive build artifacts', 'Prune shared archives'])
    for (const key of ['ACCESS_KEY', 'SECRET_KEY', 'SESSION_TOKEN']) {
      assert.equal(archive.env[`TERMOUS_MINIO_${key}`], '${{ secrets.TERMOUS_MINIO_' + key + ' }}')
    }
    if (name === 'release') assert.ok(steps.indexOf(archive) < steps.findIndex(s => s.name.startsWith('Upload')))
    const retention = w.jobs['archive-retention']
    assert.match(retention.if, /always\(\)/)
    assert.match(retention.if, /outputs.buildtools_sha != ''/)
    assert.deepEqual(retention.permissions, { contents: 'read' })
    assert.deepEqual(retention.needs, [name === 'ci' ? 'sources' : 'metadata', 'build'])
    const prune = retention.steps.find(s => s.name === 'Prune shared archives')
    assert.match(prune.run, /build\.py prune-archives --config/)
    assert.doesNotMatch(prune.run, /prune-ci|--report|--keep/)
    for (const key of ['ACCESS_KEY', 'SECRET_KEY', 'SESSION_TOKEN']) {
      assert.equal(prune.env[`TERMOUS_MINIO_${key}`], '${{ secrets.TERMOUS_MINIO_' + key + ' }}')
    }
    if (name === 'ci') assert.match(retention.if, /github.ref == 'refs\/heads\/main'/)
    else {
      assert.equal(retention.environment, 'release')
      assert.match(retention.if, /inputs.upload == true/)
      assert.match(retention.if, /vars.TERMOUS_UPLOAD_ARTIFACTS == 'true'/)
    }
  }
  for (const name of ['ci', 'release']) {
    const w = await load(`workflows/${name}.yml`)
    assert.doesNotMatch(JSON.stringify(w), /archive_started/)
  }
  const action = await load('actions/buildtoolchain/action.yml')
  assert.ok(action.runs.steps.some(s => s.run === 'python termous-buildtools/ci.py bootstrap'))
  assert.ok(action.runs.steps.every(s => !s.run?.includes('pip install ./termous-buildtools')))
})
