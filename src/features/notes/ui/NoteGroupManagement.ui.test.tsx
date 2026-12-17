import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import type { PropsWithChildren } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { NoteGateway, NoteGroup } from '#entities/note'
import { TermousApiError } from '#shared/api'
import { ShortcutTestApp } from '../../../test/ShortcutTestApp'
import { NotesLibrary } from './NotesLibrary'

vi.mock('react-i18next', () => ({useTranslation: () => ({
  t: (key: string, values?: {name?: string}) => values?.name ? `${key} ${values.name}` : key,
})}))

const orderKey = 'termous.notes.group-order.v1'
const groups = [
  {id: 'a', name: 'Backups', revision: 1},
  {id: 'b', name: 'Monitoring', revision: 1},
  {id: 'c', name: 'Runbooks', revision: 1},
]

afterEach(() => localStorage.removeItem(orderKey))

function App({children}: PropsWithChildren) {
  return <ConfigProvider theme={{token: {motion: false}}}>
    <ShortcutTestApp>{children}</ShortcutTestApp>
  </ConfigProvider>
}

function gateway(catalog: () => NoteGroup[]) {
  return {
    list: vi.fn(async () => ({items: []})), groups: vi.fn<NoteGateway['groups']>(async () => catalog()),
    get: vi.fn(), save: vi.fn(), place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn(),
  } satisfies NoteGateway
}

function groupOrder(container: HTMLElement) {
  return within(container).getAllByRole('listitem').map(row => row.textContent)
}

async function findGroupRemovalDialog(name: string) {
  // Ant Design 在测试环境为叠层弹窗复用标题 ID，通过可见标题定位所属弹窗。
  const title = await screen.findByRole('heading', {name: `notes.removeGroup ${name}`})
  return title.closest<HTMLElement>('[role="dialog"]')!
}

function dataTransfer() {
  const payload = new Map<string, string>()
  return {
    dropEffect: 'none',
    setDragImage: vi.fn(),
    setData: (type: string, value: string) => payload.set(type, value),
    getData: (type: string) => payload.get(type) ?? '',
    get types() { return [...payload.keys()] },
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return {promise, resolve}
}

it('仅从把手拖动分组，侧栏、弹窗和重新打开后的顺序一致', async () => {
  const incoming = {id: 'd', name: 'Alerts', revision: 1}
  let catalog = groups
  const api = gateway(() => catalog)
  const library = (syncEpoch = 0) => <App><NotesLibrary api={api} resources={[]} syncEpoch={syncEpoch} /></App>
  const view = render(library())
  const nav = screen.getByRole('navigation', {name: 'notes.collections'})
  const runbooks = await within(nav).findByRole('button', {name: 'Runbooks'})
  const grip = within(nav).getByRole('button', {name: 'notes.reorderGroup Runbooks'})
  const sourceRow = grip.closest('li')!
  const backupRow = within(nav).getByRole('button', {name: 'Backups'}).closest('li')!
  vi.spyOn(backupRow, 'getBoundingClientRect').mockReturnValue(new DOMRect(12, 40, 210, 32))
  const transfer = dataTransfer()

  expect(runbooks).not.toHaveAttribute('draggable')
  fireEvent.dragStart(runbooks, {dataTransfer: transfer})
  expect(transfer.types).toEqual([])

  fireEvent.dragStart(grip, {dataTransfer: transfer})
  expect(transfer.setDragImage).toHaveBeenCalledWith(sourceRow, expect.any(Number), expect.any(Number))
  await waitFor(() => expect(sourceRow).toHaveAttribute('data-group-dragging', 'true'))
  const ungrouped = within(nav).getByRole('button', {name: 'notes.ungrouped'})
  fireEvent.dragOver(ungrouped, {dataTransfer: transfer})
  expect(ungrouped).toHaveAttribute('data-target', 'false')
  const over = createEvent.dragOver(backupRow, {dataTransfer: transfer})
  const drop = createEvent.drop(backupRow, {dataTransfer: transfer})
  // jsdom 没有原生 DragEvent 和布局，模拟指针落在目标行的上半区。
  for (const event of [over, drop]) Object.defineProperty(event, 'clientY', {value: 44})
  fireEvent(backupRow, over)
  await waitFor(() => expect(backupRow).toHaveAttribute('data-group-drop', 'before'))
  fireEvent(backupRow, drop)
  await waitFor(() => expect(groupOrder(nav)).toEqual(['Runbooks', 'Backups', 'Monitoring']))
  expect(api.place).not.toHaveBeenCalled()
  expect(api.saveGroup).not.toHaveBeenCalled()

  fireEvent.click(within(nav).getByRole('button', {name: 'notes.manage'}))
  const dialog = await screen.findByRole('dialog')
  expect(groupOrder(dialog)).toEqual(['Runbooks', 'Backups', 'Monitoring'])
  const dialogGrip = within(dialog).getByRole('button', {name: 'notes.reorderGroup Monitoring'})
  dialogGrip.focus()
  fireEvent.keyDown(dialogGrip, {key: 'ArrowUp'})
  expect(dialogGrip).toHaveFocus()
  expect(groupOrder(dialog)).toEqual(['Runbooks', 'Monitoring', 'Backups'])
  expect(groupOrder(nav)).toEqual(['Runbooks', 'Monitoring', 'Backups'])

  catalog = [incoming, ...groups]
  view.rerender(library(1))
  await within(dialog).findByText(incoming.name)
  expect(groupOrder(dialog)).toEqual(['Runbooks', 'Monitoring', 'Backups', incoming.name])

  view.unmount()
  render(library())
  const reopened = screen.getByRole('navigation', {name: 'notes.collections'})
  await within(reopened).findByRole('button', {name: incoming.name})
  expect(groupOrder(reopened)).toEqual(['Runbooks', 'Monitoring', 'Backups', incoming.name])
})

it('拖回原位不显示插入线，取消后同一拖放仍不能调整顺序', async () => {
  const api = gateway(() => groups)
  render(<App><NotesLibrary api={api} resources={[]} syncEpoch={0} /></App>)
  const nav = screen.getByRole('navigation', {name: 'notes.collections'})
  const grip = await within(nav).findByRole('button', {name: 'notes.reorderGroup Backups'})
  const rows = within(nav).getAllByRole('listitem')
  const transfer = dataTransfer()
  fireEvent.dragStart(grip, {dataTransfer: transfer})

  const originalSpot = createEvent.dragOver(rows[1], {dataTransfer: transfer})
  Object.defineProperty(originalSpot, 'clientY', {value: -1})
  fireEvent(rows[1], originalSpot)
  expect(rows[1]).not.toHaveAttribute('data-group-drop')
  expect(transfer.dropEffect).toBe('move')

  fireEvent.dragOver(rows[2], {dataTransfer: transfer})
  expect(rows[2]).toHaveAttribute('data-group-drop')
  fireEvent.keyDown(window, {key: 'Escape'})
  expect(rows[0]).not.toHaveAttribute('data-group-dragging')
  expect(rows[2]).not.toHaveAttribute('data-group-drop')
  fireEvent.drop(rows[2], {dataTransfer: transfer})
  expect(groupOrder(nav)).toEqual(groups.map(group => group.name))
})

it('新建分组使用独立输入，删除按打开确认时的版本提交', async () => {
  let catalog = groups.slice(0, 1)
  const api = gateway(() => catalog)
  const addition = {id: 'new', name: 'Research', revision: 1}
  api.saveGroup.mockImplementation(async () => {
    catalog = [...catalog, addition]
    return addition
  })
  api.removeGroup.mockRejectedValueOnce(new TermousApiError('分组版本已更新', 'revision_conflict', 409))
  const library = (syncEpoch = 0) => <App><NotesLibrary api={api} resources={[]} syncEpoch={syncEpoch} /></App>
  const view = render(library())
  fireEvent.click(screen.getByRole('button', {name: 'notes.manage'}))
  const dialog = await screen.findByRole('dialog')
  const field = within(dialog).getByRole('textbox', {name: 'notes.groupName'})
  fireEvent.change(field, {target: {value: ' Research '}})
  fireEvent.click(within(dialog).getByRole('button', {name: 'notes.addGroup'}))
  await within(dialog).findByText('Research')
  expect(api.saveGroup).toHaveBeenCalledExactlyOnceWith('Research')
  expect(field).toHaveValue('')

  const removeButton = within(dialog).getByRole('button', {name: 'notes.removeGroup Backups'})
  fireEvent.click(removeButton)
  const cancelPopup = await findGroupRemovalDialog('Backups')
  fireEvent.click(within(cancelPopup).getByRole('button', {name: 'notes.cancel'}))
  await waitFor(() => expect(removeButton).toHaveFocus())

  fireEvent.click(removeButton)
  const confirmation = await findGroupRemovalDialog('Backups')
  expect(within(confirmation).getByText('notes.deleteGroupDescription')).toBeInTheDocument()
  catalog = [{...groups[0], name: 'Archives', revision: 2}, addition]
  view.rerender(library(1))
  await within(dialog).findByText('Archives')
  fireEvent.click(within(confirmation).getByRole('button', {name: 'notes.remove'}))
  await waitFor(() => expect(api.removeGroup).toHaveBeenCalledExactlyOnceWith(groups[0]))
  expect(await within(dialog).findByText(/分组版本已更新/)).toBeInTheDocument()
})

it('重命名的服务端确认即时可见，晚到的旧列表不能覆盖名称和版本', async () => {
  const oldList = deferred<NoteGroup[]>()
  const latestList = deferred<NoteGroup[]>()
  const saved = {...groups[0], name: 'Archives', revision: 2}
  const api = gateway(() => groups)
  api.groups.mockImplementationOnce(async () => groups)
    .mockReturnValueOnce(oldList.promise).mockReturnValue(latestList.promise)
  api.saveGroup.mockResolvedValue(saved)
  const library = (syncEpoch: number) => <App><NotesLibrary api={api} resources={[]} syncEpoch={syncEpoch} /></App>
  const view = render(library(0))
  await screen.findByRole('button', {name: groups[0].name})
  fireEvent.click(screen.getByRole('button', {name: 'notes.manage'}))
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', {name: 'notes.renameGroup Backups'}))
  fireEvent.change(within(dialog).getByRole('textbox', {name: 'notes.newGroupName'}), {target: {value: saved.name}})

  view.rerender(library(1))
  await waitFor(() => expect(api.groups).toHaveBeenCalledTimes(2))
  const signal = api.groups.mock.calls[1][0]
  fireEvent.click(within(dialog).getByRole('button', {name: 'notes.save'}))
  const action = await within(dialog).findByRole('button', {name: 'notes.renameGroup Archives'})
  expect(action).toHaveFocus()
  expect(signal?.aborted).toBe(true)
  await act(async () => oldList.resolve(groups))
  expect(screen.getByRole('button', {name: saved.name})).toBeVisible()
  expect(screen.queryByRole('button', {name: groups[0].name})).toBeNull()

  fireEvent.click(action)
  fireEvent.change(within(dialog).getByRole('textbox', {name: 'notes.newGroupName'}), {target: {value: 'Operations'}})
  api.saveGroup.mockResolvedValue({...saved, revision: 3, name: 'Operations'})
  fireEvent.click(within(dialog).getByRole('button', {name: 'notes.save'}))
  await waitFor(() => expect(api.saveGroup).toHaveBeenNthCalledWith(2, 'Operations', saved))
})

it('删除确认后立即移除分组，新建笔记保留内容并保存为未分组', async () => {
  const pending = deferred<NoteGroup[]>()
  const api = gateway(() => groups)
  api.groups.mockImplementationOnce(async () => [groups[0]]).mockReturnValue(pending.promise)
  api.removeGroup.mockResolvedValue(undefined)
  api.save.mockImplementation(async draft => ({...draft, id: 'new-note', revision: 1, updated_at: '2026-11-24T00:00:00Z'}))
  render(<App><NotesLibrary api={api} resources={[]} syncEpoch={0} /></App>)
  const nav = screen.getByRole('navigation', {name: 'notes.collections'})
  const item = await within(nav).findByRole('button', {name: groups[0].name})
  fireEvent.click(item.querySelector('svg')!)
  expect(item).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByRole('button', {name: 'notes.new'}))
  const title = screen.getByRole('textbox', {name: 'notes.name'})
  fireEvent.change(title, {target: {value: 'Unsaved runbook'}})

  fireEvent.click(within(nav).getByRole('button', {name: 'notes.manage'}))
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', {name: 'notes.removeGroup Backups'}))
  const confirmation = await findGroupRemovalDialog('Backups')
  fireEvent.click(within(confirmation).getByRole('button', {name: 'notes.remove'}))
  await within(dialog).findByText('notes.noGroups')
  expect(within(nav).queryByRole('button', {name: groups[0].name})).toBeNull()
  expect(within(nav).getByRole('button', {name: 'notes.all'})).toHaveAttribute('aria-pressed', 'true')
  await waitFor(() => expect(within(dialog).getByRole('textbox', {name: 'notes.groupName'})).toHaveFocus())
  fireEvent.click(within(dialog).getByRole('button', {name: 'Close'}))
  expect(title).toHaveValue('Unsaved runbook')
  fireEvent.click(screen.getByRole('button', {name: 'notes.save'}))
  await waitFor(() => expect(api.save).toHaveBeenCalledWith(
    expect.objectContaining({title: 'Unsaved runbook', group_id: ''}), undefined,
  ))
})
