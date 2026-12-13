import { ConfigProvider } from 'antd'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MountDirectoryPicker } from './MountDirectoryPicker'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

class Channel {
  static OPEN = 1
  readyState = 1
  send = vi.fn()
  close = vi.fn()
  onopen?: () => void
  onclose?: () => void
  onmessage?: (event: { data: string }) => void
  reply(data: unknown) { act(() => this.onmessage?.({ data: JSON.stringify(data) })) }
}

afterEach(() => vi.unstubAllGlobals())

function setup(initialPath = '/') {
  const channel = new Channel()
  class Socket extends Channel { constructor() { super(); return channel } }
  vi.stubGlobal('WebSocket', Socket)
  const onSelect = vi.fn()
  const view = render(<ConfigProvider theme={{ token: { motion: false } }}>
    <MountDirectoryPicker profileId="profile" initialPath={initialPath} browseUrl={() => 'ws://test'} onClose={vi.fn()} onSelect={onSelect} />
  </ConfigProvider>)
  return { view, channel, onSelect }
}

it('选择器仅接受最新响应，选择后关闭临时连接', async () => {
  const { view, channel, onSelect } = setup()
  await waitFor(() => expect(channel.send).toHaveBeenCalledTimes(1))
  const id = JSON.parse(channel.send.mock.calls[0][0]).id as number
  channel.reply({ id, path: '/', directories: [{ name: '数据', path: '/数据' }] })
  fireEvent.click(screen.getByText('数据'))
  const ok = screen.getByRole('button', { name: 'mounts.chooseCurrent' })
  channel.reply({ id, path: '/' })
  expect(ok).toBeDisabled()
  channel.reply({ id: id + 1, path: '/数据' })
  fireEvent.click(ok)
  expect(onSelect).toHaveBeenCalledWith('/数据')
  view.unmount()
  expect(channel.close).toHaveBeenCalledTimes(1)
})

it('同目录刷新时保留列表、面包屑和滚动位置，切换目录才回到顶部', async () => {
  const { channel } = setup()
  const root = { path: '/', directories: [{ name: '数据', path: '/数据' }] }
  channel.reply({ id: 1, ...root })
  const nav = screen.getByRole('navigation')
  const folder = screen.getByRole('button', { name: '数据' })
  const list = folder.parentElement!
  list.scrollTop = 180
  fireEvent.click(screen.getByRole('button', { name: 'mounts.refreshDirectory' }))
  expect(list).toHaveAttribute('aria-busy', 'true')
  expect(list.firstElementChild).toBe(folder)
  expect(folder).toBeDisabled()
  expect(list).not.toContainElement(screen.getByRole('status'))
  channel.reply({ id: 2, ...root })
  expect(list.scrollTop).toBe(180)
  fireEvent.click(folder)
  channel.reply({ id: 3, path: '/数据' })
  expect(screen.getByRole('navigation')).toBe(nav)
  expect(list.scrollTop).toBe(0)
  await waitFor(() => expect(screen.getByText('mounts.noDirectories')).toBeVisible())
})

it('初始路径无效时允许直接改正，手动输入的目录需加载成功后才能选择', () => {
  const { channel, onSelect } = setup('../invalid')
  expect(channel.send).not.toHaveBeenCalled()
  const address = screen.getByRole('textbox', { name: 'mounts.sourceDirectory' })
  expect(address).not.toHaveAttribute('readonly')
  const choose = screen.getByRole('button', { name: 'mounts.chooseCurrent' })
  fireEvent.change(address, { target: { value: '/data' } })
  fireEvent.click(screen.getByRole('button', { name: 'mounts.loadDirectory' }))
  expect(choose).toBeDisabled()
  channel.reply({ id: 1, error: 'source_denied' })
  act(() => channel.onclose?.())
  expect(screen.getByRole('alert')).toHaveTextContent('mounts.states.source_denied')
  expect(choose).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'app.retry' }))
  channel.reply({ id: 2, path: '/data' })
  fireEvent.click(choose)
  expect(onSelect).toHaveBeenCalledWith('/data')
})

it('空闲关闭不覆盖已加载的目录，翻页重连会重建目录快照', () => {
  const { channel, onSelect } = setup()
  channel.reply({ id: 1, path: '/', next_offset: 100 })
  channel.readyState = 3
  act(() => channel.onclose?.())
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'mounts.chooseCurrent' }))
  expect(onSelect).toHaveBeenCalledWith('/')
  channel.readyState = 0
  fireEvent.click(screen.getByRole('button', { name: 'mounts.moreFolders' }))
  channel.readyState = 1
  act(() => channel.onopen?.())
  expect(JSON.parse(channel.send.mock.lastCall![0])).toMatchObject({ offset: 100, refresh: true })
  act(() => channel.onclose?.())
  expect(screen.getByRole('alert')).toHaveTextContent('mounts.states.source_unavailable')
})

it('翻页复用快照，刷新保留当前页并接受目录缩减后的实际位置', () => {
  const { channel } = setup()
  channel.reply({ id: 1, path: '/', next_offset: 100 })
  fireEvent.click(screen.getByRole('button', { name: 'mounts.moreFolders' }))
  expect(JSON.parse(channel.send.mock.lastCall![0])).toMatchObject({ offset: 100, refresh: false })
  channel.reply({ id: 2, path: '/', offset: 100 })
  fireEvent.click(screen.getByRole('button', { name: 'mounts.refreshDirectory' }))
  expect(JSON.parse(channel.send.mock.lastCall![0])).toMatchObject({ offset: 100, refresh: true })
  channel.reply({ id: 3, path: '/', offset: 0 })
  expect(screen.queryByRole('button', { name: 'mounts.previousFolders' })).toBeNull()
})
