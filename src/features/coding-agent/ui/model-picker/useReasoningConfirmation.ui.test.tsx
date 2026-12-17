import { ConfigProvider } from 'antd'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { CodingAgentExecutionSettings } from '#common/coding-agent'
import { pickReasoning } from '../../model/reasoning'
import { useReasoningConfirmation } from './useReasoningConfirmation'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const base = { model: 'native', effort: 'high', settings_digest: 'A' }
const mine = { model: 'native', effort: 'persistent' }
const draft = pickReasoning(base, base, mine)
const catalog = [{ id: 'native', name: 'Native', efforts: ['low', 'medium', 'high'], default_effort: 'medium', default: true, supports_persistent: true }]

function fixture(settings: CodingAgentExecutionSettings, models = catalog) {
  const submitted = vi.fn(), read = vi.fn().mockResolvedValue(settings)
  function View({ current, allowed }: { current: CodingAgentExecutionSettings; allowed: boolean }) {
    const check = useReasoningConfirmation(current, models, allowed)
    return <ConfigProvider theme={{ token: { motion: false } }}>
      <button onClick={() => void check.confirm(mine, draft, read).then(submitted)}>send</button>
      {check.dialog}
    </ConfigProvider>
  }
  const view = render(<View current={settings} allowed />)
  fireEvent.click(screen.getByRole('button', { name: 'send' }))
  return { read, submitted, update: (current: CodingAgentExecutionSettings, allowed = true) => view.rerender(<View current={current} allowed={allowed} />) }
}

test('相同模型和档位但摘要不同仍需确认，确认期间跟随最新设置', async () => {
  const f = fixture({ ...base, settings_digest: 'B' })
  await waitFor(() => expect(screen.getByText('Native · high')).toBeVisible())
  const next = { ...base, effort: 'low', settings_digest: 'C' }
  f.update(next)
  expect(screen.getByText('Native · low')).toBeVisible()
  await act(async () => fireEvent.click(screen.getByText('codingAgent.reasoningUseMine')))
  expect(f.submitted).toHaveBeenCalledExactlyOnceWith({ settings: next, options: mine })
  expect(f.read).not.toHaveBeenCalled()
})

test('原选择失效时仅可继承当前会话或取消', async () => {
  const f = fixture(base, [])
  expect(await screen.findByRole('button', { name: 'codingAgent.reasoningUseMine' })).toBeDisabled()
  await act(async () => fireEvent.click(screen.getByText('codingAgent.reasoningUseCurrent')))
  expect(f.submitted).toHaveBeenCalledExactlyOnceWith({ settings: base, options: {} })
})

test('旧主机显式覆盖时补读设置，权限撤销取消确认', async () => {
  const f = fixture({ model: 'native', effort: 'medium' })
  await screen.findByRole('dialog')
  expect(f.read).toHaveBeenCalledTimes(1)
  f.update(base, false)
  await waitFor(() => expect(f.submitted).toHaveBeenCalledExactlyOnceWith(undefined))
})

test('旧主机在确认时再次变化，展示最新值后再次确认才提交', async () => {
  const f = fixture({ model: 'native', effort: 'medium' })
  const mineButton = await screen.findByRole('button', { name: 'codingAgent.reasoningUseMine' })
  const late = { model: 'native', effort: 'low' }
  f.read.mockResolvedValue(late)
  fireEvent.click(mineButton)
  await screen.findByText('Native · low')
  expect(f.submitted).not.toHaveBeenCalled()
  await act(async () => fireEvent.click(mineButton))
  expect(f.read).toHaveBeenCalledTimes(3)
  expect(f.submitted).toHaveBeenCalledExactlyOnceWith({ settings: late, options: mine })
})

test('远端已采用草稿值时不提示，目录不再支持也不重发该档位', async () => {
  const settings = { ...mine, settings_digest: 'D' }
  const f = fixture(settings, [])
  await waitFor(() => expect(f.submitted).toHaveBeenCalledExactlyOnceWith({ settings, options: {} }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
