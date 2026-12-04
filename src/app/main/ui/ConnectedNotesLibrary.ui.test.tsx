import { EditorView } from '@codemirror/view'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { NoteNavigation, type Note, type NoteGateway, type NoteLibraryIntent } from '#entities/note'
import { RelatedNotes } from '#features/notes'
import { ShortcutTestApp as App } from '../../../test/ShortcutTestApp'
import { ConnectedNotesLibrary } from './ConnectedNotesLibrary'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))

afterEach(() => localStorage.removeItem('termous.notes.sidebar-collapsed.v1'))

it('切换主页面保留笔记与草稿，回到笔记页后重新读取资源', async () => {
  const note: Note = {
    id: 'note', title: 'Maintenance notes', body: 'Original text', group_id: '',
    tags: [], references: [], revision: 4, updated_at: '2026-11-21T12:00:00Z',
  }
  const get = vi.fn(async () => note)
  const save = vi.fn<NoteGateway['save']>(async draft => ({...note, ...draft, revision: 5}))
  const api: NoteGateway = {
    list: vi.fn(async () => ({items: [note]})), groups: vi.fn(async () => []), get, save,
    place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn(),
  }
  const target = {kind: 'host' as const, id: 'host', label: 'Build host'}
  const tree = (active: boolean, epoch = 0, resourceIntent?: {target: typeof target}) => <App>
    {!active && <h1>Forwarding</h1>}
    <ConnectedNotesLibrary active={active} api={api} resources={[target]} resourceIntent={resourceIntent} syncEpoch={epoch} />
  </App>
  const view = render(tree(false))
  expect(api.list).not.toHaveBeenCalled()

  view.rerender(tree(true))
  fireEvent.click(await screen.findByRole('button', {name: note.title}))
  fireEvent.click(await screen.findByRole('button', {name: 'notes.edit'}))
  fireEvent.change(screen.getByRole('textbox', {name: 'notes.name'}), {target: {value: 'Draft title'}})
  fireEvent.click(screen.getByRole('radio', {name: 'Markdown'}))
  const source = () => EditorView.findFromDOM(screen.getByRole('textbox', {name: 'notes.body'}).closest('.cm-editor') as HTMLElement)!
  const viewSource = source()
  act(() => viewSource.dispatch({changes: {from: 0, to: viewSource.state.doc.length, insert: 'Unsaved text'}}))
  fireEvent.click(screen.getByRole('button', { name: 'notes.hideSidebar' }))
  expect(screen.queryByRole('complementary', { name: 'notes.sidebar' })).not.toBeInTheDocument()

  const reads = get.mock.calls.length
  view.rerender(tree(false, 1))
  expect(screen.getByRole('heading', {name: 'Forwarding'})).toBeInTheDocument()
  expect(screen.queryByRole('textbox', {name: 'notes.name'})).not.toBeInTheDocument()
  expect(get).toHaveBeenCalledTimes(reads)

  view.rerender(tree(true, 1, {target}))
  expect(screen.getByRole('textbox', {name: 'notes.name'})).toHaveValue('Draft title')
  expect(source().state.doc.toString()).toBe('Unsaved text')
  expect(screen.getByRole('complementary', { name: 'notes.sidebar' })).toBeVisible()
  await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({resource_id: target.id}), expect.anything()))
  expect(get.mock.calls.length).toBeGreaterThan(reads)
  fireEvent.click(screen.getByRole('button', {name: 'notes.save'}))
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    title: 'Draft title', body: 'Unsaved text',
  }), {id: note.id, revision: note.revision}))
})

it('完整编辑接管工作台草稿，笔记页已有未保存内容时先确认', async () => {
  const profile = { kind: 'ssh_profile' as const, id: 'profile', label: 'Deployment', hostId: 'host' }
  const note: Note = {
    id: 'note', title: 'Checklist', body: '~~~sh\npwd\n~~~', group_id: 'group',
    tags: ['deploy'], references: [{ kind: profile.kind, id: profile.id }], revision: 4, updated_at: '2026-11-21T12:00:00Z',
  }
  const save = vi.fn<NoteGateway['save']>(async draft => ({ ...note, ...draft, revision: 5 }))
  const insert = vi.fn(() => true)
  const api: NoteGateway = {
    list: vi.fn(async () => ({ items: [note] })), groups: vi.fn(async () => []), get: vi.fn(async () => note),
    save, place: vi.fn(), remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn(),
  }

  function Harness() {
    const [library, setLibrary] = useState(true)
    const [intent, setIntent] = useState<NoteLibraryIntent>()
    return <App>
      <button type="button" onClick={() => setLibrary(false)}>Workbench</button>
      <button type="button" onClick={() => setLibrary(true)}>Library</button>
      <NoteNavigation.Provider value={(target, editor) => {
        setLibrary(true)
        setIntent({ target, editor })
      }}>
        <RelatedNotes active={!library} api={api} hostId="host" sshId={profile.id} resources={[profile]} syncEpoch={0}
          capture={() => 'binding'} insert={insert} />
        <ConnectedNotesLibrary active={library} api={api} resources={[profile]} resourceIntent={intent} syncEpoch={0} />
      </NoteNavigation.Provider>
    </App>
  }

  render(<Harness />)
  fireEvent.click(await screen.findByRole('button', { name: note.title }))
  expect(await screen.findByRole('button', { name: 'notes.copy' })).toBeVisible()
  expect(screen.queryByRole('combobox', { name: 'notes.chooseTerminal' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'notes.insert' })).not.toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: 'notes.edit' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'notes.name' }), { target: { value: 'Existing library draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'Workbench' }))
  fireEvent.click(await screen.findByRole('button', { name: note.title }))
  fireEvent.click(await screen.findByRole('button', { name: 'notes.insert' }))
  await waitFor(() => expect(insert).toHaveBeenCalledExactlyOnceWith('pwd', 'binding'))
  fireEvent.click(await screen.findByRole('button', { name: 'notes.edit' }))
  const form = screen.getByRole('form', { name: 'notes.editing' })
  fireEvent.change(within(form).getByRole('textbox', { name: 'notes.name' }), { target: { value: 'Workbench draft' } })
  const sourceMode = within(form).getByRole<HTMLInputElement>('radio', { name: 'Markdown' })
  if (!sourceMode.checked) fireEvent.click(sourceMode)
  const editor = (pane: HTMLElement) => EditorView.findFromDOM(
    within(pane).getByRole('textbox', {name: 'notes.body'}).closest('.cm-editor') as HTMLElement,
  )!
  const source = editor(form)
  act(() => source.dispatch({changes: {from: 0, to: source.state.doc.length, insert: '# Updated steps'}}))
  fireEvent.click(within(form).getByRole('button', { name: 'notes.workbench.fullEditor' }))

  const prompt = () => screen.findByRole('region', { name: 'notes.discard' })
  fireEvent.click(within(await prompt()).getByRole('button', { name: 'notes.cancel' }))
  expect(screen.getByRole('textbox', { name: 'notes.name' })).toHaveValue('Existing library draft')
  fireEvent.click(screen.getByRole('button', { name: 'Workbench' }))
  const restored = screen.getByRole('form', { name: 'notes.editing' })
  expect(editor(restored).state.doc.toString()).toBe('# Updated steps')
  fireEvent.click(within(restored).getByRole('button', { name: 'notes.workbench.fullEditor' }))
  await prompt()
  fireEvent.click(screen.getByRole('button', { name: 'Workbench' }))
  const revised = screen.getByRole('form', { name: 'notes.editing' })
  fireEvent.change(within(revised).getByRole('textbox', { name: 'notes.name' }), { target: { value: 'Updated workbench draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'Library' }))
  fireEvent.click(within(await prompt()).getByRole('button', { name: 'notes.workbench.continueEditing' }))
  expect(screen.getByRole('textbox', { name: 'notes.name' })).toHaveValue('Existing library draft')
  expect(await screen.findByText('notes.workbench.draftChanged')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Workbench' }))
  const latest = screen.getByRole('form', { name: 'notes.editing' })
  expect(within(latest).getByRole('textbox', { name: 'notes.name' })).toHaveValue('Updated workbench draft')
  fireEvent.click(within(latest).getByRole('button', { name: 'notes.workbench.fullEditor' }))
  fireEvent.click(within(await prompt()).getByRole('button', { name: 'notes.workbench.continueEditing' }))

  expect(screen.getByRole('textbox', { name: 'notes.name' })).toHaveValue('Updated workbench draft')
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'notes.save' }))
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    title: 'Updated workbench draft', body: '# Updated steps', group_id: note.group_id, tags: note.tags, references: note.references,
  }), { id: note.id, revision: note.revision }))
  fireEvent.click(screen.getByRole('button', { name: 'Workbench' }))
  expect(screen.queryByRole('form', { name: 'notes.editing' })).not.toBeInTheDocument()
})
