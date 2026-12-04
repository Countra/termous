import { EditorView } from '@codemirror/view'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TermousApiError } from '#shared/api'
import type { Note, NoteGateway, NoteSearchIntent } from '#entities/note'
import { createShortcutChord, defaultShortcutSettings, type ShortcutSettings } from '#entities/shortcuts'
import { ShortcutTestApp as App } from '../../../test/ShortcutTestApp'
import { NotesLibrary } from './NotesLibrary'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))

const collapsedKey = 'termous.notes.sidebar-collapsed.v1'
const detailsCollapsedKey = 'termous.notes.details-collapsed.v1'
const widthKey = 'termous.notes.sidebar-width.v1'
const recentKey = 'termous.notes.recent.v1'

afterEach(() => {
  localStorage.removeItem(collapsedKey)
  localStorage.removeItem(detailsCollapsedKey)
  localStorage.removeItem(widthKey)
  localStorage.removeItem(recentKey)
  localStorage.removeItem('termous.notes.editor')
})

function markdownEditor() {
  const mode = screen.getByRole<HTMLInputElement>('radio', {name: 'Markdown'})
  if (!mode.checked) fireEvent.click(mode)
  const dom = screen.getByRole('textbox', {name: 'notes.body'}).closest('.cm-editor') as HTMLElement
  return EditorView.findFromDOM(dom)!
}

function changeBody(text: string) {
  const view = markdownEditor()
  act(() => view.dispatch({changes: {from: 0, to: view.state.doc.length, insert: text}}))
}

it('最近打开跨重启保留五条，重开置顶并核对标题与删除状态', async () => {
  const notes = Array.from({length: 6}, (_, index): Note => ({
    id: String(index), title: `Notebook ${index}`, body: 'Body', group_id: '', tags: [], references: [],
    revision: 1, updated_at: '2026-11-21T12:00:00Z',
  }))
  const removed = new Set<string>()
  const api: NoteGateway = {
    list: vi.fn(async () => ({items: notes.filter(note => !removed.has(note.id))})), groups: vi.fn(async () => []),
    get: vi.fn(async id => {
      if (removed.has(id)) throw new TermousApiError('not_found', 'Not found', 404)
      return notes[Number(id)]
    }),
    save: vi.fn(), place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn(),
  }
  const tree = (epoch: number) => <App><NotesLibrary api={api} resources={[]} syncEpoch={epoch} /></App>
  const view = render(tree(0))
  const sidebar = within(screen.getByRole('complementary', {name: 'notes.sidebar'}))
  const recent = () => within(screen.getByRole('region', {name: 'notes.recent'}))
  const goHome = () => fireEvent.click(screen.getByRole('button', {name: 'notes.closeNote'}))
  for (const note of notes) {
    fireEvent.click(await sidebar.findByRole('button', {name: note.title}))
    await screen.findByRole('heading', {name: note.title})
  }
  goHome()
  expect(screen.getByRole('heading', {name: 'notes.select'})).toBeInTheDocument()
  expect(screen.getByRole('heading', {name: 'notes.recent'})).toBeInTheDocument()
  const order = () => recent().queryAllByRole('listitem').map(item => item.querySelector('[title]')?.getAttribute('title'))
  expect(order()).toEqual(notes.slice(1).reverse().map(note => note.title))

  fireEvent.click(recent().getByRole('button', {name: /Notebook 2/}))
  await screen.findByRole('heading', {name: 'Notebook 2'})
  goHome()
  expect(order()[0]).toBe('Notebook 2')

  removed.add('2')
  view.rerender(tree(1))
  await waitFor(() => expect(order()).toEqual(['Notebook 5', 'Notebook 4', 'Notebook 3', 'Notebook 1']))
  view.unmount()

  notes[4] = {...notes[4], title: 'Renamed Notebook 4'}
  removed.add('3')
  render(tree(1))
  expect(order()).toEqual(['Notebook 5', 'Notebook 4', 'Notebook 3', 'Notebook 1'])
  await waitFor(() => expect(order()).toEqual(['Notebook 5', 'Renamed Notebook 4', 'Notebook 1']))
  const stored = JSON.parse(localStorage.getItem(recentKey)!)
  expect(stored).toEqual([
    {id: '5', title: 'Notebook 5', group_id: '', openedAt: expect.any(Number)},
    {id: '4', title: 'Renamed Notebook 4', group_id: '', openedAt: expect.any(Number)},
    {id: '1', title: 'Notebook 1', group_id: '', openedAt: expect.any(Number)},
  ])
})

it('恢复最近打开时跳过损坏的时间和重复记录，并保留暂时读不到的笔记', async () => {
  const cached = {id: 'n1', title: 'Maintenance notes', group_id: '', openedAt: Date.UTC(2025, 9, 12)}
  localStorage.setItem(recentKey, JSON.stringify([
    {...cached, id: 'broken', openedAt: Number.MAX_SAFE_INTEGER}, cached, {...cached, title: 'Duplicate'},
  ]))
  localStorage.setItem(collapsedKey, 'true')
  const api: NoteGateway = {
    list: vi.fn(async () => ({items: []})), groups: vi.fn(async () => []),
    get: vi.fn(async () => {throw new TermousApiError('本地接口正在重新鉴权', 'UNAUTHORIZED', 401)}),
    save: vi.fn(), place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn(),
  }
  await act(async () => {render(<App><NotesLibrary api={api} resources={[]} syncEpoch={0} /></App>)})
  const recent = within(screen.getByRole('region', {name: 'notes.recent'}))
  const browse = screen.getByRole('button', {name: 'notes.browse'})
  expect(screen.getByRole('heading', {name: 'notes.select'}).closest('header')).toContainElement(browse)
  fireEvent.click(browse)
  expect(screen.getByRole('button', {name: 'notes.hideSidebar'})).toHaveAttribute('aria-expanded', 'true')
  expect(recent.getAllByRole('listitem')).toHaveLength(1)
  expect(recent.getByRole('button', {name: /Maintenance notes/})).toBeInTheDocument()
  expect(recent.getByText(/2025/)).toHaveAttribute('datetime', '2025-10-12T00:00:00.000Z')
  await waitFor(() => expect(api.get).toHaveBeenCalledExactlyOnceWith('n1', expect.any(AbortSignal)))
  expect(JSON.parse(localStorage.getItem(recentKey)!)).toEqual([cached])
  fireEvent.click(recent.getByRole('button', {name: /Maintenance notes/}))
  expect(await screen.findByText(/本地接口正在重新鉴权/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', {name: 'notes.closeNote'}))
  expect(screen.getByRole('region', {name: 'notes.recent'})).toHaveTextContent('Maintenance notes')
})

it('编辑草稿在云刷新后仍使用打开时的修订，冲突时可另存', async () => {
  const note: Note = {id: 'n1', revision: 3, group_id: '', title: 'Service console', body: 'Original', tags: [], references: [], updated_at: '2025-10-01T00:00:00Z'}
  const api: NoteGateway = { list: vi.fn(async () => ({items: [note]})), groups: vi.fn(async () => []), get: vi.fn(async () => ({...note})),
    save: vi.fn().mockRejectedValueOnce(new TermousApiError('conflict', 'conflict', 409))
      .mockImplementationOnce(async draft => ({...note, ...draft, id: 'copy', revision: 1})),
    place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn() }
  const props = {api, resources: []}
  const view = render(<App><NotesLibrary {...props} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByText(note.title))
  fireEvent.click(await screen.findByRole('button', {name: 'notes.edit'}))
  changeBody('Draft')
  note.revision = 4
  view.rerender(<App><NotesLibrary {...props} syncEpoch={1} /></App>)
  const body = screen.getByRole('textbox', {name: 'notes.body'})
  act(() => body.focus())
  fireEvent.keyDown(body, {key: 's', code: 'KeyS', ctrlKey: true})
  expect(await screen.findByText('notes.conflict')).toBeTruthy()
  expect(api.save).toHaveBeenCalledWith(expect.objectContaining({body: 'Draft'}), {id: note.id, revision: 3})
  fireEvent.keyDown(body, {key: 's', code: 'KeyS', ctrlKey: true})
  expect(api.save).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', {name: 'notes.saveCopy'}))
  await waitFor(() => expect(api.save).toHaveBeenLastCalledWith(expect.objectContaining({body: 'Draft'}), undefined))
  expect(await screen.findByText('notes.savedCopy')).toBeInTheDocument()
  expect(screen.getByRole('region', {name: 'notes.editing'})).toBeVisible()
  expect(markdownEditor().state.doc.toString()).toBe('Draft')
})

it('顶栏保存与快捷键共用校验，改键与解绑立即生效', async () => {
  const original: Note = {id: 'n', title: 'Runbook', body: 'Steps', group_id: '', tags: [], references: [], revision: 1, updated_at: ''}
  let created: Note | undefined
  const save = vi.fn<NoteGateway['save']>(async (draft, existing) => {
    created = {...original, ...draft, id: existing?.id ?? 'new', revision: (existing?.revision ?? 0) + 1}
    return created
  })
  const api: NoteGateway = { list: vi.fn(async () => ({items: created ? [original, created] : [original]})),
    get: vi.fn(async id => created && id === created.id ? created : original), save,
    groups: vi.fn(async () => []), place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn() }
  const tree = (settings: ShortcutSettings) => <App settings={settings}><NotesLibrary api={api} resources={[]} syncEpoch={0} /></App>
  const view = render(tree(defaultShortcutSettings))
  const ctrlS = {key: 's', code: 'KeyS', ctrlKey: true}
  const custom = {key: 'S', code: 'KeyS', ctrlKey: true, shiftKey: true}
  const bindings = [createShortcutChord('KeyS', 'S', ['primary', 'shift'])]
  fireEvent.click(await screen.findByRole('button', {name: original.title}))
  fireEvent.keyDown(await screen.findByRole('heading', {name: original.title}), ctrlS)
  fireEvent.click(screen.getByRole('button', {name: 'notes.edit'}))
  expect(screen.getByRole('button', {name: 'notes.save'})).toBeDisabled()
  fireEvent.keyDown(screen.getByRole('textbox', {name: 'notes.name'}), ctrlS)
  expect(await screen.findByText('notes.noChanges')).toBeInTheDocument()
  expect(save).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', {name: 'notes.new'}))
  const title = screen.getByRole('textbox', {name: 'notes.name'})
  const saveButton = screen.getByRole('button', {name: 'notes.save'})
  expect(saveButton).toHaveTextContent(/^notes\.save$/)
  expect(saveButton.closest('header')).toContainElement(screen.getByRole('group', {name: 'notes.saveActions'}))
  fireEvent.click(saveButton)
  expect(title).toHaveFocus()
  expect(title).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByText('notes.titleRequired')).toBeVisible()
  fireEvent.keyDown(title, ctrlS)
  expect(save).not.toHaveBeenCalled()
  fireEvent.change(title, {target: {value: 'New note'}})
  expect(title).not.toHaveAttribute('aria-invalid')
  changeBody('Draft body')
  const editor = markdownEditor()
  const scroll = title.closest('[data-note-document-scroll]')!
  scroll.scrollTop = 45
  fireEvent.scroll(scroll)
  act(() => title.focus())
  view.rerender(tree({schema_version: 1, overrides: {'notes.editor.save': {bindings}}}))
  fireEvent.keyDown(title, ctrlS)
  expect(save).not.toHaveBeenCalled()
  fireEvent.keyDown(title, custom)
  expect(await screen.findByText('notes.savedState')).toBeInTheDocument()
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({title: 'New note'}), undefined)
  expect(screen.getByRole('textbox', {name: 'notes.name'})).toBe(title)
  expect(markdownEditor()).toBe(editor)
  expect(scroll.scrollTop).toBe(45)
  fireEvent.change(title, {target: {value: 'Updated note'}})
  view.rerender(tree({schema_version: 1, overrides: {'notes.editor.save': {bindings: []}}}))
  fireEvent.keyDown(title, custom)
  expect(save).toHaveBeenCalledTimes(1)
  fireEvent.click(saveButton)
  await waitFor(() => expect(save).toHaveBeenNthCalledWith(2,
    expect.objectContaining({title: 'Updated note'}), {id: 'new', revision: 1},
  ))
  await screen.findByText('notes.savedState')
  fireEvent.click(screen.getByRole('button', {name: 'notes.doneEditing'}))
  expect(await screen.findByRole('heading', {name: 'Updated note'})).toBeVisible()
  expect(screen.queryByRole('dialog', {name: 'notes.exitTitle'})).not.toBeInTheDocument()
  expect(save).toHaveBeenCalledTimes(2)
})

it('完成时可继续编辑或放弃改动，保存并退出失败时仍保留草稿', async () => {
  let saved: Note = {id: 'n', title: 'Runbook', body: 'Original', group_id: '', tags: [], references: [], revision: 1, updated_at: ''}
  const save = vi.fn<NoteGateway['save']>()
    .mockRejectedValueOnce(new Error('request timeout'))
    .mockImplementationOnce(async draft => { saved = {...saved, ...draft, revision: 2}; return saved })
  const api: NoteGateway = {list: async () => ({items: [saved]}), get: async () => saved, save, groups: async () => [],
    place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn()}
  render(<App><NotesLibrary api={api} resources={[]} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByRole('button', {name: saved.title}))
  fireEvent.click(await screen.findByRole('button', {name: 'notes.edit'}))
  const title = screen.getByRole('textbox', {name: 'notes.name'})
  fireEvent.change(title, {target: {value: 'Updated runbook'}})
  async function openExit() {
    fireEvent.click(screen.getByRole('button', {name: 'notes.doneEditing'}))
    const heading = await screen.findByText('notes.exitTitle')
    return within(heading.closest<HTMLElement>('[role="dialog"]')!)
  }
  fireEvent.click((await openExit()).getByRole('button', {name: 'notes.keepEditing'}))
  expect(title).toHaveValue('Updated runbook')
  expect(save).not.toHaveBeenCalled()
  fireEvent.click((await openExit()).getByRole('button', {name: 'notes.saveAndExit'}))
  expect(await screen.findByText('notes.saveFailed')).toBeVisible()
  expect(title).toHaveValue('Updated runbook')
  fireEvent.click((await openExit()).getByRole('button', {name: 'notes.saveAndExit'}))
  expect(await screen.findByRole('heading', {name: 'Updated runbook'})).toBeVisible()
  expect(screen.queryByRole('textbox', {name: 'notes.name'})).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', {name: 'notes.edit'}))
  fireEvent.change(screen.getByRole('textbox', {name: 'notes.name'}), {target: {value: 'Discard this'}})
  fireEvent.click((await openExit()).getByRole('button', {name: 'notes.discardChanges'}))
  expect(await screen.findByRole('heading', {name: 'Updated runbook'})).toBeVisible()
  expect(save).toHaveBeenCalledTimes(2)
})

it('搜索跳转区分主动取消和保存失败，保留编辑内容及反馈', async () => {
  const note: Note = { id: 'n1', title: 'Runbook', body: 'Original', group_id: '', tags: [], references: [], revision: 1, updated_at: '' }
  const api: NoteGateway = {
    list: async () => ({ items: [note] }), get: vi.fn(async () => note), groups: async () => [],
    save: vi.fn().mockRejectedValue(new Error('保存请求超时')),
    place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn(),
  }
  const intent: NoteSearchIntent = {
    noteId: 'n2', location: {
      revision: 1, body_digest: '', block_digest: '', occurrence: 0,
      block: { start: 0, end: 2 }, visible: { start: 0, end: 2 }, text: '端口',
    },
    relocate: vi.fn(), settle: vi.fn(),
  }
  const tree = (searchIntent?: NoteSearchIntent) =>
    <App><NotesLibrary api={api} resources={[]} syncEpoch={0} searchIntent={searchIntent} /></App>
  const view = render(tree())
  fireEvent.click(await screen.findByRole('button', { name: note.title }))
  fireEvent.click(await screen.findByRole('button', { name: 'notes.edit' }))
  const title = screen.getByRole('textbox', { name: 'notes.name' })
  fireEvent.change(title, { target: { value: 'Draft' } })

  view.rerender(tree(intent))
  fireEvent.click(await screen.findByRole('button', { name: 'notes.keepEditing' }))
  expect(intent.settle).toHaveBeenCalledWith('cancelled')
  expect(title).toHaveValue('Draft')

  view.rerender(tree({ ...intent }))
  fireEvent.click(await screen.findByRole('button', { name: 'notes.saveAndExit' }))
  expect(await screen.findByText('保存请求超时')).toBeVisible()
  expect(intent.settle).toHaveBeenLastCalledWith('save-failed')
  expect(title).toHaveValue('Draft')
  expect(api.get).not.toHaveBeenCalledWith('n2', expect.anything())
})

it('当前分组被其他窗口删除后，列表和新笔记切到有效范围', async () => {
  const groups = vi.fn().mockResolvedValueOnce([{id:'g',name:'Runbooks',revision:1}]).mockResolvedValue([])
  const list = vi.fn(async () => ({items:[]}))
  const api: NoteGateway = {list, groups, get:vi.fn(), save:vi.fn(), place:vi.fn(), remove:vi.fn(), saveGroup:vi.fn(), removeGroup:vi.fn()}
  const props = {api, resources:[]}
  const view = render(<App><NotesLibrary {...props} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByRole('button',{name:'Runbooks'}))
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({group_id:'g'}), expect.anything()))
  view.rerender(<App><NotesLibrary {...props} syncEpoch={1} /></App>)
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({group_id:''}), expect.anything()))
  expect(screen.getByRole('button',{name:'notes.all'})).toHaveAttribute('aria-pressed','true')
})

it('分组版本变化后保留输入，载入最新名称后按最新版本保存', async () => {
  const original = {id: 'g', name: 'Runbooks', revision: 1}
  const updated = {...original, name: 'Operations', revision: 2}
  const saveGroup = vi.fn(async (name: string) => ({...updated, name, revision: 3}))
  const api: NoteGateway = {list: vi.fn(async () => ({items: []})),
    groups: vi.fn().mockResolvedValueOnce([original]).mockResolvedValue([updated]), saveGroup,
    get: vi.fn(), save: vi.fn(), place: vi.fn(), remove: vi.fn(), removeGroup: vi.fn()}
  const props = {api, resources: []}
  const view = render(<App><NotesLibrary {...props} syncEpoch={0} /></App>)
  await screen.findByRole('button', {name: original.name})
  fireEvent.click(screen.getByRole('button', {name: 'notes.manage'}))
  fireEvent.click(screen.getByRole('button', {name: 'notes.renameGroup'}))
  const field = screen.getByRole('textbox', {name: 'notes.newGroupName'})
  fireEvent.change(field, {target: {value: '待保存的分组名'}})

  view.rerender(<App><NotesLibrary {...props} syncEpoch={1} /></App>)
  expect(await screen.findByText('notes.groupChanged')).toBeInTheDocument()
  expect(field).toHaveValue('待保存的分组名')
  const save = screen.getByRole('button', {name: 'notes.save'})
  expect(save).toBeDisabled()
  expect(saveGroup).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', {name: 'notes.reloadGroup'}))
  expect(field).toHaveValue(updated.name)
  expect(field).toHaveFocus()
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
  render(<App><NotesLibrary api={api} resources={[resource]} resourceIntent={{target: resource}} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByRole('button', {name: 'Runbooks'}))
  fireEvent.click(screen.getByRole('button', {name: 'notes.group'}))
  expect(screen.getByRole('button', {name: 'notes.group'})).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('button', {name: 'Runbooks'})).toBeNull()
  expect(screen.getByRole('button', {name: 'notes.all'})).toBeVisible()
  expect(screen.getByRole('button', {name: 'notes.ungrouped'})).toBeVisible()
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
  const library = <App><NotesLibrary api={api} resources={[]} syncEpoch={0} /></App>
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

it('从关联入口首次进入时展开已折叠的笔记列表', async () => {
  localStorage.setItem(collapsedKey, 'true')
  const resource = { kind: 'ssh_profile' as const, id: 'profile', hostId: 'host', label: 'Deployment' }
  const note: Note = { id: 'note', title: 'Deployment checklist', body: '', group_id: '', tags: [],
    references: [{ kind: resource.kind, id: resource.id }], revision: 1, updated_at: '2026-11-21T12:00:00Z' }
  const api: NoteGateway = { list: vi.fn(async () => ({ items: [note] })), groups: vi.fn(async () => []),
    get: vi.fn(), save: vi.fn(), place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn() }

  render(<App><NotesLibrary api={api} resources={[resource]} resourceIntent={{ target: resource }} syncEpoch={0} /></App>)

  const sidebar = within(await screen.findByRole('complementary', { name: 'notes.sidebar' }))
  expect(await sidebar.findByRole('button', { name: note.title })).toBeVisible()
  expect(api.list).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ssh_profile', resource_id: 'profile', host_id: 'host' }), expect.anything())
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
  render(<App><NotesLibrary api={api} resources={[]} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByText(note.title))
  fireEvent.click(await screen.findByRole('button', {name: 'notes.edit'}))
  fireEvent.change(screen.getByRole('textbox', {name: 'notes.name'}), {target: {value: 'Updated runbook'}})
  changeBody('Draft body')
  fireEvent.click(screen.getByRole('button', {name: 'notes.hideSidebar'}))
  expect(screen.getByRole('button', {name: 'notes.showSidebar'})).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('textbox', {name: 'notes.name'})).toHaveValue('Updated runbook')
  fireEvent.click(screen.getByRole('button', {name: 'notes.showSidebar'}))
  fireEvent.click(screen.getByRole('button', {name: 'notes.save'}))
  await waitFor(() => expect(api.save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({title: 'Updated runbook', body: 'Draft body'}), {id: note.id, revision: 3},
  ))
})

it('详情栏切换为抽屉后，属性和正文仍保存到同一份草稿', async () => {
  const note: Note = {
    id: 'n1', revision: 3, group_id: '', title: 'Runbook', body: 'Original', tags: [],
    references: [{kind: 'forward_profile', id: 'f1'}],
    updated_at: '2026-11-19T12:00:00Z',
  }
  const api: NoteGateway = {
    list: vi.fn(async () => ({items: [note]})), groups: vi.fn(async () => []), get: vi.fn(async () => note),
    save: vi.fn(async draft => ({...note, ...draft, revision: 4})), place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn(),
  }
  const resource = {kind: 'forward_profile' as const, id: 'f1', label: 'Service console'}
  render(<App><NotesLibrary api={api} resources={[resource]} syncEpoch={0} /></App>)
  let width = 920
  const workspace = screen.getByRole('region', {name: 'notes.reading'})
  Object.defineProperty(workspace, 'clientWidth', {get: () => width})
  fireEvent(window, new Event('resize'))
  fireEvent.click(await screen.findByRole('button', {name: note.title}))
  const details = await screen.findByRole('complementary', {name: 'notes.details'})
  expect(within(details).getByText(resource.label)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', {name: 'notes.hideDetails'}))
  expect(screen.queryByRole('complementary', {name: 'notes.details'})).not.toBeInTheDocument()
  expect(details.closest('[inert]')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', {name: 'notes.showDetails'}))
  expect(screen.getByRole('complementary', {name: 'notes.details'})).toBe(details)

  fireEvent.click(screen.getByRole('button', {name: 'notes.edit'}))
  fireEvent.change(within(workspace).getByRole('combobox', {name: 'notes.tags'}), {target: {value: 'operations,'}})
  changeBody('Draft body')
  width = 700
  fireEvent(window, new Event('resize'))
  const toggle = screen.getByRole('button', {name: 'notes.showDetails'})
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  const drawer = await screen.findByRole('dialog', {name: 'notes.details'})
  expect(within(drawer).getByText('operations')).toBeInTheDocument()
  expect(localStorage.getItem(detailsCollapsedKey)).toBe('false')
  const tags = within(drawer).getByRole('combobox', {name: 'notes.tags'})
  act(() => tags.focus())
  fireEvent.keyDown(tags, {key: 's', code: 'KeyS', ctrlKey: true})
  await waitFor(() => expect(api.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    body: 'Draft body', tags: ['operations'], references: [{kind: 'forward_profile', id: 'f1'}],
  }), {id: note.id, revision: 3}))
  width = 920
  fireEvent(window, new Event('resize'))
  expect(screen.queryByRole('dialog', {name: 'notes.details'})).not.toBeInTheDocument()
})

it('折叠再展开侧栏会结束上一次笔记拖拽和筛选弹层', async () => {
  const note: Note = {id: 'n1', revision: 1, group_id: '', title: 'Drag source', body: '',
    tags: [], references: [], updated_at: '2025-10-01T00:00:00Z'}
  const api: NoteGateway = {list: vi.fn(async () => ({items: [note]})),
    groups: vi.fn(async () => [{id: 'g', name: 'Runbooks', revision: 1}]),
    get: vi.fn(), save: vi.fn(), place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn()}
  render(<App><NotesLibrary api={api} resources={[]} syncEpoch={0} /></App>)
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
  render(<App><NotesLibrary api={api} resources={[]} syncEpoch={0} /></App>)
  const row = await screen.findByRole('button', {name: note.title})
  const handle = row.querySelector('[draggable="true"]')!
  expect(row).not.toHaveAttribute('draggable')
  expect(handle).toHaveAttribute('title', 'notes.dragNote')
  fireEvent.click(row)
  fireEvent.click(await screen.findByRole('button', {name: 'notes.edit'}))
  changeBody('Unsaved body')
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
  const destination = group.closest('li')
  fireEvent.dragOver(group, {dataTransfer})
  expect(destination).toHaveAttribute('data-target', 'true')
  fireEvent.dragOver(row, {dataTransfer})
  expect(dataTransfer.dropEffect).toBe('move')
  expect(destination).toHaveAttribute('data-target', 'false')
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
  expect(markdownEditor().state.doc.toString()).toBe('Unsaved body')
  const saveButton = screen.getByRole('button', {name: 'notes.save'})
  await waitFor(() => expect(saveButton).toBeEnabled())
  fireEvent.click(saveButton)
  await waitFor(() => expect(save).toHaveBeenNthCalledWith(2,
    expect.objectContaining({body: 'Unsaved body', group_id: 'g'}), {id: note.id, revision: 4},
  ))
})
