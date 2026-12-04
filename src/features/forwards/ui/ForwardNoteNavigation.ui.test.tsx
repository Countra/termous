import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { ForwardProfile } from '#entities/forward'
import { NoteNavigation } from '#entities/note'
import { ForwardManagementWorkspace } from './ForwardManagementWorkspace'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))

it('从笔记定位稳定配置 ID，即使两个转发同名也只聚焦目标', async () => {
  const profile: ForwardProfile = {id: 'first', name: 'Console', mode: 'local', host_id: 'h', bind_host: '127.0.0.1', bind_port: 9000,
    target_host: 'localhost', target_port: 80, created_at: '2026-11-20T00:00:00Z', updated_at: '2026-11-20T00:00:00Z'}
  const start = vi.fn()
  const openNotes = vi.fn()
  render(<ForwardManagementWorkspace initialProfileId="second" data={{hosts: [], sshAccessProfiles: [], forwards: [], forwardProfiles: [profile, {...profile, id: 'second'}]}}
    actionBusy={false} onTemporaryIntentHandled={vi.fn()} onCreateProfile={vi.fn()} onUpdateProfile={vi.fn()} onDeleteProfile={vi.fn()}
    onStartForward={start} onRestartForward={vi.fn()} onStopForward={vi.fn()} />,
  { wrapper: ({ children }) => <NoteNavigation.Provider value={openNotes}>{children}</NoteNavigation.Provider> })
  const rows = screen.getAllByText('Console').map(label => label.closest('article'))
  const targetRow = rows[1]!
  await waitFor(() => expect(targetRow).toHaveFocus())
  const actions = within(targetRow.querySelector<HTMLElement>('.forwarding-row-actions')!)
  expect(actions.getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual([
    'forwards.start', 'notes.related', 'app.update', 'app.delete',
  ])
  fireEvent.click(actions.getByRole('button', { name: 'notes.related' }))
  expect(openNotes).toHaveBeenCalledExactlyOnceWith({ kind: 'forward_profile', id: 'second' })
  expect(start).not.toHaveBeenCalled()
})
