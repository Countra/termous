import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import type { CodingAgentSettings, CodingAgentSettingsContext, CodingAgentSettingsPatch } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { SettingsEditorContext, type SettingsEditor } from '#entities/settings'
import { SettingsSaveBar } from '#shared/ui'
import { useCodingAgentInstallations } from '../../model/useCodingAgentInstallations'
import { CodexSettingsForm } from './CodexSettingsForm'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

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
    return <ConfigProvider theme={{ token: { motion: false } }}><SettingsEditorContext.Provider value={register}>
      <CodexSettingsForm api={api} saved={saved} detection={detection} connection={{ source_id: '', generation: '', state: 'disconnected', capabilities: {} }} context={context} loading={false} retry={vi.fn()} save={save} />
      {editor && <SettingsSaveBar {...editor} onSave={editor.save} onReset={editor.reset} />}
    </SettingsEditorContext.Provider></ConfigProvider>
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

test('可以从已保存的指定程序切回自动选择，清除路径和旧来源', async () => {
  const user = userEvent.setup()
  const path = '/chosen/codex'
  const discover = vi.fn().mockResolvedValue([{ id: 'legacy', kind: 'selected', path, available: true }])
  const f = await fixture(undefined, undefined, discover)
  act(() => f.refresh({ executable: path, installation_id: 'legacy', recent_directories: [] }))
  fireEvent.click(installationTab())
  expect(executableField()).toHaveValue(path)
  await user.click(screen.getByRole('combobox', { name: 'codingAgent.installationSource' }))
  await user.click(await screen.findByText('codingAgent.automaticInstallation'))
  expect(executableField()).toHaveValue('')
  expect(f.persist).not.toHaveBeenCalled()
  fireEvent.click(f.save)
  await waitFor(() => expect(f.save).toBeDisabled())
  expect(f.persist).toHaveBeenCalledExactlyOnceWith({ executable: '', installation_id: '' })
})
