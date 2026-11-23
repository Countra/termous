import {fireEvent, render, screen} from '@testing-library/react'
import {useState} from 'react'
import {expect, it, vi} from 'vitest'
import {noteSlashShortcut} from '../model/commandShortcut'
import {NoteBodyEditor} from './NoteBodyEditor'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))

it('仅独立段落中的斜杠候选有效，示例、路径与非折叠选区保持原文', () => {
  for (const value of ['/', '/c', '/COMMAND', '/命', '/命令', '/forward', '/转发', 'title\n\n/']) expect(noteSlashShortcut(value, value.length)).toBeDefined()
  for (const value of ['word /', '/etc', '/dir/', 'https://', 'text\n/', '~~~sh\n\n/', '> /', '    /', '<pre>\n\n/']) {
    expect(noteSlashShortcut(value, value.length)).toBeUndefined()
  }
  expect(noteSlashShortcut('/command', 1, 8)).toBeUndefined()
})

it('回车替换当前段落，中文组合、粘贴和 Escape 不触发插入', () => {
  function Editor() {
    const [value, change] = useState('Text\n\n')
    return <NoteBodyEditor value={value} onChange={change} disabled={false} />
  }
  render(<Editor />)
  const field = screen.getByRole('textbox') as HTMLTextAreaElement
  const button = () => screen.queryByRole('button', {name:'notes.commandBlock'})
  fireEvent.input(field, {target:{value:'Text\n\n/'}, inputType:'insertFromPaste'})
  expect(button()).toBeNull()
  fireEvent.compositionStart(field)
  fireEvent.input(field, {target:{value:'Text\n\n/命令'}, inputType:'insertCompositionText'})
  fireEvent.keyDown(field, {key:'Enter', isComposing:true})
  expect(button()).toBeNull()
  fireEvent.compositionEnd(field)
  expect(button()).toBeInTheDocument()
  fireEvent.keyDown(field, {key:'Escape'})
  expect(button()).toBeNull()
  fireEvent.input(field, {target:{value:'Text\n\n/command'}, inputType:'insertText'})
  fireEvent.keyDown(field, {key:'Enter'})
  expect(field).toHaveValue('Text\n\n```shell\n\n```')
  expect(field.selectionStart).toBe('Text\n\n```shell\n'.length)
})
