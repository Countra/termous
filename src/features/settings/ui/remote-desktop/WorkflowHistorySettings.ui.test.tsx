import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { expect, it, vi } from 'vitest'
import type { SettingsSnapshot } from '#common/contracts'
import { SettingsGatewayContext, SettingsModuleStore, type SettingsGateway, type SettingsTransport } from '#entities/settings'
import { i18n } from '#shared/i18n'
import { WorkflowHistorySettings } from './WorkflowHistorySettings'

it('历史上限支持保存零，越界的小数与整数保留草稿供修正', async () => {
  const user = userEvent.setup()
  const localized = i18n.cloneInstance({ lng: 'zh-CN' })
  let snapshot: SettingsSnapshot = { id: 'desktop_workflow_history', schema_version: 1, revision: 1,
    value: { max_history_versions: 50 }, state: { status: 'saved' } }
  const update = vi.fn<SettingsTransport['update']>().mockImplementation(async (_id, request) => {
    snapshot = { ...snapshot, revision: snapshot.revision + 1, value: request.patch }
    return snapshot
  })
  const store = new SettingsModuleStore({ read: async () => snapshot, update })
  const gateway: SettingsGateway = { getModule: id => store.snapshot(id), readModule: (id, signal) => store.read(id, signal),
    updateModule: (id, patch, options) => store.update(id, patch, options), subscribeSettings: store.subscribe }
  render(<I18nextProvider i18n={localized}>
    <SettingsGatewayContext value={gateway}><WorkflowHistorySettings disabled={false} /></SettingsGatewayContext>
  </I18nextProvider>)
  const input = await screen.findByRole('spinbutton', { name: '历史版本上限' })
  expect(input).toHaveAccessibleDescription(/0–200 个.*当前版本始终保留/)
  await waitFor(() => expect(input).toHaveValue('50'))
  for (const value of ['201', '1.5']) {
    await user.clear(input)
    await user.type(input, `${value}{Enter}`)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(update).not.toHaveBeenCalled()
  }
  await user.clear(input)
  await user.type(input, '0{Enter}')
  await waitFor(() => expect(update).toHaveBeenCalledExactlyOnceWith('desktop_workflow_history',
    { expected_revision: 1, patch: { max_history_versions: 0 } }, expect.any(AbortSignal)))
  await waitFor(() => expect(store.snapshot('desktop_workflow_history')?.value.max_history_versions).toBe(0))
})
