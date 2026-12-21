import {useEffectEvent, useLayoutEffect, useRef} from 'react'
import {EditorState, TextSelection, type Command} from 'prosemirror-state'
import {EditorView, type NodeView} from 'prosemirror-view'
import {baseKeymap, toggleMark} from 'prosemirror-commands'
import {history, redo, undo} from 'prosemirror-history'
import {keymap} from 'prosemirror-keymap'
import {liftListItem, sinkListItem, splitListItem} from 'prosemirror-schema-list'
import {tableEditing} from 'prosemirror-tables'
import type {Node} from 'prosemirror-model'
import {formatNoteForwardEndpoint, parseForwardSpec} from '#entities/note'
import type {ForwardMode} from '#entities/forward'
import {noteCaretLine} from '../model/rich/caretLine'
import {projectRich, type RichProjection} from '../model/rich/project'
import {noteRichSchema} from '../model/rich/schema'
import {writeRich} from '../model/rich/write'
import styles from './NoteRichEditor.module.scss'

type ForwardLabels = Record<ForwardMode, {title: string; listen: string; target?: string}>

export type RichHandle = { view: EditorView; run: (command: Command) => boolean }

export function NoteRichEditor({body, label, active, disabled, editor, onChange, onActivity, openForward, openSource, onError, editLabels}: {
  body: string; label: string; active: boolean; disabled: boolean
  editor: {current: RichHandle | undefined}
  onChange: (body: string) => void
  onActivity: () => void
  openForward: (at: number, payload: string) => void
  openSource: () => void
  onError: (value: boolean) => void
  editLabels: {forward: string; source: string; forwardModes: ForwardLabels}
}) {
  const mount = useRef<HTMLDivElement>(null)
  const projected = useRef<RichProjection>(undefined)
  const currentBody = useRef<string>(undefined)
  const retainedState = useRef<EditorState>(undefined)
  const inputs = useRef({body, label, disabled, editLabels})
  inputs.current = {body, label, disabled, editLabels}
  const changed = useEffectEvent(onChange)
  const activity = useEffectEvent(onActivity)
  const error = useEffectEvent(onError)
  const edit = useEffectEvent(openForward)
  const markdown = useEffectEvent(openSource)

  useLayoutEffect(() => {
    const host = mount.current
    if (!host) return
    let state = currentBody.current === inputs.current.body ? retainedState.current : undefined
    if (!state) {
      currentBody.current = inputs.current.body
      const projection = projectRich(inputs.current.body)
      projected.current = projection
      state = EditorState.create({
        schema: noteRichSchema,
        doc: projection.document,
        plugins: [
          history(),
          keymap({'Mod-z': undo, 'Shift-Mod-z': redo, 'Mod-y': redo,
            'Mod-b': toggleMark(noteRichSchema.marks.strong), 'Mod-i': toggleMark(noteRichSchema.marks.em),
            Enter: splitListItem(noteRichSchema.nodes.list_item),
            Tab: sinkListItem(noteRichSchema.nodes.list_item), 'Shift-Tab': liftListItem(noteRichSchema.nodes.list_item)}),
          keymap(baseKeymap), tableEditing(), noteCaretLine(styles['active-line'], styles.caret),
        ],
      })
    }
    const view = new EditorView(host, {
      state,
      attributes: {role: 'textbox', 'aria-multiline': 'true', 'aria-label': inputs.current.label, class: styles.surface},
      editable: () => !inputs.current.disabled,
      // 将选区滚入正文时给固定工具栏留出空间。
      scrollMargin: {top: 104, right: 12, bottom: 16, left: 12},
      scrollThreshold: {top: 96, right: 4, bottom: 8, left: 4},
      handleDOMEvents: {
        click: (_, event) => {
          if (!(event.target instanceof HTMLElement) || !event.target.closest('[data-note-link]')) return false
          event.preventDefault()
          return true
        },
      },
      nodeViews: {
        forward_block: (node, _, getPos) => retainedBlock(node, inputs.current.editLabels.forward, () => {
          const at = getPos()
          if (at !== undefined && !inputs.current.disabled) edit(at, node.attrs.payload)
        }, inputs.current.editLabels.forwardModes),
        raw_markdown: node => retainedBlock(node, inputs.current.editLabels.source, markdown),
      },
      dispatchTransaction(transaction) {
        const next = view.state.apply(transaction)
        if (transaction.docChanged && projected.current) {
          try {
            const value = writeRich(next.doc, projected.current)
            view.updateState(next)
            if (value !== currentBody.current) {
              currentBody.current = value
              changed(value)
            }
            error(false)
          } catch {
            error(true)
          }
        } else view.updateState(next)
        activity()
      },
    })
    editor.current = {view, run: command => {
      if (inputs.current.disabled || view.composing) return false
      const handled = command(view.state, view.dispatch, view)
      view.focus()
      return handled
    }}
    activity()
    return () => {
      // 页面隐藏时卸载视图，重新显示后继续使用选区和撤销历史。
      retainedState.current = view.state
      editor.current = undefined
      view.destroy()
    }
  }, [editor])

  useLayoutEffect(() => {
    const view = editor.current?.view
    if (!active || !view || body === currentBody.current) return
    currentBody.current = body
    const projection = projectRich(body)
    projected.current = projection
    const at = Math.min(view.state.selection.from, projection.document.content.size)
    view.updateState(EditorState.create({
      schema: noteRichSchema, doc: projection.document, plugins: view.state.plugins,
      selection: TextSelection.near(projection.document.resolve(at)),
    }))
    error(false)
    activity()
  }, [active, body, editor])
  useLayoutEffect(() => {editor.current?.view.setProps({editable: () => !disabled})}, [editor, disabled])

  function continueWriting() {
    editor.current?.run((state, dispatch) => {
      const {doc} = state
      const {paragraph} = noteRichSchema.nodes
      const last = doc.lastChild
      const transaction = state.tr
      if (last?.type !== paragraph || last.content.size) transaction.insert(doc.content.size, paragraph.create())
      // 空段落先作为输入位置保留，写入内容后才进入草稿和撤销历史。
      transaction.setSelection(TextSelection.create(transaction.doc, transaction.doc.content.size - 1))
      dispatch?.(transaction.setMeta('addToHistory', false).scrollIntoView())
      return true
    })
  }

  return <div className={styles.editor}>
    <div className={styles.mount} ref={mount} />
    <div className={styles['trailing-space']} aria-hidden="true" data-editable={!disabled || undefined} onClick={event => {
      if (!disabled && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) continueWriting()
    }} />
  </div>
}

function retainedBlock(node: Node, label: string, action: () => void, forwardModes?: ForwardLabels): NodeView {
  const dom = document.createElement('div')
  dom.contentEditable = 'false'
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = label
  button.onclick = action
  const spec = node.type.name === 'forward_block' ? parseForwardSpec(node.attrs.payload) : undefined
  if (spec && forwardModes) {
    dom.className = styles.forward
    const labels = forwardModes[spec.mode]
    const header = document.createElement('div')
    const mode = document.createElement('span')
    mode.textContent = labels.title
    const name = document.createElement('strong')
    name.textContent = spec.name
    name.title = spec.name
    header.append(mode, name, button)
    dom.append(header, endpoint(labels.listen, formatNoteForwardEndpoint(spec.bind_host, spec.bind_port)))
    if (labels.target && spec.target_host && spec.target_port) {
      dom.append(endpoint(labels.target, formatNoteForwardEndpoint(spec.target_host, spec.target_port)))
    }
  } else {
    dom.className = styles.retained
    const content = document.createElement('code')
    content.textContent = node.attrs.markdown
    dom.append(content, button)
  }
  return {dom, stopEvent: event => event.target === button}
}

function endpoint(label: string, address: string) {
  const row = document.createElement('div')
  row.className = styles.endpoint
  const caption = document.createElement('span')
  caption.textContent = label
  const code = document.createElement('code')
  code.textContent = address
  row.append(caption, code)
  return row
}
