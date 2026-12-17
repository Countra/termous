import { useState } from 'react'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentSettings, CodingAgentSettingsContext, CodingAgentSettingsPatch } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { SettingsEditorContext, type SettingsEditor } from '#entities/settings'
import { SettingsSaveBar } from '#shared/ui'
import { renderWithFeedback as render } from '../../../../test/renderWithFeedback'
import { useCodingAgentInstallations } from '../../model/useCodingAgentInstallations'
import { CodexSettingsForm } from './CodexSettingsForm'

vi.mock('react-i18next', () => ({ useTranslation: () => ({
  t: (key: string, options?: { version?: string }) => options?.version ? `${key} ${options.version}` : key,
}) }))

async function fixture(budget?: number, context?: CodingAgentSettingsContext, discover = vi.fn().mockResolvedValue([])) {
  let refresh!: (value: CodingAgentSettings) => void
  const persist = vi.fn<(patch: CodingAgentSettingsPatch) => Promise<void>>().mockResolvedValue(undefined)
  const api = { discover } as unknown as CodingAgentGateway
  function Settings() {
    const [editor, register] = useState<SettingsEditor | null>(null)
    const [saved, setSaved] = useState<CodingAgentSettings>({ installation_id: '', executable: '', recent_directories: [], codex: { context: { window: 258000 }, defaults: {}, goal: { token_budget: budget } } })
    const detection = useCodingAgentInstallations(api, saved.executable, true)
    refresh = setSaved
    async function save(patch: CodingAgentSettingsPatch) {
      await persist(patch)
      const next = { ...saved, ...patch, codex: { context: {}, defaults: {}, ...saved.codex, ...patch.codex } }
      setSaved(next)
      return next
    }
    return <SettingsEditorContext.Provider value={register}>
      <CodexSettingsForm api={api} saved={saved} detection={detection} connection={{ source_id: '', generation: '', state: 'disconnected', capabilities: {} }} context={context} loading={false} retry={vi.fn()} save={save} />
      {editor && <SettingsSaveBar {...editor} onSave={editor.save} onReset={editor.reset} />}
    </SettingsEditorContext.Provider>
  }
  render(<Settings />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'codingAgent.detect' })).not.toHaveClass('ant-btn-loading'))
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.generalSettings' }))
  return { persist, refresh, save: screen.getByRole('button', { name: 'app.save' }), reset: screen.getByRole('button', { name: 'settings.editor.reset' }) }
}

const budgetField = () => screen.getByRole('spinbutton', { name: 'codingAgent.goalBudget' })
const installationTab = () => screen.getByRole('tab', { name: 'codingAgent.installation' })
const generalTab = () => screen.getByRole('tab', { name: 'codingAgent.generalSettings' })
const executableField = () => screen.getByRole('textbox', { name: 'codingAgent.executable' })

test('旧空配置优先代我审批，显式继承和恢复自动策略可分别保存', async () => {
  const auto = { id: 'auto', available: true, options: { permissions: ':workspace', approval: 'on-request', reviewer: 'auto_review' } }
  const ask = { id: 'ask', available: true, options: { ...auto.options, reviewer: 'user' } }
  const f = await fixture(undefined, { context: {}, compact_scope: '', permissions: [], presets: [ask, auto], approval_policies: [], reviewers: [], warnings: [] })
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.newSessionDefaults' }))
  const button = (key: string) => screen.getByRole('button', { name: 'codingAgent.' + key })
  expect(button('preset_auto')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText('codingAgent.preferAutoHint')).toBeVisible()
  fireEvent.click(button('preset_auto'))
  expect(f.save).toBeDisabled()
  fireEvent.click(button('inherit'))
  fireEvent.click(f.save)
  await waitFor(() => expect(f.save).toBeDisabled())
  expect(f.persist).toHaveBeenLastCalledWith({ codex: { defaults: {}, inherit_permissions: true } })
  expect(button('inherit')).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(button('preset_ask'))
  fireEvent.click(f.save)
  await waitFor(() => expect(f.save).toBeDisabled())
  expect(f.persist).toHaveBeenLastCalledWith({ codex: { defaults: ask.options, inherit_permissions: false } })
  expect(button('preset_ask')).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(button('preset_auto'))
  fireEvent.click(f.save)
  await waitFor(() => expect(f.save).toBeDisabled())
  expect(f.persist).toHaveBeenLastCalledWith({ codex: { defaults: {}, inherit_permissions: false } })
  expect(button('preset_auto')).toHaveAttribute('aria-pressed', 'true')
})

test('离线可明确选择继承，收到更新后的权限配置时不混入其他策略', async () => {
  const f = await fixture()
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.newSessionDefaults' }))
  const inherit = screen.getByRole('button', { name: 'codingAgent.inherit' })
  expect(inherit).toHaveAttribute('aria-pressed', 'false')
  fireEvent.click(inherit)
  act(() => f.refresh({ installation_id: '', executable: '', recent_directories: [], codex: {
    context: {}, defaults: { permissions: ':read-only', reviewer: 'user' },
  } }))
  expect(inherit).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(f.save)
  await waitFor(() => expect(f.save).toBeDisabled())
  expect(f.persist).toHaveBeenLastCalledWith({ codex: { defaults: {}, inherit_permissions: true } })
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.restorePermissionPreference' }))
  expect(inherit).toHaveAttribute('aria-pressed', 'false')
  expect(screen.getByText('codingAgent.preferAutoHint')).toBeVisible()
  fireEvent.click(f.save)
  await waitFor(() => expect(f.save).toBeDisabled())
  expect(f.persist).toHaveBeenLastCalledWith({ codex: { defaults: {}, inherit_permissions: false } })
})

test('当前目录禁用代我审批时，仍可恢复新会话偏好，不启用受限预设', async () => {
  const auto = { id: 'auto', available: false, options: { permissions: ':workspace', reviewer: 'auto_review' } }
  const f = await fixture(undefined, { context: {}, compact_scope: '', permissions: [], presets: [auto], approval_policies: [], reviewers: [], warnings: [] })
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.newSessionDefaults' }))
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.inherit' }))
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.restorePermissionPreference' }))
  expect(screen.getByRole('button', { name: 'codingAgent.preset_auto' })).toBeDisabled()
  expect(f.save).toBeDisabled()
})

test('安装路径与预算跨页保留，手动保存时只提交一次', async () => {
  const f = await fixture(40000)
  fireEvent.change(budgetField(), { target: { value: '60000' } })
  fireEvent.keyDown(budgetField(), { key: 'Enter', code: 'Enter' })
  fireEvent.click(installationTab())
  fireEvent.change(executableField(), { target: { value: 'C:\\Program Files\\Codex\\codex.exe' } })
  fireEvent.click(generalTab())
  expect(budgetField()).toHaveValue('60000')
  expect(f.persist).not.toHaveBeenCalled()
  fireEvent.click(f.save)
  await waitFor(() => expect(f.save).toBeDisabled())
  expect(f.persist).toHaveBeenCalledExactlyOnceWith({ executable: 'C:\\Program Files\\Codex\\codex.exe', installation_id: '', codex: { goal: { token_budget: 60000 } } })
})

test('重置会丢弃所有页签的修改，留空只清除预算覆盖', async () => {
  const f = await fixture(40000)
  fireEvent.change(budgetField(), { target: { value: '70000' } })
  fireEvent.click(installationTab())
  fireEvent.change(executableField(), { target: { value: '/chosen/codex' } })
  fireEvent.click(f.reset)
  expect(executableField()).toHaveValue('')
  fireEvent.click(generalTab())
  expect(budgetField()).toHaveValue('40000')
  expect(f.persist).not.toHaveBeenCalled()
  fireEvent.change(budgetField(), { target: { value: '' } })
  fireEvent.click(f.save)
  await waitFor(() => expect(f.reset).toBeDisabled())
  expect(JSON.stringify(f.persist.mock.lastCall?.[0])).toBe('{"codex":{"goal":{}}}')
})

test('设置失败保留草稿，保存期间禁止重复提交和重置', async () => {
  const f = await fixture(40000)
  let reject!: (reason: Error) => void
  f.persist.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail }))
  fireEvent.change(budgetField(), { target: { value: '60000' } })
  fireEvent.click(f.save)
  fireEvent.click(f.save)
  expect(f.persist).toHaveBeenCalledTimes(1)
  expect(f.reset).toBeDisabled()
  await act(async () => reject(new Error('settings conflict')))
  expect(screen.getByRole('alert')).toHaveTextContent('settings conflict')
  expect(budgetField()).toHaveValue('60000')
  expect(f.save).toBeEnabled()
})

test('无效预算跨页阻止全局保存', async () => {
  const f = await fixture()
  fireEvent.change(budgetField(), { target: { value: '1.5' } })
  fireEvent.click(installationTab())
  expect(f.save).toBeDisabled()
  expect(screen.getByText('codingAgent.contextInvalid').closest('[role=alert]')).toBeInTheDocument()
  expect(f.persist).not.toHaveBeenCalled()
})


test('保存冲突后保留编辑，重试时合并其余最新上下文字段', async () => {
  const f = await fixture(40000)
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.contextSettings' }))
  fireEvent.change(screen.getByRole('spinbutton', { name: 'codingAgent.contextWindow' }), { target: { value: '512000' } })
  f.persist.mockImplementationOnce(async () => {
    f.refresh({ installation_id: '', executable: '', recent_directories: [], codex: { context: { window: 258000, compact_limit: 230000 }, defaults: {}, goal: { token_budget: 45000 } } })
    throw new Error('settings conflict')
  })
  fireEvent.click(f.save)
  expect(await screen.findByRole('alert')).toHaveTextContent('settings conflict')
  expect(screen.getByRole('spinbutton', { name: 'codingAgent.contextWindow' })).toHaveValue('512000')
  expect(screen.getByRole('spinbutton', { name: 'codingAgent.compactLimit' })).toHaveValue('230000')
  await waitFor(() => {
    expect(f.save).toBeEnabled()
    expect(f.save).not.toHaveClass('ant-btn-loading')
  })
  await userEvent.setup().click(f.save)
  expect(f.persist).toHaveBeenCalledTimes(2)
  await waitFor(() => expect(f.save).toBeDisabled())
  expect(f.persist).toHaveBeenLastCalledWith({ codex: { context: { window: 512000, compact_limit: 230000 } } })
})

test('关闭完全访问入口后拦截新选中的会话默认权限', async () => {
  const full = { id: 'full', available: true, options: { permissions: ':danger-full-access', approval: 'never', reviewer: 'user' } }
  const f = await fixture(undefined, { context: {}, compact_scope: '', permissions: [], presets: [full], approval_policies: [], reviewers: [], warnings: [] })
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.newSessionDefaults' }))
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.preset_full' }))
  expect(f.save).toBeEnabled()
  fireEvent.click(generalTab())
  const defaultPermissions = screen.getByRole('switch', { name: 'codingAgent.defaultPermissions' })
  expect(defaultPermissions).toBeChecked()
  expect(defaultPermissions).toBeDisabled()
  expect(screen.getByRole('switch', { name: 'codingAgent.fullAccess' })).toBeEnabled()
  fireEvent.click(screen.getByRole('switch', { name: 'codingAgent.fullAccess' }))
  expect(f.save).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent('codingAgent.fullAccessDraftBlocked')
  expect(f.persist).not.toHaveBeenCalled()
})

test('输入未保存的路径保留标准来源选择，保存所选来源时清除路径', async () => {
  const user = userEvent.setup()
  const discover = vi.fn().mockResolvedValue([{ id: 'standard-source', kind: 'path', path: '/standard/codex', available: true }])
  const f = await fixture(undefined, undefined, discover)
  fireEvent.click(installationTab())
  fireEvent.change(executableField(), { target: { value: '/draft/codex' } })
  await user.click(screen.getByRole('combobox', { name: 'codingAgent.installationSource' }))
  await user.click(await screen.findByText('codingAgent.installationKind.path · /standard/codex'))
  expect(executableField()).toHaveValue('')
  expect(discover.mock.calls.every(([path]) => path === '')).toBe(true)
  fireEvent.click(f.save)
  await waitFor(() => expect(f.save).toBeDisabled())
  expect(f.persist).toHaveBeenCalledExactlyOnceWith({ executable: '', installation_id: 'standard-source' })
})

test.each(['选择自动来源', '清空路径'])('%s后切回自动探测并清除旧来源', async (action) => {
  const user = userEvent.setup()
  const path = '/chosen/codex'
  const automatic = { id: 'path', kind: 'path', path: '/standard/codex', version: 'codex-cli 0.171.0', available: true }
  const discover = vi.fn(async (executable: string) => executable
    ? [{ id: 'legacy', kind: 'selected', path, version: 'codex-cli 0.170.0', available: true }, automatic]
    : [automatic])
  const f = await fixture(undefined, undefined, discover)
  act(() => f.refresh({ executable: path, installation_id: 'legacy', recent_directories: [] }))
  fireEvent.click(installationTab())
  expect(executableField()).toHaveValue(path)
  const source = screen.getByRole('combobox', { name: 'codingAgent.installationSource' })
  expect(await screen.findByText('codingAgent.installationVersion 0.170.0')).toBeVisible()
  if (action === '选择自动来源') {
    await user.click(source)
    await user.click(await screen.findByText('codingAgent.automaticInstallation'))
  } else {
    await user.clear(executableField())
  }
  expect(executableField()).toHaveValue('')
  await waitFor(() => expect(source).toHaveAccessibleDescription('codingAgent.installationVersion 0.171.0'))
  expect(f.persist).not.toHaveBeenCalled()
  fireEvent.click(f.save)
  await waitFor(() => expect(f.save).toBeDisabled())
  expect(f.persist).toHaveBeenCalledExactlyOnceWith({ executable: '', installation_id: '' })
})

test('版本号跟随当前探测来源，输入新路径时清除旧版本', async () => {
  const user = userEvent.setup()
  const app = { id: 'app', kind: 'windows-app', path: '/app/codex', version: 'codex-cli 0.170.0', available: true }
  const config = { id: 'configured', kind: 'codex-config', path: '/config/codex', version: 'codex-cli 0.171.0-beta.2', available: true }
  const updated = { ...config, version: 'codex-cli 0.173.0' }
  const discover = vi.fn(async (executable: string) => executable
    ? [{ id: 'custom', kind: 'selected', path: executable, version: 'codex-cli 0.172.0', available: true }, app, updated]
    : [app, config])
  const f = await fixture(undefined, undefined, discover)
  fireEvent.click(installationTab())
  const source = screen.getByRole('combobox', { name: 'codingAgent.installationSource' })
  expect(source).toHaveAccessibleDescription('codingAgent.installationVersion 0.170.0')
  await user.click(source)
  await user.click(await screen.findByText('codingAgent.installationKind.codex-config · /config/codex'))
  expect(source).toHaveAccessibleDescription('codingAgent.installationVersion 0.171.0-beta.2')

  fireEvent.change(executableField(), { target: { value: '/custom/codex' } })
  expect(source).not.toHaveAccessibleDescription()
  expect(discover).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.detect' }))
  await waitFor(() => expect(source).toHaveAccessibleDescription('codingAgent.installationVersion 0.172.0'))

  discover.mockResolvedValueOnce([app, updated])
  await user.click(source)
  await user.click(await screen.findByText('codingAgent.installationKind.codex-config · /config/codex'))
  await waitFor(() => expect(source).toHaveAccessibleDescription('codingAgent.installationVersion 0.173.0'))
  expect(f.persist).not.toHaveBeenCalled()
})

test('Windows App 不可用时可以保存 Codex 配置中探测到的程序', async () => {
  const user = userEvent.setup()
  const discover = vi.fn().mockResolvedValue([
    { id: 'windows-app', kind: 'windows-app', path: 'C:/apps/missing/codex.exe', available: false },
    { id: 'configured', kind: 'codex-config', path: 'C:/apps/current/codex.exe', version: 'codex-cli 1.2.0', available: true },
  ])
  const f = await fixture(undefined, undefined, discover)
  fireEvent.click(installationTab())
  await user.click(screen.getByRole('combobox', { name: 'codingAgent.installationSource' }))
  await user.click(await screen.findByText('codingAgent.installationKind.codex-config · C:/apps/current/codex.exe'))
  expect(executableField()).toHaveValue('')
  fireEvent.click(f.save)
  await waitFor(() => expect(f.save).toBeDisabled())
  expect(f.persist).toHaveBeenCalledExactlyOnceWith({ executable: '', installation_id: 'configured' })
})

test('配置路径与 Windows App 合并后仍可识别已保存的来源', async () => {
  const discover = vi.fn().mockResolvedValue([
    { id: 'windows-app', kind: 'windows-app', path: 'C:/apps/current/codex.exe', alias_ids: ['configured'], available: true },
  ])
  const f = await fixture(undefined, undefined, discover)
  act(() => f.refresh({ executable: '', installation_id: 'configured', recent_directories: [] }))
  fireEvent.click(installationTab())
  expect(await screen.findByText('codingAgent.installationKind.windows-app · C:/apps/current/codex.exe')).toBeInTheDocument()
  expect(screen.queryByText('codingAgent.savedInstallation')).not.toBeInTheDocument()
  expect(f.save).toBeDisabled()
})
