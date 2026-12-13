import { useContext } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { App, ConfigProvider } from 'antd'
import { expect, it, vi } from 'vitest'
import { DirectoryMountContext } from '#entities/mount'
import type { MountInstance } from '#entities/mount'
import type { FileSession } from '#entities/file'
import type { FileAccessProfile } from '#entities/file-access-profile'
import { DirectoryMountProvider } from './DirectoryMountProvider'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const profile: FileAccessProfile = {
  id: 'source', name: 'Project', engine: 'sftp', engine_config_version: 1, config: { ssh_profile_id: 'ssh' },
  is_default: false, sort_order: 0, created_at: '', updated_at: 'v1',
}
const session: FileSession = {
  id: 'session', origin: 'app', host_id: 'host', file_access_profile_id: 'source', connection_generation: 2,
  status: 'connected', current_path: '/home', started_at: '',
}
function Entry() {
  const open = useContext(DirectoryMountContext)
  return <button onClick={() => open?.({ profileId: 'source', sessionId: 'session', generation: 2, path: '/home/data' })}>open</button>
}

function setup() {
  const onView = vi.fn()
  const save = vi.fn().mockResolvedValue({ id: 'profile', updated_at: 'v2' })
  const start = vi.fn().mockResolvedValue({ id: 'instance', name: 'running' })
  const view = (current: FileSession, instances: MountInstance[] = []) =>
    <ConfigProvider theme={{ token: { motion: false } }}><App>
      <DirectoryMountProvider environment={{ platform: 'linux', available: true, source_path_supported: true,
        build_supported: true, dependency: '', architecture: 'amd64', message: '', free_drives: [] }}
        sessions={[current]} closing={[]} onView={onView} connected instances={instances} fileProfiles={[profile]}
        hosts={[]} save={save} start={start}><Entry /></DirectoryMountProvider>
    </App></ConfigProvider>
  const result = render(view(session))
  fireEvent.click(screen.getByText('open'))
  return { save, start, onView, rerender: (current: FileSession, instances?: MountInstance[]) => result.rerender(view(current, instances)) }
}

it.each([false, true])('快捷挂载固定来源和目录，保存配置为 %s', async persist => {
  const { save, start, onView, rerender } = setup()
  expect(screen.getByRole('textbox', { name: 'mounts.sourceDirectory' })).toHaveValue('/home/data')
  const saveBox = screen.getByRole('checkbox', { name: 'mounts.alsoSave' })
  expect(saveBox).not.toBeChecked()
  if (persist) fireEvent.click(saveBox)
  fireEvent.change(screen.getByRole('textbox', { name: 'mounts.directory' }), { target: { value: '/mnt/data' } })
  fireEvent.click(screen.getByRole('button', { name: 'mounts.start' }))
  await waitFor(() => expect(start).toHaveBeenCalledTimes(1))
  const input = expect.objectContaining({ file_profile_id: 'source', source_path: '/home/data', mount_point: '/mnt/data' })
  if (persist) {
    expect(save).toHaveBeenCalledWith(undefined, input)
    expect(start).toHaveBeenCalledWith({ profile_id: 'profile', expected_updated_at: 'v2' })
  } else {
    expect(save).not.toHaveBeenCalled()
    expect(start).toHaveBeenCalledWith({ temporary: input })
  }
  expect(screen.queryByText('mounts.directoryReady')).not.toBeInTheDocument()
  rerender(session, [{ id: 'instance', ready: true, name: 'running', source_path: '/home/data', mount_point: '/mnt/data' } as MountInstance])
  await screen.findByText('mounts.directoryReady')
  expect(screen.getByText('/home/data')).toBeVisible()
  expect(screen.getByText('/mnt/data')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'mounts.viewMounts' }))
  expect(onView).toHaveBeenCalledOnce()
  await waitFor(() => expect(screen.queryByText('mounts.directoryReady')).not.toBeInTheDocument())
})

it('断线重连后不能继续使用原会话的预填目录', async () => {
  const { start, rerender } = setup()
  rerender({ ...session, connection_generation: 3 })
  await screen.findByText('mounts.sessionChanged')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(start).not.toHaveBeenCalled()
})

it('快捷挂载失败时优先展示目录错误，保留原始错误供详情排查', async () => {
  const { start, rerender } = setup()
  fireEvent.change(screen.getByRole('textbox', { name: 'mounts.directory' }), { target: { value: '/mnt/data' } })
  fireEvent.click(screen.getByRole('button', { name: 'mounts.start' }))
  await waitFor(() => expect(start).toHaveBeenCalledOnce())
  rerender(session, [{ id: 'instance', state: 'failed', failure: {
    code: 'source_missing', operation: 'start', message: 'stat failed', at: '',
  } } as MountInstance])
  await screen.findByText('mounts.states.source_missing')
  expect(screen.queryByText('stat failed')).not.toBeInTheDocument()
  expect(screen.queryByText('mounts.directoryReady')).not.toBeInTheDocument()
})
