import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, test, vi } from 'vitest'
import type { InboxGateway, InboxSnapshot } from '#common/coding-workbench'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { CodingAgentPage } from './CodingAgentPage'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('#features/coding-agent', async importOriginal => ({
  ...await importOriginal<typeof import('#features/coding-agent')>(),
  CodingAgentWorkspace: ({ workbenchAction }: { workbenchAction?: ReactNode }) => <section>
    <input aria-label="本机草稿" />{workbenchAction}
  </section>,
}))

test('通知进入会话后消费一次，返回本机恢复焦点和草稿，账号切换清除跨设备视图', () => {
  const target = { host: 'host', grant: 'grant', session: 'session' }
  const snapshot: InboxSnapshot = {
    projects: [{
      host: target.host, grant_id: target.grant, project_id: 'project', name: 'Project', directory: '/project',
      engine_id: 'codex', source_id: 'source', generation: 'engine', execute: true, approve: true,
      sessions: [{ id: target.session, title: 'Remote session' }],
    }],
    cards: [], operations: [],
  }
  const props = {
    api: {} as CodingAgentGateway, inbox: { inbox: vi.fn(), submit: vi.fn() } satisfies InboxGateway,
    generation: 'account', refresh: vi.fn(), onInboxIntentHandled: vi.fn(),
  }
  const view = render(<CodingAgentPage {...props} />)
  const local = screen.getByRole('textbox', { name: '本机草稿' })
  const entry = screen.getByRole('button', { name: 'codingAgent.workbench.title' })
  fireEvent.change(local, { target: { value: '保留本机草稿' } })

  view.rerender(<CodingAgentPage {...props} inboxIntent={target} />)
  expect(props.onInboxIntentHandled).not.toHaveBeenCalled()
  expect(local.closest('[hidden]')).toHaveAttribute('inert')
  view.rerender(<CodingAgentPage {...props} inboxIntent={target} snapshot={snapshot} />)
  expect(props.onInboxIntentHandled).toHaveBeenCalledExactlyOnceWith(target)
  view.rerender(<CodingAgentPage {...props} snapshot={snapshot} />)
  expect(screen.getByText('Remote session')).toBeVisible()

  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.workbench.back' }))
  expect(local).toHaveValue('保留本机草稿')
  expect(entry).toHaveFocus()
  fireEvent.click(entry)
  expect(screen.getByText('Remote session')).toBeVisible()
  expect(props.onInboxIntentHandled).toHaveBeenCalledTimes(1)

  view.rerender(<CodingAgentPage {...props} generation="next-account" />)
  expect(local).toBeVisible()
  expect(screen.queryByText('Remote session')).not.toBeInTheDocument()
})
