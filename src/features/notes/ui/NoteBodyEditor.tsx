import { Input } from 'antd'
import type { TextAreaRef } from 'antd/es/input/TextArea'
import { CornerDownLeft, Route, SquareTerminal } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { noteSlashShortcut } from '../model/commandShortcut'
import { parseNoteMarkdown } from '#entities/note'
import styles from './Notes.module.scss'

const fence = '```shell\n\n```'

export type SourceEditor = { insert: (block: string) => void }

export function NoteBodyEditor({value, disabled, onChange, editor, onForward}: {
  value: string; disabled: boolean; onChange: (text: string) => void; editor?: {current: SourceEditor | undefined}
  onForward?: (apply: (markdown: string) => void) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const ref = useRef<TextAreaRef>(null)
  const composing = useRef(false)
  const [range, setRange] = useState<ReturnType<typeof noteSlashShortcut>>()
  const [selected, setSelected] = useState(0)
  const choices = (range?.matches ?? []).filter(item => item.id === 'command' || onForward)
  function apply(markdown: string, start: number, end: number, caret: number, expected: string) {
    const field = ref.current?.resizableTextArea?.textArea
    if (!field || disabled || composing.current || field.value !== expected) return
    field.focus()
    field.setSelectionRange(start, end)
    // Chromium 的 insertText 将整次替换保存在原生撤销栈内。
    if (!document.execCommand?.('insertText', false, markdown)) {
      field.setRangeText(markdown, start, end, 'end')
      onChange(field.value)
    }
    field.setSelectionRange(caret, caret)
    setRange(undefined)
  }
  function insert(choice: 'command' | 'forward') {
    const field = ref.current?.resizableTextArea?.textArea
    if (!field || disabled || !range || composing.current) return
    if (noteSlashShortcut(field.value, field.selectionStart, field.selectionEnd)?.start !== range.start) {setRange(undefined); return}
    const expected = field.value
    if (choice === 'forward') {
      setRange(undefined)
      onForward?.(markup => apply(markup, range.start, range.end, range.start + markup.length, expected))
    } else {
      apply(fence, range.start, range.end, range.start + fence.indexOf('\n') + 1, expected)
    }
  }
  if (editor) editor.current = {
    insert: markdown => {
      const field = ref.current?.resizableTextArea?.textArea
      if (!field) return
      const body = field.value
      const containingBlock = parseNoteMarkdown(body).children.find(node =>
        (node.position?.start.offset ?? 0) <= field.selectionEnd &&
        (node.position?.end.offset ?? -1) >= field.selectionEnd)
      const insertAt = (position: number) => {
        const snippet = (position > 0 ? '\n\n' : '') + markdown + (position < body.length ? '\n\n' : '')
        const expected = position + (position > 0 ? 2 : 0)
        const result = body.slice(0, position) + snippet + body.slice(position)
        const valid = parseNoteMarkdown(result).children.some(node => node.type === 'code' && node.position?.start.offset === expected &&
          node.position.end.offset === expected + markdown.length)
        if (valid) apply(snippet, position, position, expected + markdown.length, body)
        return valid
      }
      const end = containingBlock?.position?.end.offset ?? field.selectionEnd
      if (!insertAt(end)) insertAt(containingBlock?.position?.start.offset ?? 0)
    },
  }
  function track(field: HTMLTextAreaElement) {
    setSelected(0)
    setRange(noteSlashShortcut(field.value, field.selectionStart, field.selectionEnd))
  }
  return <div className={styles['body-editor']}>
    <label htmlFor={id}>{t('notes.body')}</label>
    <Input.TextArea ref={ref} id={id} value={value} disabled={disabled} placeholder={t('notes.bodyPlaceholder')}
      aria-controls={choices.length ? id + '-menu' : undefined} autoSize={{minRows: 8, maxRows: 20}}
      onChange={event => {
        const field = event.target
        onChange(field.value)
        const type = (event.nativeEvent as InputEvent).inputType
        if (!composing.current && (!type || type === 'insertText' || type === 'deleteContentBackward')) track(field)
        else setRange(undefined)
      }}
      onCompositionStart={() => {composing.current = true; setRange(undefined)}}
      onCompositionEnd={event => {
        composing.current = false
        const field = event.currentTarget
        track(field)
      }}
      onSelect={event => {
        const field = event.currentTarget
        if (range && (field.selectionStart !== range.end || field.selectionEnd !== range.end)) setRange(undefined)
      }}
      onPaste={() => setRange(undefined)} onBlur={() => setRange(undefined)}
      onKeyDown={event => {
        if (!choices.length || composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
        if (event.key === 'Enter' && !event.shiftKey) {event.preventDefault(); insert(choices[selected]?.id ?? choices[0].id)}
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          setSelected(current => (current + (event.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length)
        }
        if (event.key === 'Escape') {event.preventDefault(); event.stopPropagation(); setRange(undefined)}
      }} />
    {choices.length > 0 && <div id={id + '-menu'} className={styles['shortcut-menu']}>
      {choices.map((item, index) => <button type="button" key={item.id} data-active={selected === index}
        onMouseDown={event => event.preventDefault()} onClick={() => insert(item.id)}>
        {item.id === 'command' ? <SquareTerminal size={16} /> : <Route size={16} />}
        {t(item.id === 'command' ? 'notes.commandBlock' : 'notes.forward.title')}<CornerDownLeft size={13} />
      </button>)}
    </div>}
  </div>
}
