import { App } from 'antd'
import { EditorView } from '@codemirror/view'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Note, NoteGateway } from '#entities/note'
import { ConnectedNotesLibrary } from './ConnectedNotesLibrary'

vi.mock('#features/terminal', () => ({useTerminalRuntime: () => ({})}))
vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))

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
    <ConnectedNotesLibrary active={active} api={api} resources={[target]} sessions={[]}
      resourceIntent={resourceIntent} syncEpoch={epoch} onInserted={vi.fn()} />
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

  const reads = get.mock.calls.length
  view.rerender(tree(false, 1))
  expect(screen.getByRole('heading', {name: 'Forwarding'})).toBeInTheDocument()
  expect(screen.queryByRole('textbox', {name: 'notes.name'})).not.toBeInTheDocument()
  expect(get).toHaveBeenCalledTimes(reads)

  view.rerender(tree(true, 1, {target}))
  expect(screen.getByRole('textbox', {name: 'notes.name'})).toHaveValue('Draft title')
  expect(source().state.doc.toString()).toBe('Unsaved text')
  await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({resource_id: target.id}), expect.anything()))
  expect(get.mock.calls.length).toBeGreaterThan(reads)
  fireEvent.click(screen.getByRole('button', {name: 'notes.save'}))
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    title: 'Draft title', body: 'Unsaved text',
  }), {id: note.id, revision: note.revision}))
})
