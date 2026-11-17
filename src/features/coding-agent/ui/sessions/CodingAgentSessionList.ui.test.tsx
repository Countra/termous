import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentSession } from '#common/coding-agent'
import { CodingAgentSessionList } from './CodingAgentSessionList'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }) }))

test('会话切换和归档独立操作，搜索仅在提交后读取并能恢复已提交条件', async () => {
  const user = userEvent.setup(), search = vi.fn(), select = vi.fn(), archive = vi.fn(), more = vi.fn().mockResolvedValue(undefined)
  const session: CodingAgentSession = { id: 'one', title: 'Native session', preview: '', directory: 'D:\\workspace\\project', model: 'native', status: 'idle', loaded: false, created_at: 1, updated_at: 2 }
  const props = { sessions: [session], selected: 'one', archived: false, query: 'saved', next: 'next', select, search, setArchived: archive, more, create: vi.fn() }
  const f = render(<CodingAgentSessionList {...props} />)
  const input = screen.getByRole('searchbox', { name: 'codingAgent.search' })
  expect(input).toHaveValue('saved')
  await user.clear(input)
  await user.type(input, 'task')
  expect(search).not.toHaveBeenCalled()
  await user.keyboard('{Enter}')
  expect(search).toHaveBeenCalledExactlyOnceWith('task', expect.anything(), { source: 'input' })
  await user.click(screen.getByRole('button', { name: /Native session/ }))
  expect(select).toHaveBeenCalledExactlyOnceWith('one')
  await user.click(screen.getByRole('switch', { name: 'codingAgent.archived' }))
  expect(archive).toHaveBeenCalledWith(true, expect.anything())
  await user.click(screen.getByRole('button', { name: 'codingAgent.more' }))
  expect(more).toHaveBeenCalledTimes(1)
  f.rerender(<CodingAgentSessionList {...props} query="refreshed" />)
  await waitFor(() => expect(input).toHaveValue('refreshed'))
})
