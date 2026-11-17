import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import type { CodingAgentSettings, CodingAgentSettingsPatch } from '#common/coding-agent'
import { CodingAgentSettingsDialog } from './CodingAgentSettingsDialog'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

function fixture(budget?: number) {
  const save = vi.fn<(patch: CodingAgentSettingsPatch) => Promise<void>>().mockResolvedValue(undefined), apply = vi.fn()
  function Settings() {
    const [saved, setSaved] = useState<CodingAgentSettings>({ installation_id: 'source', executable: '', recent_directories: [], codex: { context: { window: 258000 }, defaults: {}, goal: { token_budget: budget } } })
    return <ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog saved={saved} connection={{ source_id: '', generation: '', state: 'disconnected', capabilities: {} }} loading={false} retry={vi.fn()} busy={false} apply={apply} close={vi.fn()} save={async (patch) => {
      await save(patch)
      setSaved((current) => ({ ...current, codex: { ...current.codex!, ...patch.codex } }))
    }} /></ConfigProvider>
  }
  render(<Settings />)
  return { save, apply }
}

test('通用设置保存默认预算，重新进入显示已保存值，留空只清除预算覆盖', async () => {
  const f = fixture()
  let input = screen.getByRole('spinbutton', { name: 'codingAgent.goalBudget' })
  const button = screen.getByRole('button', { name: 'codingAgent.saveGoalBudget' })
  await waitFor(() => expect(input).toBeVisible())
  expect(input).toHaveValue('')
  expect(button).toBeDisabled()
  fireEvent.change(input, { target: { value: '40000' } })
  expect(f.save).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
  await waitFor(() => expect(f.save).toHaveBeenCalledExactlyOnceWith({ codex: { goal: { token_budget: 40000 } } }))
  await waitFor(() => expect(button).toBeDisabled())
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.contextSettings' }))
  expect(screen.getByRole('spinbutton', { name: 'codingAgent.contextWindow' })).toHaveValue('258000')
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.generalSettings' }))
  input = screen.getByRole('spinbutton', { name: 'codingAgent.goalBudget' })
  expect(input).toHaveValue('40000')
  fireEvent.change(input, { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.saveGoalBudget' }))
  await waitFor(() => expect(f.save).toHaveBeenLastCalledWith({ codex: { goal: { token_budget: undefined } } }))
  expect(JSON.stringify(f.save.mock.lastCall?.[0])).toBe('{"codex":{"goal":{}}}')
  expect(f.apply).not.toHaveBeenCalled()
})

test('预算保存失败保留输入，提交期间拒绝重复提交，成功后才清除修改状态', async () => {
  const f = fixture(40000)
  let fail!: (reason: Error) => void
  f.save.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject }))
  const input = screen.getByRole('spinbutton', { name: 'codingAgent.goalBudget' })
  const button = screen.getByRole('button', { name: 'codingAgent.saveGoalBudget' })
  await waitFor(() => expect(input).toBeVisible())
  fireEvent.change(input, { target: { value: '60000' } })
  fireEvent.click(button)
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(f.save).toHaveBeenCalledTimes(1)
  expect(input).toBeDisabled()
  fail(new Error('settings conflict'))
  await waitFor(() => expect(screen.getByText('settings conflict')).toBeVisible())
  expect(input).toHaveValue('60000')
  expect(button).toBeEnabled()
  fireEvent.click(button)
  await waitFor(() => expect(button).toBeDisabled())
  expect(f.save).toHaveBeenCalledTimes(2)
  expect(f.apply).not.toHaveBeenCalled()
})

test('切换设置页签保留未提交的预算，不隐式保存或恢复旧值', async () => {
  const f = fixture(40000)
  const input = screen.getByRole('spinbutton', { name: 'codingAgent.goalBudget' })
  await waitFor(() => expect(input).toBeVisible())
  fireEvent.change(input, { target: { value: '60000' } })
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.contextSettings' }))
  expect(screen.queryByRole('spinbutton', { name: 'codingAgent.goalBudget' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.generalSettings' }))
  expect(screen.getByRole('spinbutton', { name: 'codingAgent.goalBudget' })).toHaveValue('60000')
  expect(f.save).not.toHaveBeenCalled()
  expect(f.apply).not.toHaveBeenCalled()
})
