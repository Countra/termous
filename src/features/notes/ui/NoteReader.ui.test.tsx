import { App } from 'antd'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Note } from '#entities/note'
import { NoteReader } from './NoteReader'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))

it('工作台笔记的多行命令进入可编辑草稿，确认前没有终端输入', async () => {
  const note: Note = {
    id: 'n', title: 'Runbook', revision: 1, updated_at: '2026-10-01T00:00:00Z', body: '~~~pwsh\necho one\necho two\n~~~',
    references: [], group_id: '', tags: [],
  }
  const insert = vi.fn(() => true)
  render(<App><NoteReader note={note} variant="workbench" capture={() => 'binding'} insert={insert} /></App>)
  fireEvent.click(screen.getByRole('button', {name: 'notes.insert'}))
  const modal = within(await screen.findByRole('dialog'))
  expect(modal.getByRole('button', {name: 'notes.insert'})).toBeDisabled()
  expect(insert).not.toHaveBeenCalled()
  fireEvent.change(modal.getByRole('textbox'), {target: {value: 'echo one'}})
  fireEvent.click(modal.getByRole('button', {name: 'notes.insert'}))
  expect(insert).toHaveBeenCalledExactlyOnceWith('echo one', 'binding')
})
