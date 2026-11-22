import { Input } from 'antd'
import type { TextAreaRef } from 'antd/es/input/TextArea'
import { CornerDownLeft, SquareTerminal } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { commandShortcut } from '../model/commandShortcut'
import styles from './Notes.module.scss'

const fence = '```shell\n\n```'

export function NoteBodyEditor({value, disabled, onChange}: {value: string; disabled: boolean; onChange: (text: string) => void}) {
  const { t } = useTranslation()
  const id = useId()
  const ref = useRef<TextAreaRef>(null)
  const composing = useRef(false)
  const [range, setRange] = useState<ReturnType<typeof commandShortcut>>()
  function insert() {
    const field = ref.current?.resizableTextArea?.textArea
    if (!field || disabled || !range || composing.current) return
    if (commandShortcut(field.value, field.selectionStart, field.selectionEnd)?.start !== range.start) {setRange(undefined); return}
    field.focus()
    field.setSelectionRange(range.start, range.end)
    // Chromium 的 insertText 将整次替换保存在原生撤销栈内。
    if (!document.execCommand?.('insertText', false, fence)) {
      field.setRangeText(fence, range.start, range.end, 'end')
      onChange(field.value)
    }
    const caret = range.start + fence.indexOf('\n') + 1
    field.setSelectionRange(caret, caret)
    setRange(undefined)
  }
  return <div className={styles['body-editor']}>
    <label htmlFor={id}>{t('notes.body')}</label>
    <Input.TextArea ref={ref} id={id} value={value} disabled={disabled} placeholder={t('notes.bodyPlaceholder')}
      aria-controls={range ? id + '-menu' : undefined} autoSize={{minRows: 6, maxRows: 20}}
      onChange={event => {
        const field = event.target
        onChange(field.value)
        const type = (event.nativeEvent as InputEvent).inputType
        setRange(!composing.current && (!type || type === 'insertText' || type === 'deleteContentBackward')
          ? commandShortcut(field.value, field.selectionStart, field.selectionEnd) : undefined)
      }}
      onCompositionStart={() => {composing.current = true; setRange(undefined)}}
      onCompositionEnd={event => {
        composing.current = false
        const field = event.currentTarget
        setRange(commandShortcut(field.value, field.selectionStart, field.selectionEnd))
      }}
      onSelect={event => {
        const field = event.currentTarget
        if (range && (field.selectionStart !== range.end || field.selectionEnd !== range.end)) setRange(undefined)
      }}
      onPaste={() => setRange(undefined)} onBlur={() => setRange(undefined)}
      onKeyDown={event => {
        if (!range || composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
        if (event.key === 'Enter' && !event.shiftKey) {event.preventDefault(); insert()}
        if (event.key === 'Escape') {event.preventDefault(); event.stopPropagation(); setRange(undefined)}
      }} />
    {range && <div id={id + '-menu'} className={styles['shortcut-menu']}>
      <button type="button" onMouseDown={event => event.preventDefault()} onClick={insert}><SquareTerminal size={16} />{t('notes.commandBlock')}<CornerDownLeft size={13} /></button>
    </div>}
  </div>
}
