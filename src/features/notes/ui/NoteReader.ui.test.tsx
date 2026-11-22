import { App } from 'antd'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Note } from '#entities/note'
import { NoteReader } from './NoteReader'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))

const note: Note = {
  id: 'n', title: 'Runbook', revision: 1, updated_at: '2026-10-01T00:00:00Z', body: 'Steps\n\n~~~sh\ndocker compose ps\n~~~',
  references: [], group_id: '', tags: [],
}
const capture = () => 'binding'

it('多个关联会话须指定目标，只有一个时可直接填入', () => {
  const insert = vi.fn(() => true)
  const first = {value: 's1', label: 'Container #1'}
  const second = {value: 's2', label: 'Container #2'}
  const props = {note, resources: [], forwards: [], insert, capture}
  const view = render(<App><NoteReader {...props} terminalTargets={[first, second]} /></App>)
  expect(screen.getByRole('button', {name: 'notes.insert'})).toBeDisabled()
  view.rerender(<App><NoteReader {...props} terminalTargets={[second]} /></App>)
  fireEvent.click(screen.getByRole('button', {name: 'notes.insert'}))
  expect(insert).toHaveBeenCalledExactlyOnceWith('docker compose ps', 's2', 'binding')
})

it('多行内容进入可编辑草稿，确认前没有终端输入', async () => {
  const insert = vi.fn(() => true)
  render(<App><NoteReader note={{...note, body: '~~~pwsh\necho one\necho two\n~~~'}} resources={[]} forwards={[]} capture={capture} insert={insert} /></App>)
  fireEvent.click(screen.getByRole('button', {name: 'notes.insert'}))
  const modal = within(await screen.findByRole('dialog'))
  expect(modal.getByRole('button', {name: 'notes.insert'})).toBeDisabled()
  expect(insert).not.toHaveBeenCalled()
  fireEvent.change(modal.getByRole('textbox'), {target: {value: 'echo one'}})
  fireEvent.click(modal.getByRole('button', {name: 'notes.insert'}))
  expect(insert).toHaveBeenCalledExactlyOnceWith('echo one', undefined, 'binding')
})

it('编辑命令时原会话断开，不能把文本投递到唯一剩余会话', async () => {
  const insert = vi.fn(() => true)
  const props = {note: {...note, body: '~~~cmd\necho one\necho two\n~~~'}, resources: [], forwards: [], insert, capture}
  const view = render(<App><NoteReader {...props} terminalTargets={[{value: 'first', label: 'First'}]} /></App>)
  fireEvent.click(screen.getByRole('button', {name: 'notes.insert'}))
  const modal = within(await screen.findByRole('dialog'))
  expect(modal.getByText('notes.insertReview')).toBeInTheDocument()
  fireEvent.change(modal.getByRole('textbox'), {target: {value: 'echo one'}})
  view.rerender(<App><NoteReader {...props} terminalTargets={[{value: 'second', label: 'Second'}]} /></App>)
  expect(modal.getByRole('button', {name: 'notes.insert'})).toBeDisabled()
  expect(modal.getByText('notes.targetChanged')).toBeInTheDocument()
  expect(insert).not.toHaveBeenCalled()
})
