import { App } from 'antd'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TermousApiError } from '#shared/api'
import type { Note, NoteGateway } from '#entities/note'
import { NotesLibrary } from './NotesLibrary'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))

const collapsedKey = 'termous.notes.sidebar-collapsed.v1'
const widthKey = 'termous.notes.sidebar-width.v1'

afterEach(() => {
  localStorage.removeItem(collapsedKey)
  localStorage.removeItem(widthKey)
})

it('编辑草稿在云刷新后仍使用打开时的修订，冲突时可另存', async () => {
  const note: Note = {id: 'n1', revision: 3, group_id: '', title: 'Service console', body: 'Original', tags: [], references: [], updated_at: '2025-10-01T00:00:00Z'}
  const api: NoteGateway = { list: vi.fn(async () => ({items: [note]})), groups: vi.fn(async () => []), get: vi.fn(async () => ({...note})),
    save: vi.fn().mockRejectedValueOnce(new TermousApiError('conflict', 'conflict', 409)).mockResolvedValueOnce({...note, id: 'copy'}),
    place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn() }
  const props = {api, resources: [], forwards: [], onDirtyChange: vi.fn()}
  const view = render(<App><NotesLibrary {...props} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByText(note.title))
  fireEvent.click(await screen.findByRole('button', {name: 'notes.edit'}))
  fireEvent.change(screen.getByDisplayValue('Original'), {target: {value: 'Draft'}})
  note.revision = 4
  view.rerender(<App><NotesLibrary {...props} syncEpoch={1} /></App>)
  fireEvent.click(screen.getByRole('button', {name: 'notes.save'}))
  expect(await screen.findByText('notes.conflict')).toBeTruthy()
  expect(api.save).toHaveBeenCalledWith(expect.objectContaining({body: 'Draft'}), {id: note.id, revision: 3})
  fireEvent.click(screen.getByRole('button', {name: 'notes.saveCopy'}))
  await waitFor(() => expect(api.save).toHaveBeenLastCalledWith(expect.objectContaining({body: 'Draft'}), undefined))
})

it('当前分组被其他窗口删除后，列表和新笔记切到有效范围', async () => {
  const groups = vi.fn().mockResolvedValueOnce([{id:'g',name:'Runbooks',revision:1}]).mockResolvedValue([])
  const list = vi.fn(async () => ({items:[]}))
  const api: NoteGateway = {list, groups, get:vi.fn(), save:vi.fn(), place:vi.fn(), remove:vi.fn(), saveGroup:vi.fn(), removeGroup:vi.fn()}
  const props = {api, resources:[], forwards:[], onDirtyChange:vi.fn()}
  const view = render(<App><NotesLibrary {...props} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByRole('button',{name:'Runbooks'}))
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({group_id:'g'}), expect.anything()))
  view.rerender(<App><NotesLibrary {...props} syncEpoch={1} /></App>)
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({group_id:''}), expect.anything()))
  expect(screen.getByRole('button',{name:'notes.all'})).toHaveAttribute('aria-pressed','true')
})

it('分组版本变化后保留输入，重新选择分组后使用最新版本保存', async () => {
  const original = {id: 'g', name: 'Runbooks', revision: 1}
  const updated = {...original, name: 'Operations', revision: 2}
  const saveGroup = vi.fn(async (name: string) => ({...updated, name, revision: 3}))
  const api: NoteGateway = {list: vi.fn(async () => ({items: []})),
    groups: vi.fn().mockResolvedValueOnce([original]).mockResolvedValue([updated]), saveGroup,
    get: vi.fn(), save: vi.fn(), place: vi.fn(), remove: vi.fn(), removeGroup: vi.fn()}
  const props = {api, resources: [], forwards: [], onDirtyChange: vi.fn()}
  const view = render(<App><NotesLibrary {...props} syncEpoch={0} /></App>)
  await screen.findByRole('button', {name: original.name})
  fireEvent.click(screen.getByRole('button', {name: 'notes.manage'}))
  fireEvent.click(screen.getByRole('button', {name: 'notes.renameGroup'}))
  const field = screen.getByRole('textbox', {name: 'notes.groupName'})
  fireEvent.change(field, {target: {value: '待保存的分组名'}})

  view.rerender(<App><NotesLibrary {...props} syncEpoch={1} /></App>)
  expect(await screen.findByText('notes.groupChanged')).toBeInTheDocument()
  expect(field).toHaveValue('待保存的分组名')
  const save = screen.getByRole('button', {name: 'notes.save'})
  expect(save).toBeDisabled()
  expect(saveGroup).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', {name: 'notes.renameGroup'}))
  expect(field).toHaveValue(updated.name)
  fireEvent.change(field, {target: {value: 'Production'}})
  fireEvent.click(save)
  await waitFor(() => expect(saveGroup).toHaveBeenCalledExactlyOnceWith('Production', updated))
})

it('折叠分组和筛选时保留筛选条件，清除标签只影响该筛选', async () => {
  const list = vi.fn(async () => ({items: []}))
  const api: NoteGateway = {
    list, groups: vi.fn(async () => [{id:'g', name:'Runbooks', revision: 1}]),
    get: vi.fn(), save: vi.fn(), place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn(),
  }
  const resource = {kind: 'host' as const, id: 'h', label: 'Development host'}
  render(<App><NotesLibrary api={api} resources={[resource]} initialTarget={resource} forwards={[]}
    onDirtyChange={vi.fn()} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByRole('button', {name: 'Runbooks'}))
  fireEvent.click(screen.getByRole('button', {name: 'notes.group'}))
  expect(screen.getByRole('button', {name: 'notes.group'})).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('heading', {name: 'Runbooks'})).toBeInTheDocument()
  const filters = screen.getByRole('button', {name: 'notes.filters'})
  fireEvent.click(filters)
  const tags = await screen.findByRole('textbox', {name: 'notes.tags'})
  fireEvent.change(tags, {target: {value: 'SSH'}})
  fireEvent.keyDown(tags, {key: 'Escape'})
  expect(filters).toHaveAttribute('aria-expanded', 'false')
  expect(filters).toHaveFocus()
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({
    group_id: 'g', tag: 'SSH', resource_id: 'h',
  }), expect.anything()))

  fireEvent.click(screen.getByRole('button', {name: 'notes.clearTag'}))
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({
    group_id: 'g', tag: '', resource_id: 'h',
  }), expect.anything()))
})

it('未选笔记时可在同一入口折叠或展开侧栏，重新进入后恢复偏好', async () => {
  const note: Note = {id: 'n1', revision: 1, group_id: '', title: 'Library note', body: 'Content',
    tags: [], references: [], updated_at: '2025-10-01T00:00:00Z'}
  const api: NoteGateway = {list: vi.fn(async () => ({items: [note]})), groups: vi.fn(async () => []),
    get: vi.fn(), save: vi.fn(), place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn()}
  localStorage.setItem(widthKey, '380')
  const library = <App><NotesLibrary api={api} resources={[]} forwards={[]} onDirtyChange={vi.fn()} syncEpoch={0} /></App>
  const first = render(library)
  await screen.findByRole('button', {name: note.title})
  const toggle = screen.getByRole('button', {name: 'notes.hideSidebar'})
  const sidebar = screen.getByRole('complementary', {name: 'notes.sidebar'})
  expect(toggle).toHaveAttribute('aria-controls', sidebar.id)
  fireEvent.click(toggle)
  expect(screen.getByRole('button', {name: 'notes.showSidebar'})).toBe(toggle)
  expect(screen.queryByRole('complementary', {name: 'notes.sidebar'})).not.toBeInTheDocument()
  expect(localStorage.getItem(collapsedKey)).toBe('true')
  first.unmount()

  render(library)
  const restored = screen.getByRole('button', {name: 'notes.showSidebar'})
  expect(restored).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(restored)
  expect(await screen.findByRole('button', {name: note.title})).toBeInTheDocument()
  expect(restored).toHaveAttribute('aria-expanded', 'true')
  expect(localStorage.getItem(widthKey)).toBe('380')
})

it('收起与展开侧栏时保留正文草稿和保存入口', async () => {
  const note: Note = {
    id: 'n1', revision: 3, group_id: '', title: 'Service runbook', body: 'Original', tags: [],
    references: [], updated_at: '2025-10-01T00:00:00Z',
  }
  const api: NoteGateway = {
    list: vi.fn(async () => ({items: [note]})), groups: vi.fn(async () => []), get: vi.fn(async () => note),
    save: vi.fn(async draft => ({...note, ...draft, revision: 4})), place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn(),
  }
  render(<App><NotesLibrary api={api} resources={[]} forwards={[]} onDirtyChange={vi.fn()} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByText(note.title))
  fireEvent.click(await screen.findByRole('button', {name: 'notes.edit'}))
  fireEvent.change(screen.getByRole('textbox', {name: 'notes.name'}), {target: {value: 'Updated runbook'}})
  fireEvent.change(screen.getByDisplayValue('Original'), {target: {value: 'Draft body'}})
  fireEvent.click(screen.getByRole('button', {name: 'notes.hideSidebar'}))
  expect(screen.getByRole('button', {name: 'notes.showSidebar'})).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('textbox', {name: 'notes.name'})).toHaveValue('Updated runbook')
  fireEvent.click(screen.getByRole('button', {name: 'notes.showSidebar'}))
  fireEvent.click(screen.getByRole('button', {name: 'notes.save'}))
  await waitFor(() => expect(api.save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({title: 'Updated runbook', body: 'Draft body'}), {id: note.id, revision: 3},
  ))
})

it('折叠再展开侧栏会结束上一次笔记拖拽和筛选弹层', async () => {
  const note: Note = {id: 'n1', revision: 1, group_id: '', title: 'Drag source', body: '',
    tags: [], references: [], updated_at: '2025-10-01T00:00:00Z'}
  const api: NoteGateway = {list: vi.fn(async () => ({items: [note]})),
    groups: vi.fn(async () => [{id: 'g', name: 'Runbooks', revision: 1}]),
    get: vi.fn(), save: vi.fn(), place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn()}
  render(<App><NotesLibrary api={api} resources={[]} forwards={[]} onDirtyChange={vi.fn()} syncEpoch={0} /></App>)
  const row = await screen.findByRole('button', {name: note.title})
  const groupToggle = screen.getByRole('button', {name: 'notes.group'})
  fireEvent.click(groupToggle)
  fireEvent.dragStart(row.querySelector('[draggable="true"]')!, {
    dataTransfer: {setData: vi.fn(), setDragImage: vi.fn()},
  })
  expect(groupToggle).toHaveAttribute('aria-expanded', 'true')

  fireEvent.click(screen.getByRole('button', {name: 'notes.hideSidebar'}))
  fireEvent.click(screen.getByRole('button', {name: 'notes.showSidebar'}))
  expect(groupToggle).toHaveAttribute('aria-expanded', 'false')

  const filters = screen.getByRole('button', {name: 'notes.filters'})
  fireEvent.click(filters)
  fireEvent.change(await screen.findByRole('textbox', {name: 'notes.tags'}), {target: {value: 'ssh'}})
  fireEvent.click(screen.getByRole('button', {name: 'notes.hideSidebar'}))
  fireEvent.click(screen.getByRole('button', {name: 'notes.showSidebar'}))
  expect(filters).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('button', {name: 'notes.clearTag'})).toBeInTheDocument()
})

it('拖入折叠的分组后保留当前视图，并以新的分组和版本继续保存原草稿', async () => {
  let note: Note = {
    id: 'n1', revision: 3, group_id: '', title: 'Service runbook', body: 'Original',
    tags: ['ops'], references: [], updated_at: '2026-11-19T12:00:00Z',
  }
  const save: NoteGateway['save'] = vi.fn(async (draft, existing) => {
    note = {...note, ...draft, revision: (existing?.revision ?? 0) + 1}
    return note
  })
  const api: NoteGateway = {
    list: vi.fn(async () => ({items: [note]})), groups: vi.fn(async () => [{id: 'g', name: 'Runbooks', revision: 1}]),
    get: vi.fn(async () => note), save, place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn(),
  }
  render(<App><NotesLibrary api={api} resources={[]} forwards={[]} onDirtyChange={vi.fn()} syncEpoch={0} /></App>)
  const row = await screen.findByRole('button', {name: note.title})
  const handle = row.querySelector('[draggable="true"]')!
  expect(row).not.toHaveAttribute('draggable')
  expect(handle).toHaveAttribute('title', 'notes.dragNote')
  fireEvent.click(row)
  fireEvent.click(await screen.findByRole('button', {name: 'notes.edit'}))
  fireEvent.change(screen.getByDisplayValue('Original'), {target: {value: 'Unsaved body'}})
  const toggle = screen.getByRole('button', {name: 'notes.group'})
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')

  const payload = new Map<string, string>()
  const dataTransfer = {
    dropEffect: 'none',
    setDragImage: vi.fn(),
    setData: (type: string, value: string) => payload.set(type, value),
    getData: (type: string) => payload.get(type) ?? '',
    get types() { return [...payload.keys()] },
  }
  fireEvent.dragStart(screen.getByText('Service runbook', {selector: 'strong'}), {dataTransfer})
  expect(dataTransfer.types).toEqual([])
  expect(toggle).toHaveAttribute('aria-expanded', 'false')

  fireEvent.dragStart(handle, {dataTransfer})
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(dataTransfer.setDragImage.mock.calls[0][0]).toBe(row)
  const group = screen.getByRole('button', {name: 'Runbooks'})
  fireEvent.dragOver(group, {dataTransfer})
  expect(group).toHaveAttribute('data-target', 'true')
  fireEvent.dragOver(row, {dataTransfer})
  expect(dataTransfer.dropEffect).toBe('move')
  expect(group).toHaveAttribute('data-target', 'false')
  fireEvent.drop(row, {dataTransfer})
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(save).not.toHaveBeenCalled()

  fireEvent.dragStart(handle, {dataTransfer})
  fireEvent.dragOver(group, {dataTransfer})
  fireEvent.drop(group, {dataTransfer})
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await waitFor(() => expect(save).toHaveBeenNthCalledWith(1,
    expect.objectContaining({body: 'Original', group_id: 'g'}), {id: note.id, revision: 3},
  ))
  expect(screen.getByRole('button', {name: 'notes.all'})).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByDisplayValue('Unsaved body')).toBeInTheDocument()
  const saveButton = screen.getByRole('button', {name: 'notes.save'})
  await waitFor(() => expect(saveButton).toBeEnabled())
  fireEvent.click(saveButton)
  await waitFor(() => expect(save).toHaveBeenNthCalledWith(2,
    expect.objectContaining({body: 'Unsaved body', group_id: 'g'}), {id: note.id, revision: 4},
  ))
})
