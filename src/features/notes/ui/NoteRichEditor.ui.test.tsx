import {act, fireEvent, render, screen} from '@testing-library/react'
import {expect, it, vi} from 'vitest'
import {NoteRichEditor, type RichHandle} from './NoteRichEditor'
import styles from './NoteRichEditor.module.scss'

it('从末尾表格外续写，可点击空段落且不会重复建立', () => {
  const body = '| 服务 | 状态 |\n| --- | --- |\n| 预发 | 运行 |'
  const editor: {current: RichHandle | undefined} = {current: undefined}
  const change = vi.fn()
  const {container} = render(<NoteRichEditor body={body} active disabled={false} label="正文" editor={editor}
    onChange={change} onActivity={vi.fn()} openForward={vi.fn()} openSource={vi.fn()} onError={vi.fn()}
    editLabels={{forward: '编辑转发', source: '编辑原文', forwardModes: {
      local: {title: '本地转发', listen: '本地监听', target: '远端目标'},
      remote: {title: '反向转发', listen: '远端监听', target: '本地目标'},
      dynamic: {title: '动态转发', listen: 'SOCKS 监听'},
    }}} />)
  const trailingSpace = container.querySelector(`.${styles['trailing-space']}`)!
  const view = editor.current!.view
  fireEvent.click(trailingSpace, {shiftKey: true})
  expect(view.state.doc.childCount).toBe(1)

  fireEvent.click(trailingSpace)
  expect(view.state.doc.childCount).toBe(2)
  expect(view.state.doc.firstChild?.type.name).toBe('table')
  expect(view.state.selection.$from.depth).toBe(1)
  expect(view.state.selection.$from.parent.type.name).toBe('paragraph')
  expect(screen.getByRole('textbox', {name: '正文'})).toHaveFocus()

  fireEvent.click(trailingSpace)
  expect(view.state.doc.childCount).toBe(2)
  expect(change).not.toHaveBeenCalled()

  act(() => view.dispatch(view.state.tr.insertText('后续记录')))
  expect(change).toHaveBeenCalledExactlyOnceWith(body + '\n\n后续记录\n')
})
