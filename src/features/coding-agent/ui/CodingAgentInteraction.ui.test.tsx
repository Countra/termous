import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { CodingAgentInteraction } from './CodingAgentInteraction'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

test('必填多选可以显式提交空数组，未填写的可选项保持缺省', async () => {
  const user = userEvent.setup(), answer = vi.fn().mockResolvedValue(undefined)
  render(<CodingAgentInteraction value={{
    id: 'request', session_id: 'thread', kind: 'form', title: 'MCP form', state: 'pending', blocking: true, supported: true, decisions: ['accept'],
    questions: [true, false].map((required) => ({ id: required ? 'required' : 'optional', title: required ? 'Required' : 'Optional', kind: 'array', required, is_secret: false, choices: [{ label: 'Option', value: 'option' }] })),
  }} answer={answer} onError={vi.fn()} />)
  await user.click(screen.getByRole('button', { name: 'codingAgent.accept' }))
  await waitFor(() => expect(answer).toHaveBeenCalledExactlyOnceWith('accept', { required: [] }))
})
