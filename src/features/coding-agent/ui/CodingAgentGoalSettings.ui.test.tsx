import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import type { CodingAgentSettings, CodingAgentSettingsPatch } from '#common/coding-agent'
import { CodingAgentSettingsDialog } from './settings/CodingAgentSettingsDialog'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

async function fixture(budget?: number) {
  const save = vi.fn<(patch: CodingAgentSettingsPatch) => Promise<void>>().mockResolvedValue(undefined), apply = vi.fn(), close = vi.fn()
  function Settings() {
    const [saved, setSaved] = useState<CodingAgentSettings>({ installation_id: 'source', executable: '', recent_directories: [], codex: { context: { window: 258000 }, defaults: {}, goal: { token_budget: budget } } })
    return <ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog saved={saved} connection={{ source_id: '', generation: '', state: 'disconnected', capabilities: {} }} loading={false} retry={vi.fn()} busy={false} apply={apply} close={close} save={async patch => {
      await save(patch)
      setSaved(current => ({ ...current, codex: { ...current.codex!, ...patch.codex } }))
    }} /></ConfigProvider>
  }
  render(<Settings />)
  await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'codingAgent.goalBudget' })).toBeVisible())
  return { save, apply, close }
}

test('预算和 Enter 只编辑草稿，切页保留，最后统一保存', async () => {
  const f = await fixture(40000)
  let input = screen.getByRole('spinbutton', { name: 'codingAgent.goalBudget' })
  fireEvent.change(input, { target: { value: '60000' } })
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
  expect(f.save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.contextSettings' }))
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.generalSettings' }))
  input = screen.getByRole('spinbutton', { name: 'codingAgent.goalBudget' })
  expect(input).toHaveValue('60000')
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(f.close).toHaveBeenCalledOnce())
  expect(f.save).toHaveBeenCalledExactlyOnceWith({ codex: { goal: { token_budget: 60000 } } })
  expect(f.apply).not.toHaveBeenCalled()
})

test('留空只移除预算覆盖，不提交未编辑的上下文和默认权限', async () => {
  const f = await fixture(40000)
  fireEvent.change(screen.getByRole('spinbutton', { name: 'codingAgent.goalBudget' }), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(f.save).toHaveBeenCalledExactlyOnceWith({ codex: { goal: { token_budget: undefined } } }))
  expect(JSON.stringify(f.save.mock.lastCall?.[0])).toBe('{"codex":{"goal":{}}}')
  expect(f.apply).not.toHaveBeenCalled()
})

test('预算保存失败保留输入，等待期间禁止重复确认和取消', async () => {
  const f = await fixture(40000)
  let fail!: (reason: Error) => void
  f.save.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject }))
  const input = screen.getByRole('spinbutton', { name: 'codingAgent.goalBudget' }), button = screen.getByRole('button', { name: 'codingAgent.save' })
  fireEvent.change(input, { target: { value: '60000' } })
  fireEvent.click(button)
  fireEvent.click(button)
  expect(f.save).toHaveBeenCalledTimes(1)
  expect(input).toBeDisabled()
  expect(screen.getByRole('button', { name: 'codingAgent.cancel' })).toBeDisabled()
  await act(async () => fail(new Error('settings conflict')))
  expect(screen.getByRole('alert')).toHaveTextContent('settings conflict')
  expect(input).toHaveValue('60000')
  expect(button).toBeEnabled()
  fireEvent.click(button)
  await waitFor(() => expect(f.close).toHaveBeenCalledOnce())
  expect(f.save).toHaveBeenCalledTimes(2)
})

test('无效预算在其他页签也阻止全局保存，不静默舍入或提交', async () => {
  const f = await fixture()
  fireEvent.change(screen.getByRole('spinbutton', { name: 'codingAgent.goalBudget' }), { target: { value: '1.5' } })
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.contextSettings' }))
  expect(screen.getByRole('button', { name: 'codingAgent.save' })).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent('codingAgent.contextInvalid')
  expect(f.save).not.toHaveBeenCalled()
})
