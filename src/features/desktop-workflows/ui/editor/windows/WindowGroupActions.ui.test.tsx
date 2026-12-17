import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { expect, it, vi } from 'vitest'
import type { HostDesktopTarget, WindowResolution, WindowRule } from '#common/contracts'
import type { WorkflowElementGateway } from '#entities/desktop-workflow'
import { WindowGroupActions } from './WindowGroupActions'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const windowTarget = (id: string, title = '同名窗口'): HostDesktopTarget => ({
  kind: 'host_desktop', instance_id: 'local', host: { id, kind: 'window', generation: 1, title },
})

const originalRule: WindowRule = { application_id: 'previous-app', title_match: 'regex', title: '^工作单' }
const verifiedRule: WindowRule = { application_id: 'current-app', title_match: 'exact', title: '核验后的窗口标题' }

function elementGateway(targets: HostDesktopTarget[], resolveWindows: NonNullable<WorkflowElementGateway['resolveWindows']>): WorkflowElementGateway {
  return {
    sources: async () => targets.map(target => ({ target, name: target.host.title, read_only: true })),
    resolveWindows, open: vi.fn(), close: vi.fn(), capture: vi.fn(), inspect: vi.fn(),
    resolve: vi.fn(), read: vi.fn(), write: vi.fn(), receipt: vi.fn(),
  }
}

it('同名窗口保留各自的身份，取消正在核验的选择后忽略返回结果', async () => {
  const first = windowTarget('first')
  const second = windowTarget('second')
  let finish!: (value: WindowResolution[]) => void
  const resolveWindows = vi.fn<NonNullable<WorkflowElementGateway['resolveWindows']>>(
    () => new Promise(resolve => { finish = resolve }),
  )
  const gateway = elementGateway([first, second], resolveWindows)
  const onTarget = vi.fn()
  const onRule = vi.fn()
  render(<ConfigProvider theme={{ token: { motion: false } }}>
    <WindowGroupActions gateway={gateway} scopeID="group" onTarget={onTarget} onRule={onRule} />
  </ConfigProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.elements.selectWindow' }))
  const dialog = await screen.findByRole('dialog')
  const rows = await within(dialog).findAllByRole('radio')
  fireEvent.click(rows[1])
  fireEvent.click(within(dialog).getByRole('button', { name: 'desktopWorkflow.windows.useWindow' }))
  const [query, signal] = resolveWindows.mock.calls[0]
  expect(query).toEqual([{ scope_id: 'group', target: second }])
  expect(signal?.aborted).toBe(false)
  fireEvent.click(within(dialog).getByRole('button', { name: 'desktopWorkflow.cancel' }))
  expect(signal?.aborted).toBe(true)
  await act(async () => finish([{ scope_id: 'group', state: 'selected', selected: { target: second } }]))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(onTarget).not.toHaveBeenCalled()
  expect(onRule).not.toHaveBeenCalled()
})

it.each([verifiedRule, undefined])('换窗确认后以核验结果替换原匹配规则（%j）', async rule => {
  const before = windowTarget('previous')
  const next = windowTarget('next')
  const verified = { ...next, host: { ...next.host, title: '核验后的窗口标题' } }
  const gateway = elementGateway([next], async () => [{ scope_id: 'group', state: 'selected', selected: { target: verified }, rule }])
  const onTarget = vi.fn()
  const onRule = vi.fn()
  render(<ConfigProvider theme={{ token: { motion: false } }}>
    <WindowGroupActions gateway={gateway} scopeID="group" target={before} rule={originalRule} onTarget={onTarget} onRule={onRule} />
  </ConfigProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.windows.changeWindow' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(await within(dialog).findByRole('radio'))
  await waitFor(() => expect(within(dialog).getByText('desktopWorkflow.windows.replaceCustomRule')).toBeVisible())
  fireEvent.click(within(dialog).getByRole('button', { name: 'desktopWorkflow.windows.useWindow' }))
  await waitFor(() => expect(onTarget).toHaveBeenCalledExactlyOnceWith(verified, rule ?? null))
  expect(onRule).not.toHaveBeenCalled()
})

it('搜索保留待确认窗口，回车选中唯一结果并聚焦原生单选项', async () => {
  const target = windowTarget('current')
  const next = windowTarget('next', '操作记录')
  const resolveWindows = vi.fn<NonNullable<WorkflowElementGateway['resolveWindows']>>().mockResolvedValue([])
  const gateway = elementGateway([target, next], resolveWindows)
  render(<ConfigProvider theme={{ token: { motion: false } }}>
    <WindowGroupActions gateway={gateway} scopeID="group" target={target} onTarget={vi.fn()} onRule={vi.fn()} />
  </ConfigProvider>)
  const trigger = screen.getByRole('button', { name: 'desktopWorkflow.windows.changeWindow' })
  expect(trigger).toHaveAttribute('aria-haspopup', 'dialog')
  fireEvent.click(trigger)
  const dialog = await screen.findByRole('dialog')
  const search = within(dialog).getByRole('textbox', { name: 'desktopWorkflow.windows.searchWindow' })
  await waitFor(() => expect(search).toHaveFocus())
  await within(dialog).findByRole('radio', { name: /同名窗口/ })
  fireEvent.change(search, { target: { value: '操作' } })
  expect(within(dialog).getByText('desktopWorkflow.windows.selectionOutsideSearch')).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'desktopWorkflow.windows.useWindow' })).toBeEnabled()
  fireEvent.keyDown(search, { key: 'Enter', code: 'Enter', keyCode: 13 })
  const candidate = within(dialog).getByRole('radio', { name: '操作记录' })
  expect(candidate).toBeChecked()
  expect(candidate).toHaveFocus()
  expect(within(dialog).getByText('desktopWorkflow.windows.selectedWindow')).toBeInTheDocument()
  expect(resolveWindows).not.toHaveBeenCalled()
})
