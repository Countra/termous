import { render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { ForwardProfile } from '#entities/forward'
import { ForwardManagementWorkspace } from './ForwardManagementWorkspace'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))

it('从笔记定位稳定配置 ID，即使两个转发同名也只聚焦目标', async () => {
  const profile: ForwardProfile = {id: 'first', name: 'Console', mode: 'local', host_id: 'h', bind_host: '127.0.0.1', bind_port: 9000,
    target_host: 'localhost', target_port: 80, created_at: '2026-11-20T00:00:00Z', updated_at: '2026-11-20T00:00:00Z'}
  const start = vi.fn()
  render(<ForwardManagementWorkspace initialProfileId="second" data={{hosts: [], sshAccessProfiles: [], forwards: [], forwardProfiles: [profile, {...profile, id: 'second'}]}}
    actionBusy={false} onTemporaryIntentHandled={vi.fn()} onCreateProfile={vi.fn()} onUpdateProfile={vi.fn()} onDeleteProfile={vi.fn()}
    onStartForward={start} onRestartForward={vi.fn()} onStopForward={vi.fn()} />)
  const rows = screen.getAllByText('Console').map(label => label.closest('article'))
  await waitFor(() => expect(rows[1]).toHaveFocus())
  expect(start).not.toHaveBeenCalled()
})
