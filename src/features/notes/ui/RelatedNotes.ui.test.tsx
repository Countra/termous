import { ShortcutTestApp as App } from '../../../test/ShortcutTestApp'
import { createShortcutChord, type ShortcutSettings } from '#entities/shortcuts'
import { EditorView } from '@codemirror/view'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { type NoteGateway, type Note } from '#entities/note'
import { RelatedNotes } from './RelatedNotes'
import { TermousApiError } from '#shared/api'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))

afterEach(() => localStorage.removeItem('termous.notes.editor'))

it('在当前连接范围内搜索笔记，分页和返回保留关键词，清除后恢复列表', async () => {
  const original: Note = { id: 'original', title: '部署手册', body: '部署流程', references: [{ kind: 'host', id: 'host-a' }],
    tags: [], group_id: '', revision: 1, updated_at: '2026-12-18T10:00:00Z' }
  const first = { ...original, id: 'first', title: '值班手册', body: '执行健康检查' }
  const second = { ...original, id: 'second', title: '回滚手册', tags: ['发布', '容器', '健康检查'] }
  const list = vi.fn<NoteGateway['list']>(async ({ q, offset }) => {
    if (q === '健康检查') return offset ? { items: [second] } : { items: [first], next_offset: 1 }
    return { items: q ? [] : [original] }
  })
  const api: NoteGateway = {
    list, get: vi.fn(async () => second), save: vi.fn(), place: vi.fn(), remove: vi.fn(),
    groups: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn(),
  }
  const filter = { kind: 'ssh_profile', resource_id: 'profile-a', host_id: 'host-a', q: '健康检查' }
  render(<App><RelatedNotes api={api} hostId="host-a" sshId="profile-a" resources={[]} syncEpoch={0} /></App>)
  const untagged = await screen.findByRole('button', { name: original.title })
  expect(untagged.querySelector('time')).toHaveAttribute('datetime', original.updated_at)
  expect(untagged.querySelector('strong')?.nextElementSibling?.tagName).toBe('TIME')
  const searchField = () => screen.getByRole('textbox', { name: 'notes.search' })
  fireEvent.change(searchField(), { target: { value: ' 健康检查 ' } })
  expect(screen.queryByRole('button', { name: original.title })).not.toBeInTheDocument()
  expect(await screen.findByRole('button', { name: first.title })).toBeVisible()
  expect(list).toHaveBeenLastCalledWith({ ...filter, offset: undefined }, expect.any(AbortSignal))
  fireEvent.click(screen.getByRole('button', { name: 'notes.loadMore' }))
  const match = await screen.findByRole('button', { name: second.title })
  expect(within(match).getByText('健康检查').tagName).toBe('MARK')
  fireEvent.click(match)
  expect(list).toHaveBeenLastCalledWith({ ...filter, offset: 1 }, expect.any(AbortSignal))
  expect(await screen.findByRole('heading', { name: second.title })).toBeVisible()

  fireEvent.click(screen.getByRole('button', { name: 'notes.back' }))
  expect(searchField()).toHaveValue(' 健康检查 ')
  expect(screen.getByRole('button', { name: second.title })).toHaveFocus()
  fireEvent.change(searchField(), { target: { value: '找不到' } })
  expect(await screen.findByText('notes.noResults')).toBeVisible()
  expect(screen.queryByText('notes.workbench.emptyTitle')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'notes.workbench.clearSearch' }))
  expect(searchField()).toHaveValue('')
  expect(searchField()).toHaveFocus()
  expect(await screen.findByRole('button', { name: original.title })).toBeVisible()
})

it('工作站已打开笔记时应用同步更新，取消关联后撤下命令', async () => {
  let note: Note = {id: 'a', title: 'Tasks', body: 'Old body', references: [{kind: 'host', id: 'h'}], tags: [], revision: 1, group_id: '', updated_at: '2026-11-20T10:00:00Z'}
  const api: NoteGateway = {list: async () => ({items: [note]}), get: async () => note,
    save: vi.fn(), place: vi.fn(), remove: vi.fn(), groups: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn()}
  const props = {api, sshId: 'ssh', hostId: 'h', resources: [], insert: vi.fn()}
  const view = render(<App><RelatedNotes {...props} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByRole('button', {name: 'Tasks'}))
  expect(await screen.findByText('Old body')).toBeVisible()
  note = {...note, revision: 2, body: 'Updated body\n\n~~~sh\ndate\n~~~'}
  view.rerender(<App><RelatedNotes {...props} syncEpoch={1} /></App>)
  expect(await screen.findByText('Updated body')).toBeVisible()
  note = {...note, revision: 3, references: []}
  view.rerender(<App><RelatedNotes {...props} syncEpoch={2} /></App>)
  expect(await screen.findByText('notes.unlinked')).toBeVisible()
  expect(screen.queryByRole('button', {name: 'notes.insert'})).not.toBeInTheDocument()
})

it('正在编辑命令时临时读取失败和云端清空正文保留草稿，明确删除后释放', async () => {
  const note: Note = {id:'n', title:'Tools', revision:1, body:'~~~sh\npwd\nls\n~~~', group_id:'', updated_at:'', tags:[], references:[{kind:'host',id:'h'}]}
  const get = vi.fn().mockResolvedValueOnce(note).mockRejectedValueOnce(new Error('timeout'))
    .mockResolvedValueOnce({...note,body:'',revision:2}).mockRejectedValueOnce(new TermousApiError('missing','missing',404))
  const api: NoteGateway = {list: vi.fn(async () => ({items:[note]})),get,save:vi.fn(),place:vi.fn(),remove:vi.fn(),groups:vi.fn(),saveGroup:vi.fn(),removeGroup:vi.fn()}
  const props = {api, hostId:'h', resources:[], capture:() => 'bound',insert:vi.fn()}
  const tree = (syncEpoch: number) => <App><RelatedNotes {...props} syncEpoch={syncEpoch} /></App>
  const view = render(tree(0))
  fireEvent.click(await screen.findByRole('button',{name:'Tools'}))
  fireEvent.click(await screen.findByRole('button',{name:'notes.insert'}))
  const field = await screen.findByRole('textbox',{name:'notes.commandText'})
  fireEvent.change(field,{target:{value:'pwd'}})
  view.rerender(tree(1))
  expect(await screen.findByText('Error: timeout')).toBeInTheDocument()
  expect(field).toHaveValue('pwd')
  view.rerender(tree(2))
  expect(await screen.findByText('notes.targetChanged')).toBeInTheDocument()
  expect(field).toHaveValue('pwd')
  view.rerender(tree(3))
  await waitFor(() => expect(screen.queryByRole('textbox',{name:'notes.commandText'})).toBeNull())
})

it('填入前发现笔记已删除时立即释放旧正文，重新打开需重新读取', async () => {
  const note: Note = {id:'n', title:'Tools', revision:1, body:'~~~sh\npwd\n~~~', group_id:'', updated_at:'', tags:[], references:[{kind:'host',id:'h'}]}
  const get = vi.fn().mockResolvedValueOnce(note).mockRejectedValueOnce(new TermousApiError('missing','missing',404))
    .mockImplementationOnce(() => new Promise(() => {}))
  const api: NoteGateway = {list:async () => ({items:[note]}),get,save:vi.fn(),place:vi.fn(),remove:vi.fn(),groups:vi.fn(),saveGroup:vi.fn(),removeGroup:vi.fn()}
  const insert = vi.fn()
  render(<App><RelatedNotes api={api} hostId="h" resources={[]} capture={() => 'bound'} insert={insert} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByRole('button',{name:'Tools'}))
  fireEvent.click(await screen.findByRole('button',{name:'notes.insert'}))
  await waitFor(() => expect(screen.queryByText('pwd')).toBeNull())
  expect(insert).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'notes.back'}))
  const returned = await screen.findByRole('button',{name:'Tools'})
  expect(returned).toHaveFocus()
  fireEvent.click(returned)
  expect(screen.queryByText('pwd')).toBeNull()
})

it('插入转发时等待当前连接的配置，手动切换后不被资源刷新覆盖', async () => {
  const api: NoteGateway = {
    list: vi.fn(async () => ({ items: [] })), get: vi.fn(), save: vi.fn(), place: vi.fn(), remove: vi.fn(),
    groups: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn(),
  }
  const current = { kind: 'ssh_profile' as const, id: 'profile-a', label: 'Current SSH', hostId: 'host-a' }
  const other = { ...current, id: 'profile-b', label: 'Other SSH' }
  const tree = (ready: boolean, otherAvailable = true) => <App><RelatedNotes api={api} hostId="host-a" sshId={current.id}
    resources={[...(otherAvailable ? [other] : []), ...(ready ? [current] : [])]} syncEpoch={0} /></App>
  const view = render(tree(false))
  fireEvent.click(await screen.findByRole('button', { name: 'notes.new' }))
  fireEvent.click(await screen.findByRole('button', { name: 'notes.editor.insert' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'notes.forward.title' }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.queryByText(other.label)).not.toBeInTheDocument()
  view.rerender(tree(true))
  expect(dialog.getByTitle(current.label)).toHaveTextContent(current.label)
  fireEvent.mouseDown(dialog.getByRole('combobox'))
  fireEvent.click(await screen.findByText(other.label))
  view.rerender(tree(true))
  expect(dialog.getByTitle(other.label)).toHaveTextContent(other.label)
  fireEvent.click(dialog.getByRole('radio', { name: 'notes.forward.dynamic' }))
  fireEvent.change(dialog.getByRole('spinbutton', { name: 'forwards.localBindPort' }), { target: { value: '1080' } })
  view.rerender(tree(true, false))
  expect(dialog.getByText('notes.forward.profileUnavailable')).toBeInTheDocument()
  expect(dialog.getByRole('button', { name: 'notes.forward.insert' })).toBeDisabled()
  expect(dialog.queryByTitle(current.label)).not.toBeInTheDocument()
  view.rerender(tree(true))
  fireEvent.click(dialog.getByRole('button', { name: 'notes.forward.insert' }))
  expect(await screen.findByText('127.0.0.1:1080')).toBeVisible()
  fireEvent.click(screen.getByRole('radio', { name: 'Markdown' }))
  const source = EditorView.findFromDOM(screen.getByRole('textbox', { name: 'notes.body' }).closest('.cm-editor') as HTMLElement)!
  expect(source.state.doc.toString()).toMatch(/"ssh_profile_id":\s*"profile-b"/)
})

it('从空状态新建笔记，两种编辑模式共用草稿并默认关联当前 SSH 配置', async () => {
  const profile = { kind: 'ssh_profile' as const, id: 'profile-a', label: 'build / deploy' }
  let saved: Note | undefined
  const api: NoteGateway = {
    list: vi.fn(async () => ({ items: saved ? [saved] : [] })),
    get: vi.fn(async () => saved!),
    save: vi.fn<NoteGateway['save']>(async (draft, existing) => {
      saved = { ...draft, id: existing?.id ?? 'new-note', revision: (existing?.revision ?? 0) + 1, updated_at: '2026-11-20T10:00:00Z' }
      return saved
    }),
    remove: vi.fn(), place: vi.fn(), groups: vi.fn(async () => []), saveGroup: vi.fn(), removeGroup: vi.fn(),
  }
  const tree = (active: boolean, hasSession = true) => <App><RelatedNotes api={api} hostId={hasSession ? 'host-a' : undefined} sshId={profile.id}
    resources={[profile]} syncEpoch={0} active={active} /></App>
  const view = render(tree(true, false))
  expect(screen.getByText('notes.workbench.introTitle')).toBeVisible()
  expect(screen.getByText('notes.workbench.emptyHint')).toBeVisible()
  expect(api.list).not.toHaveBeenCalled()
  view.rerender(tree(true))
  expect((await screen.findByText('notes.workbench.emptyTitle')).closest('.workbench-empty-state')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'notes.new' }))
  const editor = await screen.findByRole('form', { name: 'notes.new' })
  expect(within(editor).getByText(profile.label)).toBeVisible()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  fireEvent.change(within(editor).getByRole('textbox', { name: 'notes.name' }), { target: { value: 'Release steps' } })
  fireEvent.click(within(editor).getByRole('radio', {name: 'Markdown'}))
  const source = EditorView.findFromDOM(within(editor).getByRole('textbox', {name: 'notes.body'}).closest('.cm-editor') as HTMLElement)!
  act(() => source.dispatch({changes: {from: 0, insert: '## Verify rollout'}}))
  fireEvent.click(within(editor).getByRole('radio', {name: 'notes.editor.rich'}))
  expect(within(editor).getByRole('heading', {name: 'Verify rollout'})).toBeVisible()

  view.rerender(tree(false))
  expect(screen.queryByRole('form', { name: 'notes.new' })).not.toBeInTheDocument()
  view.rerender(tree(true))
  const restored = await screen.findByRole('form', { name: 'notes.new' })
  expect(within(restored).getByRole('textbox', { name: 'notes.name' })).toHaveValue('Release steps')
  expect(within(restored).getByRole('heading', {name: 'Verify rollout'})).toBeVisible()
  const saveButton = within(restored).getByRole('button', { name: 'notes.save' })
  expect(saveButton.closest('header')).toContainElement(within(restored).getByRole('group', { name: 'notes.saveActions' }))
  fireEvent.keyDown(within(restored).getByRole('textbox', { name: 'notes.editor.body' }), { key: 's', ctrlKey: true, code: 'KeyS' })

  await waitFor(() => expect(api.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    title: 'Release steps', body: '## Verify rollout', references: [{ kind: profile.kind, id: profile.id }],
  }), undefined))
  const stillEditing = await screen.findByRole('form', { name: 'notes.editing' })
  expect(stillEditing).toBe(restored)
  expect(within(stillEditing).getByText('notes.savedState')).toBeVisible()
  fireEvent.change(within(stillEditing).getByRole('textbox', {name: 'notes.name'}), {target: {value: 'Updated release steps'}})
  fireEvent.click(saveButton)
  await waitFor(() => expect(api.save).toHaveBeenNthCalledWith(2,
    expect.objectContaining({title: 'Updated release steps'}), {id: 'new-note', revision: 1},
  ))
  await within(stillEditing).findByText('notes.savedState')
  fireEvent.click(within(stillEditing).getByRole('button', {name: 'notes.doneEditing'}))
  expect(await screen.findByRole('heading', { name: 'Updated release steps' })).toBeVisible()
  expect(screen.queryByRole('form', {name: 'notes.editing'})).not.toBeInTheDocument()
})

it('工作台保存跳过终端和输入法事件，重复提交合并且失败后保留草稿', async () => {
  const note: Note = { id: 'n', title: 'Runbook', body: '', group_id: '', tags: [], references: [{kind: 'host', id: 'h'}], revision: 1, updated_at: '' }
  let decline!: (reason: Error) => void
  const save = vi.fn<NoteGateway['save']>()
    .mockImplementationOnce(() => new Promise((_, reject) => { decline = reject }))
    .mockImplementationOnce(async draft => ({ ...note, ...draft, revision: 2 }))
  const api: NoteGateway = { list: async () => ({items: [note]}), get: async () => note, save,
    place: vi.fn(), remove: vi.fn(), groups: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn() }
  const shortcut = {key: 'F8', code: 'F8'}
  const settings: ShortcutSettings = {schema_version: 1, overrides: {'notes.editor.save': {bindings: [createShortcutChord('F8', 'F8')]}}}
  render(<App settings={settings}><input aria-label="terminal" /><RelatedNotes api={api} hostId="h" resources={[]} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByRole('button', { name: 'notes.workbench.editItem' }))
  const editor = within(await screen.findByRole('form', { name: 'notes.editing' }))
  const title = editor.getByRole('textbox', { name: 'notes.name' })
  fireEvent.change(title, { target: { value: 'Retry after timeout' } })
  const terminal = screen.getByRole('textbox', {name: 'terminal'})
  act(() => terminal.focus())
  expect(fireEvent.keyDown(terminal, shortcut)).toBe(true)
  act(() => title.focus())
  fireEvent.keyDown(title, {...shortcut, isComposing: true})
  fireEvent.keyDown(title, {...shortcut, repeat: true})
  expect(save).not.toHaveBeenCalled()
  fireEvent.keyDown(title, shortcut)
  fireEvent.keyDown(title, shortcut)
  fireEvent.click(editor.getByRole('button', {name: 'notes.save'}))
  expect(save).toHaveBeenCalledTimes(1)
  expect(editor.getByRole('status')).toHaveTextContent('notes.saving')
  await act(async () => decline(new Error('Local API timed out')))
  expect(editor.getByText('notes.saveFailed')).toBeVisible()
  expect(title).toHaveValue('Retry after timeout')

  fireEvent.click(editor.getByRole('button', {name: 'notes.save'}))
  expect(await editor.findByText('notes.savedState')).toBeVisible()
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({title: 'Retry after timeout'}), {id: 'n', revision: 1})
})

it('列表快捷编辑会读取主机级笔记的正文和版本，保存时保留原关联', async () => {
  let note: Note | undefined = { id: 'n', title: 'Original', body: 'Checklist', tags: ['ops'], group_id: 'g',
    references: [{ kind: 'host', id: 'host-a' }], revision: 3, updated_at: '2026-11-20T10:00:00Z' }
  const api: NoteGateway = {
    list: vi.fn(async () => ({ items: note ? [note] : [] })),
    get: vi.fn(async () => note!),
    save: vi.fn<NoteGateway['save']>(async draft => {
      note = { ...note!, ...draft, revision: 4 }
      return note
    }),
    remove: vi.fn(async () => { note = undefined }), place: vi.fn(),
    groups: vi.fn(async () => [{ id: 'g', name: 'Operations', revision: 1 }]), saveGroup: vi.fn(), removeGroup: vi.fn(),
  }
  render(<App><RelatedNotes api={api} hostId="host-a" sshId="profile-a" resources={[]} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByRole('button', { name: 'notes.workbench.editItem' }))
  const editor = await screen.findByRole('form', { name: 'notes.editing' })
  expect(api.get).toHaveBeenCalledWith('n', expect.any(AbortSignal))
  expect(within(editor).getByRole('textbox', { name: 'notes.editor.body' })).toHaveTextContent('Checklist')
  fireEvent.change(within(editor).getByRole('textbox', { name: 'notes.name' }), { target: { value: 'Updated' } })
  fireEvent.click(within(editor).getByRole('button', { name: 'notes.save' }))
  await waitFor(() => expect(api.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    title: 'Updated', group_id: 'g', tags: ['ops'], references: [{ kind: 'host', id: 'host-a' }],
  }), { id: 'n', revision: 3 }))
  await within(editor).findByText('notes.savedState')
  fireEvent.click(within(editor).getByRole('button', {name: 'notes.doneEditing'}))
  expect(await screen.findByRole('heading', { name: 'Updated' })).toBeVisible()
  expect(screen.queryByRole('form', { name: 'notes.editing' })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'notes.workbench.more' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'notes.removeNote' }))
  const confirmation = await screen.findByRole('dialog', { name: 'notes.deleteNote' })
  expect(api.remove).not.toHaveBeenCalled()
  fireEvent.click(within(confirmation).getByRole('button', { name: 'notes.remove' }))
  await waitFor(() => expect(api.remove).toHaveBeenCalledExactlyOnceWith('n', 4))
  expect(await screen.findByText('notes.workbench.emptyTitle')).toBeVisible()
})
