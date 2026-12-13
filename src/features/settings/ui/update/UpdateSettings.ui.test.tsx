import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import { UpdateSettings, type UpdatePreferencesRuntime } from './UpdateSettings'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

function fixture(channel: 'stable' | 'beta', phase: UpdatePreferencesRuntime['phase']) {
  const preferences = {
    release_channel: channel, automatic_check: true, automatic_download: false,
    last_checked_at: null, check_interval: 'daily' as const, revision: 1,
  }
  const save = vi.fn<UpdatePreferencesRuntime['setPreferences']>(async patch => ({ ...preferences, ...patch, revision: 2 }))
  render(<UpdateSettings updateRuntime={{
    generation: 1, loadFailed: false, preferences, phase, setPreferences: save, retry: async () => true,
  }} />, { wrapper: ({ children }) => <ConfigProvider theme={{ token: { motion: false } }}>{children}</ConfigProvider> })
  return { toggle: screen.getByRole('switch', { name: 'settings.update.channel' }), save }
}

test('主动确认后才加入预览体验，设置只提交渠道字段', async () => {
  const { toggle, save } = fixture('stable', 'idle')
  fireEvent.click(toggle)
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(await screen.findByRole('button', { name: 'settings.update.join' }))
  await waitFor(() => expect(toggle).toBeChecked())
  expect(save).toHaveBeenCalledWith({ release_channel: 'beta' })
})

test('有已下载的预览版时退出需要确认清理旧任务', async () => {
  const { toggle, save } = fixture('beta', 'downloaded')
  fireEvent.click(toggle)
  await waitFor(() => expect(screen.getByText('settings.update.discardHint')).toBeVisible())
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'settings.update.leave' }))
  await waitFor(() => expect(toggle).not.toBeChecked())
  expect(save).toHaveBeenCalledWith({ release_channel: 'stable' })
})

test('更新过程中禁止切换渠道', () => {
  const { toggle } = fixture('beta', 'downloading')
  expect(toggle).toBeDisabled()
})
