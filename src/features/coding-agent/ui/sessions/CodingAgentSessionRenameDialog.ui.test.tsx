import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import { CodingAgentPendingOperation } from '../../model/operation'
import { CodingAgentSessionRenameDialog } from './CodingAgentSessionRenameDialog'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

test('重命名校验原生字节边界，失败保留编辑，成功只提交一次且去掉首尾空白', async () => {
  const user = userEvent.setup(), close = vi.fn()
  let finish!: () => void
  const save = vi.fn().mockRejectedValueOnce(new Error('rename rejected')).mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSessionRenameDialog title="Original" busy={false} close={close} save={save} /></ConfigProvider>)
  const dialog = screen.getByRole('dialog', { name: 'codingAgent.rename' })
  const input = within(dialog).getByRole('textbox', { name: 'codingAgent.sessionName' })
  const button = within(dialog).getByRole('button', { name: 'codingAgent.save' })
  expect(button).toBeDisabled()
  fireEvent.change(input, { target: { value: '   ' } })
  expect(button).toBeDisabled()
  fireEvent.change(input, { target: { value: '中'.repeat(171) } })
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(button).toBeDisabled()
  fireEvent.change(input, { target: { value: '  Renamed  ' } })
  await user.click(button)
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('rename rejected')
  expect(input).toHaveValue('  Renamed  ')
  expect(close).not.toHaveBeenCalled()
  await user.click(button)
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 })
  expect(save).toHaveBeenCalledTimes(2)
  expect(save).toHaveBeenLastCalledWith('Renamed')
  expect(within(dialog).getByRole('button', { name: 'codingAgent.cancel' })).toBeDisabled()
  await act(async () => finish())
  expect(close).toHaveBeenCalledOnce()
})

test('中文输入法确认不提交，结果待确认时禁止重复变更但可关闭', async () => {
  const close = vi.fn(), save = vi.fn().mockRejectedValue(new CodingAgentPendingOperation({ id: 'pending', action: 'rename', source_id: 'source', generation: 'one', state: 'uncertain', created_at: '' }))
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSessionRenameDialog title="Original" busy={false} close={close} save={save} /></ConfigProvider>)
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: 'Changed' } })
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229, isComposing: true })
  expect(save).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 })
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('codingAgent.operationuncertain'))
  expect(screen.getByRole('button', { name: 'codingAgent.save' })).toBeDisabled()
  expect(input).toHaveValue('Changed')
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.cancel' }))
  expect(close).toHaveBeenCalledOnce()
})
