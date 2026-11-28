import { isolateHistory } from '@codemirror/commands'
import { Annotation, Compartment, EditorState, Transaction } from '@codemirror/state'
import { EditorView, placeholder } from '@codemirror/view'
import { useCallback, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { noteSlashShortcut } from '../model/commandShortcut'
import { noteMarkdownExtensions, sourceBlockInsertion } from '../model/markdownEditor'
import { NoteShortcutMenu } from './NoteShortcutMenu'
import styles from './NoteMarkdownEditor.module.scss'

export const noteCommandFence = '```shell\n\n```'
export const noteCommandCaret = noteCommandFence.indexOf('\n') + 1

export type SourceEditor = {
  insert: (block: string, caret?: number) => void
  composing: () => boolean
}

type Shortcut = NonNullable<ReturnType<typeof noteSlashShortcut>> & {selected: number}

const sourceInput = new Compartment()
const externalBody = Annotation.define<boolean>()

function inputExtensions(disabled: boolean, label: string, hint: string, menu?: string) {
  return [
    EditorState.readOnly.of(disabled),
    EditorView.editable.of(!disabled),
    EditorView.contentAttributes.of({'aria-label': label, 'aria-multiline': 'true', ...(menu && {'aria-controls': menu})}),
    placeholder(hint),
  ]
}

export function NoteBodyEditor({value, active = true, disabled, onChange, editor, onForward, variant}: {
  value: string; active?: boolean; disabled: boolean; onChange: (text: string) => void
  variant?: 'workbench'
  editor?: {current: SourceEditor | undefined}
  onForward?: (apply: (markdown: string) => void) => void
}) {
  const {t} = useTranslation()
  const label = t('notes.body')
  const hint = t('notes.bodyPlaceholder')
  const menuId = useId()
  const host = useRef<HTMLDivElement>(null)
  const currentView = useRef<EditorView>(undefined)
  const retainedState = useRef<EditorState>(undefined)
  const props = useRef({value, disabled, label, hint, onForward})
  props.current = {value, disabled, label, hint, onForward}
  const [shortcut, setShortcut] = useState<Shortcut>()
  const openMenuId = !disabled && shortcut ? menuId : undefined
  const pending = useRef<Shortcut>(undefined)
  const changed = useEffectEvent(onChange)

  const show = useCallback((next?: Shortcut) => {
    pending.current = next
    setShortcut(next)
  }, [])

  const track = useCallback((view: EditorView) => {
    if (props.current.disabled || view.compositionStarted) return show()
    const {from, to} = view.state.selection.main
    const match = noteSlashShortcut(view.state.doc.toString(), from, to)
    const matches = match?.matches.filter(item => item.id === 'command' || props.current.onForward)
    show(match && matches?.length ? {...match, matches, selected: 0} : undefined)
  }, [show])

  const apply = useCallback((view: EditorView, expected: string, from: number, to: number, text: string, caret: number) => {
    if (currentView.current !== view || props.current.disabled || view.compositionStarted || view.state.doc.toString() !== expected) return
    view.dispatch({
      changes: {from, to, insert: text}, selection: {anchor: caret}, scrollIntoView: true,
      userEvent: 'input.insert', annotations: isolateHistory.of('full'),
    })
    view.focus()
    show()
  }, [show])

  const choose = useCallback((kind: 'command' | 'forward') => {
    const view = currentView.current
    const range = pending.current
    if (!view || !range || props.current.disabled || view.compositionStarted) return
    const text = view.state.doc.toString()
    const {from, to} = view.state.selection.main
    const current = noteSlashShortcut(text, from, to)
    if (!current || current.start !== range.start || current.end !== range.end) return show()
    if (kind === 'forward') {
      show()
      props.current.onForward?.(block => {
        // 页面恢复后视图可能已重建，仍按原正文和插入范围核对草稿。
        const restored = currentView.current
        if (restored) apply(restored, text, range.start, range.end, block, range.start + block.length)
      })
    } else {
      apply(view, text, range.start, range.end, noteCommandFence, range.start + noteCommandCaret)
    }
  }, [apply, show])

  useLayoutEffect(() => {
    if (!active || !host.current) return
    const inputs = props.current
    const saved = retainedState.current
    const body = inputs.value.replace(/\r\n?/g, '\n')
    const state = saved?.doc.toString() === body ? saved : EditorState.create({
      doc: body,
      selection: {anchor: Math.min(saved?.selection.main.head ?? 0, body.length)},
      extensions: [
        noteMarkdownExtensions,
        sourceInput.of(inputExtensions(inputs.disabled, inputs.label, inputs.hint)),
        EditorView.updateListener.of(update => {
          if (update.docChanged && !update.transactions.some(transaction => transaction.annotation(externalBody))) {
            changed(update.state.doc.toString())
            if (update.transactions.some(transaction => transaction.isUserEvent('input.type') || transaction.isUserEvent('delete.backward'))) {
              track(update.view)
            } else show()
          } else if (pending.current && update.selectionSet) show()
        }),
        EditorView.domEventHandlers({
          blur: () => { show() },
          compositionstart: () => { show() },
          compositionend: (_, view) => {
            queueMicrotask(() => { if (currentView.current === view) track(view) })
          },
        }),
      ],
    })
    const view = new EditorView({state, parent: host.current})
    currentView.current = view
    show()
    if (editor) editor.current = {
      insert(block, offset = block.length) {
        const text = view.state.doc.toString()
        const change = sourceBlockInsertion(text, view.state.selection.main.to, block, offset)
        if (change) apply(view, text, change.from, change.from, change.insert, change.caret)
      },
      composing: () => view.compositionStarted,
    }
    return () => {
      retainedState.current = view.state
      currentView.current = undefined
      if (editor) editor.current = undefined
      view.destroy()
    }
  }, [active, editor, apply, show, track])

  useLayoutEffect(() => {
    const view = currentView.current
    if (!view) return
    view.dispatch({effects: sourceInput.reconfigure(inputExtensions(disabled, label, hint, openMenuId))})
  }, [active, disabled, label, hint, openMenuId])

  useLayoutEffect(() => {
    const view = currentView.current
    const body = value.replace(/\r\n?/g, '\n')
    if (!view || view.state.doc.toString() === body) return
    view.dispatch({
      changes: {from: 0, to: view.state.doc.length, insert: body},
      selection: {anchor: Math.min(view.state.selection.main.head, body.length)},
      annotations: [externalBody.of(true), Transaction.addToHistory.of(false)],
    })
  }, [active, value])

  return <div className={styles.editor} onKeyDownCapture={event => {
    const menu = pending.current
    if (!menu || disabled || currentView.current?.compositionStarted || event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      event.stopPropagation()
      choose(menu.matches[menu.selected].id)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      const length = menu.matches.length
      show({...menu, selected: (menu.selected + (event.key === 'ArrowDown' ? 1 : length - 1)) % length})
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      show()
    }
  }}>
    <div ref={host} className={styles.host} data-variant={variant} />
    {!disabled && shortcut && <NoteShortcutMenu id={menuId} items={shortcut.matches} selected={shortcut.selected} choose={choose} />}
  </div>
}
