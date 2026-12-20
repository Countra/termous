import { ConfigProvider } from 'antd'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { hostDesktopTargetKey, type HostDesktopSource } from '#common/contracts'
import { WorkflowSourceSelect } from './WorkflowSourceSelect'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

function source(id: string, name: string, kind: 'screen' | 'window' = 'window'): HostDesktopSource {
  return { name, read_only: false, target: { kind: 'host_desktop', instance_id: 'device', host: { id, kind, title: name, generation: 1 } } }
}

const display = source('display', '主显示器', 'screen')
const first = source('first', 'Terminal')
const second = source('second', 'Terminal')
const session = { id: 's', host_name: 'Berlin', profile_name: '项目', protocol: 'rdp' as const, connection_generation: 4, status: 'ready' as const }

it('过滤和搜索不触发预览，同名窗口按完整目标选择，后台刷新保留当前查询', async () => {
  const onSelect = vi.fn()
  const field = (loading: boolean) => <ConfigProvider theme={{ token: { motion: false } }}>
    <WorkflowSourceSelect target={{ mode: 'session' }} onSelect={onSelect}
      sessions={[session]} hostSources={[display, first, second]} hostSourceStatus={loading ? 'loading' : 'ready'} />
  </ConfigProvider>
  const view = render(field(false))
  const input = screen.getByRole('combobox')
  fireEvent.mouseDown(input)
  const windowFilter = await screen.findByRole('button', { name: /desktopWorkflow.sources.window/ })
  fireEvent.keyDown(input, { key: 'ArrowRight' })
  expect(screen.getByRole('button', { name: /desktopWorkflow.sources.screen/ })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(windowFilter)
  expect(screen.queryByText(display.name)).toBeNull()
  fireEvent.change(input, { target: { value: 'TERMINAL' } })
  fireEvent.keyDown(input, { key: 'ArrowLeft' })
  expect(windowFilter).toHaveAttribute('aria-pressed', 'true')
  view.rerender(field(true))
  expect(input).toHaveValue('TERMINAL')
  await waitFor(() => expect(screen.getByRole('status', { name: 'desktopWorkflow.sources.loading' })).toBeVisible())
  expect(screen.getByText('Terminal · 1')).toBeVisible()
  expect(onSelect).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Terminal · 2'))
  expect(onSelect).toHaveBeenCalledWith({ mode: 'host', host: second.target, id: hostDesktopTargetKey(second.target) })
})

it('来源加载、失败和空列表互相区分，部分失败时仍可搜索并选择有效会话', async () => {
  const onSelect = vi.fn()
  const field = (status: 'ready' | 'loading' | 'failed', connected = false) => <ConfigProvider theme={{ token: { motion: false } }}>
    <WorkflowSourceSelect target={{ mode: 'session' }} hostSourceStatus={status} onSelect={onSelect}
      sessions={connected ? [session, { ...session, id: 'invalid', connection_generation: 0 }] : []} />
  </ConfigProvider>
  const view = render(field('loading'))
  const input = screen.getByRole('combobox')
  fireEvent.mouseDown(input)
  await waitFor(() => expect(screen.getByText('desktopWorkflow.sources.loading')).toBeVisible())
  view.rerender(field('failed'))
  expect(screen.getByText('desktopWorkflow.sources.failed')).toBeVisible()
  view.rerender(field('ready'))
  expect(screen.getByText('desktopWorkflow.sources.empty')).toBeVisible()
  view.rerender(field('failed', true))
  expect(screen.getByText('desktopWorkflow.sources.hostFailed')).toBeVisible()
  fireEvent.change(input, { target: { value: 'no-such-host' } })
  expect(screen.getByText('desktopWorkflow.sources.noMatch')).toBeVisible()
  expect(screen.getByText('desktopWorkflow.sources.hostFailed')).toBeVisible()
  view.rerender(field('failed'))
  expect(screen.getByText('desktopWorkflow.sources.failed')).toBeVisible()
  expect(screen.queryByText('desktopWorkflow.sources.noMatch')).toBeNull()
  view.rerender(field('ready', true))
  fireEvent.change(input, { target: { value: 'berlin' } })
  expect(screen.queryByText('项目 · RDP · invalid')).toBeNull()
  fireEvent.click(screen.getByText('项目 · RDP · s'))
  expect(onSelect).toHaveBeenCalledWith({ mode: 'session', id: 's', connectionGeneration: 4 })
})

it('按当前分类提示获取状态，窗口标题可搜索，来源返回后保留分类和关键词', async () => {
  const onSelect = vi.fn()
  const namedWindow = { ...first, name: '开发工具' }
  const field = (status: 'failed' | 'ready') => <ConfigProvider theme={{ token: { motion: false } }}>
    <WorkflowSourceSelect target={{ mode: 'session' }} onSelect={onSelect} sessions={[session]}
      sessionStatus="loading" hostSources={status === 'failed' ? [] : [namedWindow]} hostSourceStatus={status} />
  </ConfigProvider>
  const view = render(field('ready'))
  const input = screen.getByRole('combobox')
  fireEvent.mouseDown(input)
  fireEvent.click(await screen.findByRole('button', { name: /desktopWorkflow.sources.window/ }))
  fireEvent.change(input, { target: { value: ' terminal ' } })
  await waitFor(() => expect(screen.getByText('开发工具')).toBeVisible())
  expect(screen.queryByRole('status', { name: 'desktopWorkflow.sources.loading' })).toBeNull()
  view.rerender(field('failed'))
  await waitFor(() => expect(screen.getByText('desktopWorkflow.sources.hostFailed')).toBeVisible())
  view.rerender(field('ready'))
  expect(input).toHaveValue(' terminal ')
  expect(screen.getByRole('button', { name: /desktopWorkflow.sources.window/ })).toHaveAttribute('aria-pressed', 'true')
  await waitFor(() => expect(screen.getByText('开发工具')).toBeVisible())
  expect(onSelect).not.toHaveBeenCalled()
})

it('同名新实例不继承原选择，旧标识不回显，用户仍能清空失效来源', async () => {
  const onSelect = vi.fn()
  const original = { mode: 'host' as const, host: first.target, id: hostDesktopTargetKey(first.target) }
  const field = (item: HostDesktopSource) => <ConfigProvider theme={{ token: { motion: false } }}>
    <WorkflowSourceSelect target={original} allowClear onSelect={onSelect} hostSources={[item]} />
  </ConfigProvider>
  const view = render(field(first))
  expect(screen.getByText('Terminal')).toBeVisible()
  view.rerender(field({ ...first, target: { ...first.target, instance_id: 'other' } }))
  expect(screen.getByText('desktopWorkflow.sources.unavailable')).toBeVisible()
  expect(screen.queryByText(original.id)).toBeNull()
  expect(onSelect).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  expect(onSelect).toHaveBeenCalledExactlyOnceWith({ mode: 'session' })
})
