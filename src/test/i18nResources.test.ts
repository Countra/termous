import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { SHORTCUT_ACTIONS, SHORTCUT_SCOPES } from '#entities/shortcuts'
import { mcpScopes } from '#entities/mcp-access'
import {
  agentResourceConnectionStatuses,
  agentSlashCandidateDisabledReasons,
  agentSlashCommandIds,
  agentSlashResourceKinds,
} from '#entities/agent'
import { mcpScopeGroups } from '../features/mcp-access/model/mcpScopeCatalog.ts'
import { buildProductTourSteps } from '../features/product-tour/model/productTourSteps.ts'
import { productTourTopics } from '../features/product-tour/model/productTourTopics.ts'
import { portabilityDatasets } from '../features/settings/model/dataPortability.ts'

type TranslationTree = Record<string, unknown>

const sourceRoot = fileURLToPath(new URL('../', import.meta.url))
const zhCN = readTranslations('zh-CN')
const enUS = readTranslations('en-US')
const zhCNPluralRules = new Intl.PluralRules('zh-CN').resolvedOptions().pluralCategories
const enUSPluralRules = new Intl.PluralRules('en-US').resolvedOptions().pluralCategories

test('中英文翻译资源拥有一致的键集合', () => {
  assert.deepEqual(canonicalKeys(zhCN), canonicalKeys(enUS))
})

test('代码中的字面量翻译键均已配置', () => {
  const missing = new Set<string>()
  for (const file of sourceFiles(sourceRoot)) {
    const content = readFileSync(file, 'utf8')
    const pattern = /(?<![A-Za-z0-9_])t\(\s*['"]([^'"]+)['"]/g
    for (const match of content.matchAll(pattern)) {
      if (!hasTranslation(zhCN, match[1], zhCNPluralRules) || !hasTranslation(enUS, match[1], enUSPluralRules)) {
        missing.add(match[1])
      }
    }
  }
  assert.deepEqual([...missing].sort(), [])
})

test('使用向导动态步骤键拥有完整双语翻译', () => {
  for (const [locale, translations] of [['zh-CN', zhCN], ['en-US', enUS]] as const) {
    const steps = buildProductTourSteps((key) => {
      const value = translationValue(translations, key)
      assert.equal(typeof value, 'string', `${locale}: ${key}`)
      return value as string
    })
    assert.equal(new Set(steps.map((step) => step.id)).size, steps.length, locale)
    for (const topic of productTourTopics) {
      for (const field of ['title', 'description']) {
        assert.equal(typeof translationValue(translations, `productTour.topics.${topic.id}.${field}`), 'string', `${locale}: ${topic.id}.${field}`)
      }
    }
  }
})

test('顶部空会话标签使用统一的双语文案', () => {
  assert.equal(translationValue(zhCN, 'app.noSessions'), '暂无会话')
  assert.equal(translationValue(enUS, 'app.noSessions'), 'No sessions')
})

test('公共布尔值详情文案拥有完整双语翻译', () => {
  assert.equal(translationValue(zhCN, 'app.yes'), '是')
  assert.equal(translationValue(zhCN, 'app.no'), '否')
  assert.equal(translationValue(enUS, 'app.yes'), 'Yes')
  assert.equal(translationValue(enUS, 'app.no'), 'No')
})

test('斜杠命令、候选状态与 Profile 连接文案拥有完整双语翻译', () => {
  assertBilingualString('agent.slash.processing')
  for (const command of agentSlashCommandIds) {
    assertBilingualString(`agent.slash.commands.${command}.title`)
    assertBilingualString(`agent.slash.commands.${command}.description`)
  }
  for (const kind of agentSlashResourceKinds) {
    assertBilingualString(`agent.slash.resourceKind.${kind}.title`)
    assertBilingualString(`agent.slash.resourceKind.${kind}.description`)
  }
  for (const status of ['ready', 'connected', 'connecting', 'waiting_host_trust', 'disconnected', 'failed', 'unavailable']) {
    assertBilingualString(`agent.slash.status.${status}`)
  }
  for (const status of agentResourceConnectionStatuses) {
    assertBilingualString(`agent.slash.connection.status.${status}`)
  }
  for (const reason of [
    ...agentSlashCandidateDisabledReasons,
    'active_run',
    'queued_edit',
    'queued_messages',
    'resource_busy',
    'mutation_busy',
    'compression_unavailable',
    'empty_draft',
    'workspace_unavailable',
  ]) {
    assertBilingualString(`agent.slash.disabled.${reason}`)
  }
  for (const code of [
    'AGENT_RESOURCE_CONNECTION_QUERY_FAILED',
    'AGENT_RESOURCE_CONNECTION_FAILED',
    'AGENT_RESOURCE_CONNECTION_CANCEL_FAILED',
    'AGENT_RESOURCE_CONNECTION_CONFLICT',
    'AGENT_RESOURCE_CONNECTION_TIMEOUT',
    'AGENT_REVISION_CONFLICT',
    'AGENT_RUN_CONFLICT',
    'AGENT_NOT_READY',
    'AGENT_RESOURCE_BINDING_UNAVAILABLE',
    'SSH_CONNECT_FAILED',
    'SSH_AUTH_FAILED',
    'HOST_KEY_UNKNOWN',
    'HOST_KEY_CHANGED',
    'JUMP_HOST_FAILED',
    'NETWORK_ERROR',
    'REQUEST_TIMEOUT',
    'REQUEST_ABORTED',
    'VALIDATION_ERROR',
    'NOT_FOUND',
    'INTERNAL_ERROR',
    'unknown',
  ]) {
    assertBilingualString(`agent.slash.connection.error.${code}`)
  }
})

test('中文界面统一使用 AI 助手产品名称', () => {
  assert.equal(translationValue(zhCN, 'nav.agent'), 'AI 助手')
  assert.equal(translationValue(zhCN, 'agent.message.agent'), 'AI 助手')
  assert.equal(translationValue(zhCN, 'settings.tabAgent'), 'AI 助手')
  assert.equal(translationValue(zhCN, 'settings.mcp.builtinAgentName'), 'Termous AI 助手')
  assert.equal(translationValue(zhCN, 'settings.mcp.managedByAgent'), 'AI 助手托管')

  const productNameKeys = flattenKeys(zhCN).filter((key) => (
    key === 'nav.agent'
    || key.startsWith('agent.')
    || key === 'settings.tabAgent'
    || key.startsWith('settings.agent.')
    || key === 'settings.mcp.builtinAgentName'
    || key === 'settings.mcp.managedByAgent'
  ))
  const legacyKeys = productNameKeys.filter((key) => {
    const value = translationValue(zhCN, key)
    return typeof value === 'string' && /\bAgent\b/u.test(value)
  })
  assert.deepEqual(legacyKeys, [])
})

test('端口转发实时速度文案和格式保持一致', () => {
  assert.equal(translationValue(zhCN, 'forwards.sendRate'), '发送速度')
  assert.equal(translationValue(zhCN, 'forwards.receiveRate'), '接收速度')
  assert.equal(translationValue(enUS, 'forwards.sendRate'), 'Send rate')
  assert.equal(translationValue(enUS, 'forwards.receiveRate'), 'Receive rate')
  assert.equal(translationValue(zhCN, 'forwards.totalTraffic'), '累计流量')
  assert.equal(translationValue(enUS, 'forwards.totalTraffic'), 'Total traffic')
  assert.equal(translationValue(zhCN, 'forwards.speedValue'), '{{value}}/s')
  assert.equal(translationValue(enUS, 'forwards.speedValue'), '{{value}}/s')
})

test('主机指纹消费者类型均渲染为双语业务文案', () => {
  for (const consumer of ['session', 'sftp', 'forward', 'alias_sync']) {
    const key = `hostKey.consumer.${consumer}`
    assertBilingualString(key)
    assert.notEqual(translationValue(zhCN, key), key)
    assert.notEqual(translationValue(enUS, key), key)
  }
  assert.equal(translationValue(zhCN, 'hostKey.consumer.alias_sync'), '别名同步')
  assert.equal(translationValue(enUS, 'hostKey.consumer.alias_sync'), 'Alias sync')
})

test('别名同步任务、目标与阶段状态拥有完整双语文案', () => {
  for (const status of [
    'queued',
    'loading_source',
    'running',
    'cancelling',
    'completed',
    'partial_failed',
    'failed',
    'cancelled',
  ]) {
    assertBilingualString(`workbench.aliases.sync.taskStatus.${status}`)
  }
  for (const status of [
    'pending',
    'running',
    'succeeded',
    'skipped',
    'failed',
    'cancelled',
    'uncertain',
  ]) {
    assertBilingualString(`workbench.aliases.sync.targetStatus.${status}`)
  }
  for (const phase of [
    'resolving',
    'connecting',
    'waiting_host_trust',
    'reading',
    'merging',
    'committing',
  ]) {
    assertBilingualString(`workbench.aliases.sync.targetPhase.${phase}`)
  }
  for (const reason of ['no_changes', 'shell_mismatch']) {
    assertBilingualString(`workbench.aliases.sync.skipReason.${reason}`)
  }
  for (const status of ['applied', 'next_prompt', 'reconnect_required']) {
    assertBilingualString(`workbench.aliases.sync.applyStatus.${status}`)
  }
  for (const error of [
    'connectionInvalid',
    'connectionNotFound',
    'credentialLocked',
    'sshAuthFailed',
    'sshConnectFailed',
    'jumpHostFailed',
    'hostKeyRejected',
    'hostKeyExpired',
    'hostKeyUnavailable',
  ]) {
    assertBilingualString(`workbench.aliases.sync.errors.${error}`)
  }
})

test('智能补全动态来源和设置文案在中英文资源中完整对应', () => {
  for (const source of ['native', 'alias', 'snippet', 'history', 'directory', 'other']) {
    const key = `terminal.completion.sources.${source}`
    assert.equal(typeof translationValue(zhCN, key), 'string', key)
    assert.equal(typeof translationValue(enUS, key), 'string', key)
  }
  for (const key of [
    'terminal.completion.label',
    'terminal.completion.exact',
    'settings.completionTitle',
    'settings.completionEnabled',
    'settings.completionHint',
    'settings.completionProviders',
    'settings.completionProvidersHint',
    'settings.completionProvidersEnabled',
    'settings.completionProvidersPaused',
  ]) {
    assert.equal(typeof translationValue(zhCN, key), 'string', key)
    assert.equal(typeof translationValue(enUS, key), 'string', key)
  }
  for (const source of ['native', 'alias', 'snippet', 'history', 'directory']) {
    for (const field of ['name', 'description']) {
      const key = `settings.completionProvider.${source}.${field}`
      assert.equal(typeof translationValue(zhCN, key), 'string', key)
      assert.equal(typeof translationValue(enUS, key), 'string', key)
    }
  }
})

test('MCP 动态权限名称与说明在中英文资源中完整对应', () => {
  for (const kind of ['images', 'volumes', 'networks']) {
    assertBilingualString(`settings.mcp.approval.dockerResource.${kind}`)
  }
  for (const field of ['dockerImageTag', 'dockerTagImpact', 'dockerContainer', 'dockerInternal', 'impact', 'dockerVolumeRemoval', 'dockerRemoval']) {
    assertBilingualString(`settings.mcp.approval.${field}`)
  }
  for (const action of ['tag', 'connect', 'disconnect']) {
    assertBilingualString(`settings.mcp.approval.remoteOpsAction.${action}`)
  }
  for (const scope of mcpScopes) {
    const key = scope.replace(/:/g, '_')
    assertBilingualString(`settings.mcp.scope.${key}`)
    assertBilingualString(`settings.mcp.scopeDescription.${key}`)
  }
  for (const { key } of mcpScopeGroups) {
    assertBilingualString(`settings.mcp.permissionGroup.${key}`)
    assertBilingualString(`settings.mcp.permissionGroupHint.${key}`)
  }
})

test('选择性备份恢复数据集拥有完整双语文案', () => {
  for (const dataset of portabilityDatasets) {
    assertBilingualString(`settings.data.datasets.${dataset}`)
  }
})

test('快捷键动作目录、作用域和管理交互拥有完整双语文案', () => {
  for (const action of SHORTCUT_ACTIONS) {
    const actionKey = action.id.replace(/\./g, '_')
    for (const field of ['name', 'description']) {
      assertBilingualString(`settings.shortcuts.actions.${actionKey}.${field}`)
    }
    assertBilingualString(`settings.shortcuts.groups.${action.group}`)
  }

  for (const scope of SHORTCUT_SCOPES) {
    assertBilingualString(`settings.shortcuts.scopes.${scope.replace(/\./g, '_')}`)
  }

  for (const key of [
    'settings.tabShortcuts',
    'settings.shortcuts.searchPlaceholder',
    'settings.shortcuts.customizedCount',
    'settings.shortcuts.resetAll',
    'settings.shortcuts.resetAllTitle',
    'settings.shortcuts.resetAllDescription',
    'settings.shortcuts.resetAllConfirm',
    'settings.shortcuts.resetAllSuccess',
    'settings.shortcuts.resetAllFailed',
    'settings.shortcuts.emptySearch',
    'settings.shortcuts.status.default',
    'settings.shortcuts.status.custom',
    'settings.shortcuts.status.unbound',
    'settings.shortcuts.binding.edit',
    'settings.shortcuts.binding.add',
    'settings.shortcuts.binding.remove',
    'settings.shortcuts.binding.restore',
    'settings.shortcuts.binding.restoreTitle',
    'settings.shortcuts.binding.restoreDescription',
    'settings.shortcuts.binding.restoreConfirm',
    'settings.shortcuts.binding.restoreSuccess',
    'settings.shortcuts.binding.restoreFailed',
    'settings.shortcuts.binding.saveSuccess',
    'settings.shortcuts.binding.saveFailed',
    'settings.shortcuts.binding.slot',
    'settings.shortcuts.binding.none',
    'settings.shortcuts.recorder.title',
    'settings.shortcuts.recorder.description',
    'settings.shortcuts.recorder.listening',
    'settings.shortcuts.recorder.listeningHint',
    'settings.shortcuts.recorder.captured',
    'settings.shortcuts.recorder.replaceHint',
    'settings.shortcuts.recorder.save',
    'settings.shortcuts.recorder.cancel',
    'settings.shortcuts.recorder.clearAll',
    'settings.shortcuts.recorder.modifierOnly',
    'settings.shortcuts.recorder.invalidKey',
    'settings.shortcuts.recorder.duplicate',
    'settings.shortcuts.recorder.tooMany',
    'settings.shortcuts.conflict.title',
    'settings.shortcuts.conflict.description',
    'settings.shortcuts.conflict.ambiguous',
    'settings.shortcuts.reserved.title',
    'settings.shortcuts.reserved.description',
  ]) {
    assertBilingualString(key)
  }

  for (const reason of [
    'focus_traversal',
    'dismiss',
    'context_menu',
    'diagnostics',
    'aria_navigation',
    'file_selection',
    'terminal_search',
    'terminal_interrupt',
    'code_editor',
  ]) {
    assertBilingualString(`settings.shortcuts.reserved.${reason}`)
  }
})

function readTranslations(locale: string) {
  const path = join(sourceRoot, 'shared', 'i18n', 'locales', locale, 'translation.json')
  const workflow = join(sourceRoot, 'shared', 'i18n', 'locales', locale, 'desktop-workflow.json')
  const analysis = join(sourceRoot, 'shared', 'i18n', 'locales', locale, 'analysis-workspace.json')
  const readModule = (name: string) => JSON.parse(readFileSync(join(sourceRoot, 'shared', 'i18n', 'locales', locale, `${name}.json`), 'utf8'))
  return { ...JSON.parse(readFileSync(path, 'utf8')),
    appSearch: readModule('app-search'), notes: readModule('notes'), codingAgent: readModule('coding-agent'), extensions: readModule('extensions'), localTools: readModule('local-tools'), webSearch: readModule('web-search'),
    mcpPreparation: readModule('mcp-preparation'), fileReview: readModule('file-review'), agentNavigation: readModule('agent-navigation'),
    deviceSharing: readModule('device-sharing'), desktopWorkflow: {
    ...JSON.parse(readFileSync(workflow, 'utf8')), analysisWorkspace: JSON.parse(readFileSync(analysis, 'utf8')),
  } } as TranslationTree
}

function sourceFiles(directory: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      files.push(...sourceFiles(path))
    } else if (entry.isFile() && (extname(entry.name) === '.ts' || extname(entry.name) === '.tsx')) {
      files.push(path)
    }
  }
  return files
}

function canonicalKeys(tree: TranslationTree) {
  return [...new Set(flattenKeys(tree).map((key) => key.replace(/_(?:one|other)$/, '')))].sort()
}

function flattenKeys(tree: TranslationTree, prefix = ''): string[] {
  const keys: string[] = []
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      keys.push(...flattenKeys(value as TranslationTree, path))
    } else {
      keys.push(path)
    }
  }
  return keys
}

function hasTranslation(tree: TranslationTree, key: string, pluralRules: string[]) {
  let current: unknown = tree
  const segments = key.split('.')
  for (const [index, segment] of segments.entries()) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) {
      return false
    }
    const node = current as TranslationTree
    if (!(segment in node)) {
      if (
        index === segments.length - 1
        && pluralRules.every(rule => typeof node[`${segment}_${rule}`] === 'string')
      ) {
        return true
      }
      return false
    }
    current = node[segment]
  }
  return typeof current === 'string' || typeof current === 'number'
}

function translationValue(tree: TranslationTree, key: string) {
  let current: unknown = tree
  for (const segment of key.split('.')) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) {
      return undefined
    }
    current = (current as TranslationTree)[segment]
  }
  return current
}

function assertBilingualString(key: string) {
  assert.equal(typeof translationValue(zhCN, key), 'string', `zh-CN: ${key}`)
  assert.equal(typeof translationValue(enUS, key), 'string', `en-US: ${key}`)
}
