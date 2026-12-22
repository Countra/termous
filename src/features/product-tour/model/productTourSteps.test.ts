import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PRODUCT_TOUR_VERSION,
  buildProductTourLabels,
  buildProductTourSteps,
} from './productTourSteps.ts'
import { productTourHighlights } from './productTourHighlights.ts'
import { productTourBasics, productTourFeatureTopics, productTourTopics } from './productTourTopics.ts'

const translate = (key: string) => key

test('专题引导使用独立内容版本', () => {
  assert.equal(PRODUCT_TOUR_VERSION, 8)
  const permanent = [productTourBasics, ...productTourFeatureTopics]
  assert.deepEqual(Object.fromEntries(permanent.map(({ id, version }) => [id, version])), {
    basics: 8, connections: 8, workstation: 1, commands: 1, files: 7, notes: 1, desktop: 9, automation: 8,
    agent: 7, codingAgent: 2, extensions: 7, cloud: 7, remote: 9, sharing: 2, tools: 8,
  })
  const counts = {
    basics: 13, connections: 11, workstation: 6, commands: 5, files: 11, notes: 4, desktop: 8, automation: 12,
    agent: 11, codingAgent: 5, extensions: 6, cloud: 6, remote: 8, sharing: 4, tools: 8,
  }
  for (const [id, count] of Object.entries(counts)) {
    assert.equal(permanent.find(topic => topic.id === id)?.steps.length, count, id)
  }
})

test('核心使用向导按页面集中介绍功能', () => {
  const steps = buildProductTourSteps(translate)

  assert.deepEqual([...steps.slice(0, 27), steps[steps.length - 1]!].map((step) => step.id), [
    'welcome',
    'vaultNav',
    'vaultActions',
    'credentialEditor',
    'hostsNav',
    'hostEditor',
    'hostConnections',
    'fileProfiles',
    'topbarConnect',
    'workbench',
    'workbenchTools',
    'files',
    'filesBookmarks',
    'filesLocalDirectory',
    'filesTransfers',
    'mounts',
    'mountsRuntime',
    'forwards',
    'snippets',
    'audit',
    'settings',
    'settingsTerminal',
    'settingsMount',
    'settingsMcp',
    'settingsSkills',
    'settingsAgent',
    'settingsData',
    'finish',
  ])
  assert.match(steps.find((step) => step.id === 'vaultNav')?.element ?? '', /nav-vault/)
  assert.match(steps.find((step) => step.id === 'hostConnections')?.element ?? '', /host-connection-catalog/)
  assert.match(steps.find((step) => step.id === 'workbenchTools')?.element ?? '', /workbench-tools/)
  assert.match(steps.find((step) => step.id === 'files')?.element ?? '', /files-workspace/)
  assert.match(steps.find((step) => step.id === 'forwards')?.element ?? '', /forwards-overview/)
  assert.match(steps.find((step) => step.id === 'snippets')?.element ?? '', /snippets-workspace/)
  assert.match(steps.find((step) => step.id === 'settings')?.element ?? '', /settings-workspace/)
  assert.equal(steps[steps.length - 1].id, 'finish')
  assert.equal(steps[steps.length - 1].element, undefined)
})

test('文件入口介绍不触发准备动作，设置仅定位激活面板', () => {
  const steps = buildProductTourSteps(translate)
  for (const step of steps.filter((step) => ['files', 'mounts', 'audit'].includes(step.route ?? ''))) {
    assert.equal(step.preparation, undefined, step.id)
  }
  for (const step of steps.filter((step) => step.preparation?.startsWith('settings'))) {
    assert.equal(step.route, 'settings')
    assert.match(step.element ?? '', /\[role="tabpanel"\]\[aria-hidden="false"\]/)
  }
})

test('新增功能与设置步骤仅作讲解，凭据与主机等步骤保持原行为', () => {
  const steps = buildProductTourSteps(translate)

  assert.deepEqual(steps.slice(0, 27).filter((step) => step.disableActiveInteraction).map((step) => step.id), [
    'fileProfiles',
    'mounts',
    'mountsRuntime',
    'audit',
    'settingsTerminal',
    'settingsMount',
    'settingsMcp',
    'settingsSkills',
    'settingsAgent',
    'settingsData',
  ])
  for (const id of ['credentialEditor', 'hostEditor', 'hostConnections', 'settings']) {
    assert.equal(steps.find((step) => step.id === id)?.disableActiveInteraction ?? false, false, id)
  }
})

test('专题步骤唯一、完整且不允许在讲解期间触发业务操作', () => {
  const catalog = buildProductTourSteps(translate)
  const referenced = new Set<string>()
  assert.equal(new Set(catalog.map((step) => step.id)).size, catalog.length)
  for (const topic of productTourTopics) {
    const steps = buildProductTourSteps(translate, topic.id)
    assert.deepEqual(steps.map((step) => step.id), topic.steps)
    assert.equal(new Set(topic.steps).size, steps.length)
    assert.ok(steps.every((step) => step.disableActiveInteraction))
    steps.forEach((step) => referenced.add(step.id))
  }
  assert.deepEqual([...referenced].sort(), catalog.map((step) => step.id).sort())
  assert.equal(buildProductTourSteps(translate, 'basics').length, 13)
  for (const step of catalog.filter(step => step.fallbackElement)) {
    assert.equal(step.fallbackDescription, `productTour.steps.${step.id}.fallbackDescription`)
  }
  assert.equal(catalog.find(step => step.id === 'automationHistory')?.workflowView, 'runs')
  assert.ok(catalog.filter(step => step.workflowView && step.id !== 'automationHistory').every(step => step.workflowView === 'scripts'))
})

test('新功能速览复用专题步骤，不依赖编程智能体或自动打开业务编辑器', () => {
  const highlights = buildProductTourSteps(translate, 'highlights')
  assert.ok(Number.isSafeInteger(productTourHighlights.version) && productTourHighlights.version > 0)
  assert.deepEqual(highlights.map(step => step.id), [
    'terminalCompletion', 'workbenchFiles', 'workbenchNotes', 'commandConsole', 'deviceSharing', 'fileDelivery',
    'hostEnvironments', 'mountDevelopment', 'remoteAutomation', 'remoteViewing', 'automationSource', 'automationTrial',
    'automationVersions', 'settingsUpdates',
  ])
  const details = new Set<string>(productTourFeatureTopics.flatMap(topic => [...topic.steps]))
  for (const step of highlights) {
    assert.ok(details.has(step.id), step.id)
    assert.notEqual(step.route, 'coding-agent')
    assert.ok(!['credentialEditor', 'hostEditor', 'hostConnections'].includes(step.preparation ?? ''), step.id)
  }
})

test('共享与直传只切换设置页签', () => {
  assert.deepEqual(buildProductTourSteps(translate, 'sharing').map(step => step.preparation),
    [undefined, undefined, undefined, 'settingsConnection'])
})

test('笔记、搜索与编程智能体专题只导航和高亮', () => {
  const notes = buildProductTourSteps(translate, 'notes')
  assert.deepEqual(notes.map(step => step.route), ['notes', 'notes', 'notes', undefined])
  assert.ok(notes.slice(0, -1).every(step => step.fallbackElement))
  assert.ok(buildProductTourSteps(translate, 'basics').some(step => step.id === 'globalSearch'))

  const coding = buildProductTourSteps(translate, 'codingAgent')
  assert.ok(coding.every(step => step.route === 'coding-agent'))
  assert.ok(coding.every(step => step.fallbackElement))
  assert.ok([...notes, ...coding].every(step => step.preparation === undefined && step.disableActiveInteraction))
})

test('Driver 文案保留进度占位符', () => {
  const labels = buildProductTourLabels((key, options) => (
    key === 'productTour.progress'
      ? `${String(options?.current)} / ${String(options?.total)}`
      : key
  ))

  assert.equal(labels.progress, '{{current}} / {{total}}')
  assert.equal(labels.skip, 'productTour.skip')
  assert.equal(labels.close, 'productTour.close')
})

test('基础导览与连接专题先介绍凭据，再介绍主机', () => {
  for (const topic of ['basics', 'connections'] as const) {
    const ids = buildProductTourSteps(translate, topic).map((step) => step.id)
    assert.ok(ids.indexOf('vaultNav') >= 0, topic)
    assert.ok(ids.indexOf('vaultNav') < ids.indexOf('hostsNav'), topic)
  }
})

test('专题提供返回列表与完成并返回，保留底层全览的跳过语义', () => {
  for (const { id } of productTourTopics) {
    const labels = buildProductTourLabels(translate, id)
    assert.equal(labels.skip, 'productTour.backToTopics', id)
    assert.equal(labels.done, 'productTour.finishTopic', id)
  }
})
