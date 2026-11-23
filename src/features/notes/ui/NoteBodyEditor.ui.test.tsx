import {undo} from '@codemirror/commands'
import {EditorView} from '@codemirror/view'
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {Activity, useState} from 'react'
import {afterEach, expect, it, vi} from 'vitest'
import {noteSlashShortcut} from '../model/commandShortcut'
import {NoteBodyEditor} from './NoteBodyEditor'
import {NoteDocumentEditor} from './NoteDocumentEditor'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))

afterEach(() => localStorage.removeItem('termous.notes.editor'))

it('仅独立段落中的斜杠候选有效，示例、路径与非折叠选区保持原文', () => {
  for (const value of ['/', '/c', '/COMMAND', '/命', '/命令', '/forward', '/转发', 'title\n\n/']) expect(noteSlashShortcut(value, value.length)).toBeDefined()
  for (const value of ['word /', '/etc', '/dir/', 'https://', 'text\n/', '~~~sh\n\n/', '> /', '    /', '<pre>\n\n/']) {
    expect(noteSlashShortcut(value, value.length)).toBeUndefined()
  }
  expect(noteSlashShortcut('/command', 1, 8)).toBeUndefined()
})

it('回车替换当前段落且可撤销，中文组合、粘贴和 Escape 不触发插入', async () => {
  function Editor() {
    const [value, change] = useState('Text\n\n')
    return <NoteBodyEditor value={value} onChange={change} disabled={false} />
  }
  render(<Editor />)
  const field = screen.getByRole('textbox')
  const view = EditorView.findFromDOM(field.closest('.cm-editor') as HTMLElement)!
  const write = (body: string, userEvent: string) => act(() => view.dispatch({
    changes: {from: 0, to: view.state.doc.length, insert: body}, selection: {anchor: body.length}, userEvent,
  }))
  const button = () => screen.queryByRole('button', {name:'notes.commandBlock'})
  write('Text\n\n/', 'input.paste')
  expect(button()).toBeNull()
  fireEvent.compositionStart(field)
  write('Text\n\n/命令', 'input.type.compose')
  expect(button()).toBeNull()
  fireEvent.compositionEnd(field)
  await waitFor(() => expect(button()).toBeInTheDocument())
  fireEvent.keyDown(field, {key:'Escape'})
  expect(button()).toBeNull()
  write('Text\n\n/command', 'input.type')
  fireEvent.keyDown(field, {key:'Enter'})
  expect(view.state.doc.toString()).toBe('Text\n\n```shell\n\n```')
  expect(view.state.selection.main.head).toBe('Text\n\n```shell\n'.length)
  act(() => {undo(view)})
  expect(view.state.doc.toString()).toBe('Text\n\n/command')
})

it('在富文本和 Markdown 之间切换后保留原文、光标和撤销位置', () => {
  const original = '## Heading\n\nText with **emphasis** and  spaces.'
  function Editor() {
    const [value, change] = useState(original)
    return <NoteDocumentEditor value={value} onChange={change} resources={[]} disabled={false} />
  }
  render(<Editor />)
  const source = () => EditorView.findFromDOM(screen.getByRole('textbox', {name: 'notes.body'}).closest('.cm-editor') as HTMLElement)!
  fireEvent.click(screen.getByRole('radio', {name: 'Markdown'}))
  const first = source()
  const position = original.indexOf('Text')
  act(() => first.dispatch({
    changes: {from: position, insert: 'Kept '}, selection: {anchor: position + 5}, userEvent: 'input.type',
  }))
  fireEvent.click(screen.getByRole('radio', {name: 'notes.editor.rich'}))
  expect(screen.getByRole('textbox', {name: 'notes.editor.body'})).toHaveTextContent('Kept Text')
  fireEvent.click(screen.getByRole('radio', {name: 'Markdown'}))
  const restored = source()
  expect(restored.state.doc.toString()).toBe(original.replace('Text', 'Kept Text'))
  expect(restored.state.selection.main.head).toBe(position + 5)
  act(() => {undo(restored)})
  expect(restored.state.doc.toString()).toBe(original)
})

it('本地编辑偏好不可读写时仍能进入编辑并切换模式', () => {
  const stored = Storage.prototype.getItem
  const persist = Storage.prototype.setItem
  const failure = new DOMException('偏好暂不可用', 'SecurityError')
  const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
    if (key === 'termous.notes.editor') throw failure
    return stored.call(this, key)
  })
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key === 'termous.notes.editor') throw failure
    persist.call(this, key, value)
  })
  try {
    render(<NoteDocumentEditor value="Original" onChange={vi.fn()} resources={[]} disabled={false} />)
    expect(screen.getByRole('radio', {name: 'notes.editor.rich'})).toBeChecked()
    const source = screen.getByRole('radio', {name: 'Markdown'})
    fireEvent.click(source)
    expect(source).toBeChecked()
    expect(screen.getByRole('textbox', {name: 'notes.body'})).toHaveTextContent('Original')
  } finally {
    read.mockRestore()
    write.mockRestore()
  }
})

it('隐藏再恢复页面后，斜杠转发表单仍可插入原段落', () => {
  const onForward = vi.fn<(apply: (markdown: string) => void) => void>()
  function Surface({visible}: {visible: boolean}) {
    const [value, change] = useState('Text\n\n')
    return <Activity mode={visible ? 'visible' : 'hidden'}>
      <NoteBodyEditor value={value} onChange={change} disabled={false} onForward={onForward} />
    </Activity>
  }
  const rendered = render(<Surface visible />)
  const editor = () => EditorView.findFromDOM(screen.getByRole('textbox').closest('.cm-editor') as HTMLElement)!
  const first = editor()
  act(() => first.dispatch({changes: {from: 6, insert: '/forward'}, selection: {anchor: 14}, userEvent: 'input.type'}))
  fireEvent.click(screen.getByRole('button', {name: 'notes.forward.title'}))
  const apply = onForward.mock.calls[0][0]

  rendered.rerender(<Surface visible={false} />)
  rendered.rerender(<Surface visible />)
  const restored = editor()
  expect(restored).not.toBe(first)
  const block = '```termous-forward\n{"version":1,"mode":"dynamic","ssh_profile_id":"fixture","bind_port":1080}\n```'
  act(() => apply(block))
  expect(restored.state.doc.toString()).toBe('Text\n\n' + block)
  act(() => apply(block))
  expect(restored.state.doc.toString()).toBe('Text\n\n' + block)
})
