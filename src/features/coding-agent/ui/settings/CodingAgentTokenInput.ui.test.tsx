import { useState } from 'react'
import { ConfigProvider } from 'antd'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { CodingAgentTokenInput } from './CodingAgentTokenInput'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

function fixture(kind: 'window' | 'compact' | 'goal', initial: number | null = null) {
  const change = vi.fn()
  function Field({ disabled }: { disabled: boolean }) {
    const [value, setValue] = useState(initial)
    return <ConfigProvider theme={{ token: { motion: false } }}><CodingAgentTokenInput id="tokens" kind={kind} value={value} disabled={disabled} aria-label="Token value" onChange={next => { change(next); setValue(next) }} /></ConfigProvider>
  }
  const view = render(<Field disabled={false} />)
  return { change, disable: () => view.rerender(<Field disabled />), input: screen.getByRole('spinbutton', { name: 'Token value' }), trigger: screen.getByRole('button', { name: 'Token value — codingAgent.tokenPresets' }) }
}

test('快捷容量按十进制更新精确数值，仍允许自定义整数和恢复继承', async () => {
  const user = userEvent.setup(), f = fixture('window')
  for (const [label, value] of [['258K', 258000], ['512K', 512000], ['1M', 1000000]] as const) {
    await user.click(f.trigger)
    await user.click(await screen.findByRole('menuitem', { name: label }))
    expect(f.change).toHaveBeenLastCalledWith(value)
    expect(f.input).toHaveValue(String(value))
    await waitFor(() => expect(f.trigger).toHaveAttribute('aria-expanded', 'false'))
  }
  fireEvent.change(f.input, { target: { value: '258123' } })
  expect(f.change).toHaveBeenLastCalledWith(258123)
  expect(f.input).toHaveValue('258123')
  await user.click(f.trigger)
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.inherit' }))
  expect(f.change).toHaveBeenLastCalledWith(null)
  expect(f.input).toHaveValue('')
})

test.each([['compact', '240K', 240000], ['goal', '64K', 64000]] as const)('%s 提供对应快捷值，保存期间禁用输入和菜单', async (kind, label, value) => {
  const user = userEvent.setup(), f = fixture(kind)
  f.trigger.focus()
  await user.keyboard('{Enter}')
  await user.click(await screen.findByRole('menuitem', { name: label }))
  expect(f.change).toHaveBeenCalledExactlyOnceWith(value)
  f.disable()
  expect(f.input).toBeDisabled()
  expect(f.trigger).toBeDisabled()
  fireEvent.click(f.trigger)
  expect(f.trigger).toHaveAttribute('aria-expanded', 'false')
  expect(f.change).toHaveBeenCalledTimes(1)
})
