import { useState } from 'react'
import { App, ConfigProvider } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentAction, CodingAgentCommand, CodingAgentQueuePage } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { TermousApiError } from '#shared/api'
import { CodingAgentDraftStore } from '../../../model/draftStore'
import { CodingAgentHost, type CodingAgentHostControls } from '../../hostControls'
import { CodingAgentComposer } from '../CodingAgentComposer'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }) }))

const scope = { source_id: 'source', generation: 'one' }
const entry = (id: string, text: string, editable = true) => ({ id, text, status: 'queued', editable })
const first = entry('first', 'First queued input')
const second = entry('second', 'Second queued input')
const region = () => screen.getByRole('region', { name: 'codingAgent.queueTitle' })

function fixture(read = vi.fn().mockResolvedValue({ items: [first, second] }), send = vi.fn().mockResolvedValue(undefined), running = true, host?: CodingAgentHostControls) {
  const queueImage = vi.fn().mockResolvedValue({ mime: 'image/png', data: 'aW1hZ2U=' })
  const api = { queue: read, queueImage, catalog: vi.fn().mockResolvedValue([]) } as unknown as CodingAgentGateway
  const drafts = new CodingAgentDraftStore()
  drafts.update('session', draft => ({ ...draft, text: 'Unsent draft' }))
  const onError = vi.fn()
  function View({ version }: { version: number }) {
    const [mutations, setMutations] = useState(0)
    async function command(action: CodingAgentAction, body: Partial<CodingAgentCommand>) {
      await send(action, body)
      setMutations(value => value + 1)
    }
    return <ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentHost.Provider value={host}>
      <CodingAgentComposer api={api} scope={scope} sessionId="session" directory="/fixture" models={[]} running={running} loaded busy={false}
        turnId={running ? 'turn' : undefined} drafts={drafts} draftKey="session" send={command} upload={vi.fn()} onError={onError}
        planAvailable={true} openMcpDetails={vi.fn()} queueVersion={version + mutations} queuePending={false} />
    </CodingAgentHost.Provider></App></ConfigProvider>
  }
  const { rerender } = render(<View version={0} />)
  return { send, queueImage, refresh: (version = 1) => rerender(<View version={version} />) }
}

test('待恢复队列在列表上方显示入口，确认后调用原生队列启动', async () => {
  const user = userEvent.setup()
  const { send } = fixture(undefined, undefined, false)
  const resume = await screen.findByRole('button', { name: 'codingAgent.queueContinue' })
  const list = within(region()).getByRole('list')
  expect(resume.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(within(region()).getByText('codingAgent.queueWaiting')).toBeVisible()
  await user.click(resume)
  const dialog = await screen.findByRole('dialog')
  expect(send).not.toHaveBeenCalled()
  await user.click(within(dialog).getByRole('button', { name: 'codingAgent.queueContinue' }))
  expect(send).toHaveBeenCalledExactlyOnceWith('queue-start', { confirmed: true })
})

test('队列条目只展示首张缩略图，并按条目身份打开共享图片预览', async () => {
  const user = userEvent.setup()
  const { queueImage } = fixture(vi.fn().mockResolvedValue({ items: [{ ...first, image_count: 2, image_cursor: '0', editable: false }] }))
  const thumbnail = await screen.findByRole('button', { name: 'codingAgent.viewImage' })
  expect(within(region()).getAllByRole('button', { name: 'codingAgent.viewImage' })).toHaveLength(1)
  await user.click(thumbnail)
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'codingAgent.viewImage' })).toBeVisible())
  expect(queueImage).toHaveBeenCalledWith(scope, 'session', first.id, '0', expect.any(AbortSignal))
})

test('空闲会话首次读取队列失败时可在右上角重试并恢复队列', async () => {
  const user = userEvent.setup()
  const read = vi.fn().mockRejectedValueOnce(new Error('queue temporarily unavailable'))
    .mockResolvedValue({ items: [first] })
  fixture(read, undefined, false)
  const notice = await screen.findByRole('alert')
  expect(notice).toHaveTextContent('queue temporarily unavailable')
  expect(notice.closest('.ant-notification-topRight')).toBeInTheDocument()
  await user.click(within(notice).getByRole('button', { name: 'codingAgent.diagnostic.retryRead' }))
  expect(await within(region()).findByText(first.text)).toBeVisible()
  expect(within(region()).getByRole('button', { name: 'codingAgent.queueContinue' })).toBeEnabled()
  expect(read).toHaveBeenCalledTimes(2)
})

test('原生版本不支持队列时保留普通输入区', async () => {
  const read = vi.fn().mockRejectedValue(new TermousApiError('queue unsupported', 'CODING_AGENT_QUEUE_UNSUPPORTED', 400))
  const { send } = fixture(read)
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('region', { name: 'codingAgent.queueTitle' })).not.toBeInTheDocument()
  const input = screen.getByPlaceholderText('codingAgent.placeholder')
  expect(input).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'codingAgent.queue' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'codingAgent.send' })).toBeEnabled()
  fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true })
  expect(send).not.toHaveBeenCalled()
  expect(input).toHaveValue('Unsent draft')
})

test('新会话只提供发送，Ctrl+Enter 不误入队也不发送首条消息', async () => {
  const read = vi.fn().mockResolvedValue({ items: [] })
  const { send } = fixture(read, undefined, false)
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
  const input = screen.getByPlaceholderText('codingAgent.placeholder')
  expect(screen.queryByRole('button', { name: 'codingAgent.queue' })).not.toBeInTheDocument()
  fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true })
  expect(send).not.toHaveBeenCalled()
  expect(input).toHaveValue('Unsent draft')
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(input).toHaveValue(''))
  expect(send).toHaveBeenCalledExactlyOnceWith('send', expect.objectContaining({ input: expect.objectContaining({ text: 'Unsent draft' }) }))
})

test('空闲时已有待恢复的队列也不能继续入队，仍可直接发送', async () => {
  const { send } = fixture(undefined, undefined, false)
  expect(await screen.findByRole('button', { name: 'codingAgent.queueContinue' })).toBeEnabled()
  const input = screen.getByPlaceholderText('codingAgent.placeholder')
  expect(screen.queryByRole('button', { name: 'codingAgent.queue' })).not.toBeInTheDocument()
  fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true })
  expect(send).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(input).toHaveValue(''))
  expect(send).toHaveBeenCalledExactlyOnceWith('send', expect.objectContaining({ input: expect.objectContaining({ text: 'Unsent draft' }) }))
})

test('执行中支持快捷键和左侧图标直接入队，右侧发送至当前任务', async () => {
  const user = userEvent.setup(), { send } = fixture()
  const input = screen.getByPlaceholderText('codingAgent.placeholder')
  const queueButton = await screen.findByRole('button', { name: 'codingAgent.queue' })
  const primary = screen.getByRole('button', { name: 'codingAgent.send' })
  expect(queueButton).toHaveAttribute('aria-keyshortcuts', 'Control+Enter')
  expect(queueButton.compareDocumentPosition(primary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true, isComposing: true })
  expect(send).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true })
  await waitFor(() => expect(input).toHaveValue(''))
  expect(send).toHaveBeenCalledExactlyOnceWith('queue-add', expect.objectContaining({ input: expect.objectContaining({ text: 'Unsent draft' }) }))
  expect(screen.queryByRole('button', { name: 'codingAgent.queue' })).not.toBeInTheDocument()
  expect(primary).toHaveAccessibleName('codingAgent.stop')
  fireEvent.change(input, { target: { value: 'second draft' } })
  await user.click(screen.getByRole('button', { name: 'codingAgent.queue' }))
  await waitFor(() => expect(input).toHaveValue(''))
  expect(input).toHaveFocus()
  expect(send).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenLastCalledWith('queue-add', expect.objectContaining({ input: expect.objectContaining({ text: 'second draft' }) }))
  fireEvent.change(input, { target: { value: 'send now' } })
  expect(screen.getByRole('button', { name: 'codingAgent.send' })).toBe(primary)
  await user.click(primary)
  await waitFor(() => expect(input).toHaveValue(''))
  expect(send).toHaveBeenLastCalledWith('steer', expect.objectContaining({
    input: expect.objectContaining({ text: 'send now' }), turn_id: 'turn',
  }))
  fireEvent.click(primary, { detail: 2 })
  expect(send).toHaveBeenCalledTimes(3)
})

test('协作者只能停止或入队时，填写草稿不隐藏停止入口，回车不代替入队', async () => {
  const { send } = fixture(undefined, undefined, true, {
    full: false, create: true, manageProject: () => false, createInProject: () => true, attachments: false, storageKey: 'limited',
    permits: (_id, action) => ['send', 'interrupt', 'queue-add'].includes(action),
    pick: vi.fn(), select: vi.fn(),
  })
  const input = screen.getByPlaceholderText('codingAgent.placeholder')
  expect(await screen.findByRole('button', { name: 'codingAgent.queue' })).toBeEnabled()
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(send).not.toHaveBeenCalled()
  await userEvent.setup().click(screen.getByRole('button', { name: 'codingAgent.stop' }))
  expect(send).toHaveBeenCalledExactlyOnceWith('interrupt', { turn_id: 'turn' })
  expect(input).toHaveValue('Unsent draft')
})

test('补充或入队期间保留按钮占位，失败后可用原草稿重试', async () => {
  const user = userEvent.setup()
  let reject!: (error: Error) => void
  const pending = () => new Promise<void>((_, fail) => { reject = fail })
  const { send } = fixture(vi.fn().mockResolvedValue({ items: [] }), vi.fn().mockImplementationOnce(pending).mockImplementationOnce(pending))
  const input = screen.getByPlaceholderText('codingAgent.placeholder')
  const primary = screen.getByRole('button', { name: 'codingAgent.send' })
  const queue = await screen.findByRole('button', { name: 'codingAgent.queue' })
  await user.click(primary)
  expect(send).toHaveBeenCalledExactlyOnceWith('steer', expect.objectContaining({ turn_id: 'turn' }))
  expect(queue).toBeDisabled()
  await act(async () => reject(new Error('steer failed')))
  expect(input).toHaveValue('Unsent draft')
  expect(primary).toHaveAccessibleName('codingAgent.send')
  expect(screen.getByRole('button', { name: 'codingAgent.queue' })).toBe(queue)
  await user.click(queue)
  expect(queue).toBeDisabled()
  await act(async () => reject(new Error('queue failed')))
  expect(screen.getByRole('button', { name: 'codingAgent.queue' })).toBe(queue)
  expect(input).toHaveValue('Unsent draft')
  await user.click(queue)
  expect(send).toHaveBeenCalledTimes(3)
  expect(send).toHaveBeenLastCalledWith('queue-add', expect.objectContaining({ input: expect.objectContaining({ text: 'Unsent draft' }) }))
  expect(primary).toHaveAccessibleName('codingAgent.stop')
  expect(input).toHaveValue('')
})

test('原生变动取消旧队列翻页，重复点击仅发出一次分页请求', async () => {
  let finish!: (page: CodingAgentQueuePage) => void
  const read = vi.fn().mockResolvedValueOnce({ items: [first], next_cursor: 'old-cursor' })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue({ items: [second] })
  const f = fixture(read)
  const more = await screen.findByRole('button', { name: 'codingAgent.more' })
  fireEvent.click(more)
  fireEvent.click(more)
  expect(read).toHaveBeenCalledTimes(2)
  f.refresh()
  expect(await within(region()).findByText(second.text)).toBeVisible()
  await act(async () => finish({ items: [entry('old', 'Stale queued input')] }))
  expect(screen.queryByText('Stale queued input')).not.toBeInTheDocument()
})

test('更多只提供编辑，发送原位更新后续页的同一条消息并恢复主草稿', async () => {
  const user = userEvent.setup()
  let savedText = second.text
  const send = vi.fn().mockRejectedValueOnce(new Error('update failed'))
    .mockImplementationOnce(async (_action, body: Partial<CodingAgentCommand>) => { savedText = body.input?.text ?? '' })
  fixture(vi.fn(async (_scope, _session, cursor) => cursor
    ? { items: [{ ...second, text: savedText }] }
    : { items: [first], next_cursor: 'second-page' }), send)
  const composer = screen.getByPlaceholderText('codingAgent.placeholder')
  await user.click(await screen.findByRole('button', { name: 'codingAgent.more' }))
  await within(region()).findByText(second.text)
  const editable = within(region()).getAllByRole('button', { name: 'codingAgent.queueActions' })[1]
  await user.click(editable)
  const menu = await screen.findByRole('menu')
  const editAction = within(menu).getByRole('menuitem', { name: 'codingAgent.queueEdit' })
  expect(within(menu).getAllByRole('menuitem')).toEqual([editAction])
  await user.click(editAction)
  const editor = screen.getByRole('textbox', { name: 'codingAgent.queueEdit' })
  expect(editor).toBe(composer)
  expect(editor).toHaveFocus()
  expect(editor).toHaveValue(second.text)
  fireEvent.change(editor, { target: { value: '/plan keep this queued' } })
  await user.keyboard('{Shift>}{Enter}{/Shift}second line')
  expect(send).not.toHaveBeenCalled()
  const text = '/plan keep this queued\nsecond line'
  expect(editor).toHaveValue(text)
  expect(screen.getByRole('button', { name: 'codingAgent.stop' })).toBeEnabled()
  fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true })
  expect(send).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('update failed')
  expect(editor).toHaveValue(text)
  fireEvent.keyDown(editor, { key: 'Enter' })
  await within(region()).findByText(/keep this queued/)
  expect(composer).toHaveValue('Unsent draft')
  expect(send).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenLastCalledWith('queue-update', { queue_id: second.id, input: { text } })
  expect(within(region()).getAllByRole('listitem').map(row => row.textContent)).toEqual([first.text, text])
})

test('编辑期间撤销队列写权限时保留文字并阻止保存', async () => {
  const user = userEvent.setup()
  let canEdit = true
  const { send, refresh } = fixture(vi.fn().mockResolvedValue({ items: [first] }), undefined, true, {
    full: true, create: true, manageProject: () => true, createInProject: () => true, attachments: true, storageKey: 'host',
    permits: (_id, action) => action !== 'queue-update' || canEdit,
    pick: vi.fn(), select: vi.fn(),
  })
  await user.click(await screen.findByRole('button', { name: 'codingAgent.queueActions' }))
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.queueEdit' }))
  const editor = screen.getByRole('textbox', { name: 'codingAgent.queueEdit' })
  fireEvent.change(editor, { target: { value: 'Unsaved queue edit' } })
  expect(screen.getByRole('button', { name: 'codingAgent.save' })).toBeEnabled()

  canEdit = false
  fireEvent.keyDown(editor, { key: 'Enter' })
  expect(send).not.toHaveBeenCalled()
  refresh(0)
  expect(await screen.findByText('codingAgent.queueEditReadOnly')).toBeVisible()
  expect(screen.getByRole('button', { name: 'codingAgent.save' })).toBeDisabled()
  fireEvent.keyDown(editor, { key: 'Enter' })
  expect(send).not.toHaveBeenCalled()
  expect(editor).toHaveValue('Unsaved queue edit')
  await user.click(screen.getByRole('button', { name: 'codingAgent.cancel' }))
  expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('Unsent draft')
})

test('拖拽提交完整原生顺序，分页未完整时禁止排序', async () => {
  const user = userEvent.setup()
  const read = vi.fn().mockResolvedValueOnce({ items: [first], next_cursor: 'more' })
    .mockResolvedValueOnce({ items: [second] })
  const { send } = fixture(read)
  await screen.findByText(first.text)
  expect(region().querySelector('[draggable="true"]')).toBeNull()
  await user.click(within(region()).getByRole('button', { name: 'codingAgent.more' }))
  await waitFor(() => expect(within(region()).getAllByRole('listitem')).toHaveLength(2))
  const [source, target] = within(region()).getAllByRole('listitem')
  const handle = source.querySelector('[draggable="true"]')!
  const data = new Map<string, string>()
  const dataTransfer = { get types() { return [...data.keys()] }, setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type), effectAllowed: 'none', dropEffect: 'none' }
  fireEvent.dragStart(handle, { dataTransfer })
  fireEvent.dragOver(target, { dataTransfer })
  expect(dataTransfer.dropEffect).toBe('move')
  fireEvent.drop(target, { dataTransfer })
  await waitFor(() => expect(send).toHaveBeenCalledExactlyOnceWith('queue-reorder', { queue_ids: [second.id, first.id] }))
})

test('取消编辑恢复草稿，带附件的消息仍保护原生输入', async () => {
  const user = userEvent.setup()
  const { send } = fixture(vi.fn().mockResolvedValue({ items: [first, entry('attachment', 'With attachment', false)] }))
  const [editable, attachment] = await screen.findAllByRole('button', { name: 'codingAgent.queueActions' })
  await user.click(attachment)
  expect(await screen.findByRole('menuitem', { name: 'codingAgent.queueEdit' })).toHaveAttribute('aria-disabled', 'true')
  await user.keyboard('{Escape}')
  await user.click(editable)
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.queueEdit' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'codingAgent.queueEdit' }), { target: { value: 'Canceled edit' } })
  await user.keyboard('{Escape}')
  expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('Unsent draft')
  expect(within(region()).getByText(first.text)).toBeVisible()
  expect(send).not.toHaveBeenCalled()
})

test('删除遇到原生队列已取走消息时只刷新队列', async () => {
  const user = userEvent.setup()
  const read = vi.fn().mockResolvedValueOnce({ items: [first, second] }).mockResolvedValue({ items: [second] })
  const send = vi.fn().mockRejectedValue(new TermousApiError('会话状态已变化', 'CODING_AGENT_CONFLICT', 409))
  fixture(read, send)
  const firstRow = (await screen.findByText(first.text)).closest('li')!
  await user.click(within(firstRow).getByRole('button', { name: 'codingAgent.remove' }))
  await waitFor(() => expect(firstRow).not.toBeInTheDocument())
  expect(within(region()).getByText(second.text)).toBeVisible()
  expect(send).toHaveBeenCalledExactlyOnceWith('queue-delete', { queue_id: first.id })
  expect(read).toHaveBeenCalledTimes(2)
})
