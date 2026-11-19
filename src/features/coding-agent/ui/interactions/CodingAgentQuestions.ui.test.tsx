import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentInteraction } from '#common/coding-agent'
import { CodingAgentQuestions } from './CodingAgentQuestions'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const request: CodingAgentInteraction = {
  id: 'request', session_id: 'thread', kind: 'questions', title: 'requestUserInput', blocking: false, state: 'pending', supported: true, decisions: ['submit'],
  questions: [
    { id: 'strategy', title: 'Strategy', description: 'Which strategy?', kind: 'string', required: true, is_secret: false, choices: [{ label: 'Keep', value: 'keep', description: 'Keep the current base' }, { label: 'Replace', value: 'replace' }] },
    { id: 'detail', title: 'Optional detail', kind: 'string', required: true, is_secret: false },
  ],
}

test('非阻塞提问支持数字键、返回修改、稍后回答和显式跳过', async () => {
  const user = userEvent.setup(), answer = vi.fn().mockResolvedValue(undefined)
  render(<CodingAgentQuestions value={request} disabled={false} answer={answer} onError={vi.fn()} />)
  expect(screen.getByRole('heading', { name: 'Which strategy?' })).toHaveFocus()
  await user.keyboard('1')
  expect(screen.getByRole('heading', { name: 'Optional detail' })).toHaveFocus()
  expect(answer).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'codingAgent.previousQuestion' }))
  expect(screen.getByRole('button', { name: /Keep/ })).toHaveAttribute('data-selected', 'true')
  await user.keyboard('2')
  await user.click(screen.getByRole('button', { name: 'codingAgent.deferQuestion' }))
  expect(screen.queryByRole('heading', { name: 'Optional detail' })).toBeNull()
  expect(answer).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'codingAgent.reopenQuestion' }))
  await user.click(screen.getByRole('button', { name: 'codingAgent.skipQuestion' }))
  expect(answer).toHaveBeenCalledExactlyOnceWith({ strategy: ['replace'], detail: [] })
  expect(screen.getByRole('status')).toHaveTextContent('codingAgent.submitted')
})

test('自定义回答保留输入法行为，提交失败后保留输入并允许重试', async () => {
  const user = userEvent.setup(), onError = vi.fn()
  const answer = vi.fn().mockRejectedValueOnce(new Error('Request failed')).mockResolvedValueOnce(undefined)
  const value = { ...request, questions: [{ ...request.questions[0], is_secret: true }] }
  render(<CodingAgentQuestions value={value} disabled={false} answer={answer} onError={onError} />)
  const input = screen.getByLabelText('codingAgent.customAnswer')
  expect(input).toHaveAttribute('type', 'password')
  await user.type(input, 'custom input 2')
  expect(fireEvent.keyDown(input, { key: 'Enter', isComposing: true })).toBe(false)
  expect(answer).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'codingAgent.answer' }))
  await waitFor(() => expect(onError).toHaveBeenCalledWith('Request failed'))
  expect(input).toHaveValue('custom input 2')
  await user.click(screen.getByRole('button', { name: 'codingAgent.answer' }))
  expect(answer.mock.calls).toEqual([[{ strategy: ['custom input 2'] }], [{ strategy: ['custom input 2'] }]])
  expect(screen.queryByLabelText('codingAgent.customAnswer')).toBeNull()
})

test('自定义回答支持换行，保留段落并在回车时提交', async () => {
  const user = userEvent.setup(), answer = vi.fn().mockResolvedValue(undefined)
  const value = { ...request, questions: [request.questions[0]] }
  render(<CodingAgentQuestions value={value} disabled={false} answer={answer} onError={vi.fn()} />)
  const input = screen.getByRole('textbox', { name: 'codingAgent.customAnswer' })
  await user.type(input, 'First line{Shift>}{Enter}{/Shift}第二行 2')
  expect(input).toHaveValue('First line\n第二行 2')
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
  expect(answer).not.toHaveBeenCalled()
  await user.keyboard('{Enter}')
  expect(answer).toHaveBeenCalledExactlyOnceWith({ strategy: ['First line\n第二行 2'] })
})

test('顶部翻题保留未提交的草稿，并支持乱序回答或跳过后一次提交', async () => {
  const user = userEvent.setup(), answer = vi.fn().mockResolvedValue(undefined)
  render(<CodingAgentQuestions value={request} disabled={false} answer={answer} onError={vi.fn()} />)
  const previous = screen.getByRole('button', { name: 'codingAgent.previousQuestion' })
  const next = screen.getByRole('button', { name: 'codingAgent.nextQuestion' })
  expect(previous).toBeDisabled()
  await user.type(screen.getByRole('textbox'), 'First question draft')
  await user.click(next)
  expect(screen.getByRole('heading', { name: 'Optional detail' })).toHaveFocus()
  expect(next).toBeDisabled()
  expect(screen.getByText('2 / 2')).toBeVisible()
  expect(screen.getByRole('textbox')).toHaveValue('')
  expect(answer).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'codingAgent.skipQuestion' }))
  expect(screen.getByRole('heading', { name: 'Which strategy?' })).toHaveFocus()
  expect(answer).not.toHaveBeenCalled()
  expect(screen.getByRole('textbox')).toHaveValue('First question draft')
  await user.click(screen.getByRole('button', { name: 'codingAgent.answer' }))
  expect(answer).toHaveBeenCalledExactlyOnceWith({ strategy: ['First question draft'], detail: [] })
})
