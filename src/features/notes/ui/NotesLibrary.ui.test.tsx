import { App } from 'antd'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TermousApiError } from '#shared/api'
import type { Note, NoteGateway } from '#entities/note'
import { NotesLibrary } from './NotesLibrary'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))

it('编辑草稿在云刷新后仍使用打开时的修订，冲突时可另存', async () => {
  const note: Note = {id: 'n1', revision: 3, group_id: '', title: 'Service console', body: 'Original', tags: [], references: [], updated_at: '2025-10-01T00:00:00Z'}
  const api: NoteGateway = { list: vi.fn(async () => ({items: [note]})), groups: vi.fn(async () => []), get: vi.fn(async () => ({...note})),
    save: vi.fn().mockRejectedValueOnce(new TermousApiError('conflict', 'conflict', 409)).mockResolvedValueOnce({...note, id: 'copy'}),
    remove: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn() }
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
  const api: NoteGateway = {list, groups, get:vi.fn(), save:vi.fn(), remove:vi.fn(), saveGroup:vi.fn(), removeGroup:vi.fn()}
  const props = {api, resources:[], forwards:[], onDirtyChange:vi.fn()}
  const view = render(<App><NotesLibrary {...props} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByRole('button',{name:'Runbooks'}))
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({group_id:'g'}), expect.anything()))
  view.rerender(<App><NotesLibrary {...props} syncEpoch={1} /></App>)
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({group_id:''}), expect.anything()))
  expect(screen.getByRole('button',{name:'notes.all'})).toHaveAttribute('aria-pressed','true')
})
