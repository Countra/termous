import { Button, Input } from 'antd'
import type { TextAreaRef } from 'antd/es/input/TextArea'
import { ClipboardPaste, Copy } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { readClipboardText, writeClipboardText } from '#shared/clipboard'
import { FeedbackMessage } from '#shared/ui'
import styles from './ShareEditor.module.scss'

interface Props {
  text: string
  disabled: boolean
  overLimit: boolean
  onChange(text: string): void
}

export function ShareTextEditor({ text, disabled, overLimit, onChange }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const input = useRef<TextAreaRef>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; title: string }>()

  async function copy() {
    const field = input.current?.resizableTextArea?.textArea
    if (!field || field.disabled) return
    const { value, selectionStart, selectionEnd } = field
    const selected = selectionStart === selectionEnd ? value : value.slice(selectionStart, selectionEnd)
    if (!selected) return
    try {
      await writeClipboardText(selected)
      if (field.isConnected) setFeedback({ type: 'success', title: t('deviceSharing.copied') })
    } catch {
      if (field.isConnected) setFeedback({ type: 'error', title: t('deviceSharing.copyFailed') })
    }
  }

  async function paste() {
    const field = input.current?.resizableTextArea?.textArea
    if (!field || field.disabled) return
    const { value, selectionStart, selectionEnd } = field
    try {
      const clipboard = await readClipboardText()
      // 剪贴板读取期间切换字段或继续编辑时，保留用户较新的选区和正文。
      if (!clipboard || !field.isConnected || field.disabled || field.value !== value ||
        field.selectionStart !== selectionStart || field.selectionEnd !== selectionEnd) return
      field.focus()
      field.setRangeText(clipboard.replace(/\r\n?/g, '\n'), selectionStart, selectionEnd, 'end')
      onChange(field.value)
    } catch {
      if (field.isConnected) setFeedback({ type: 'error', title: t('deviceSharing.pasteFailed') })
    }
  }

  return <>
    <div className={styles['text-toolbar']}>
      <label className={styles.label} htmlFor={id}>{t('deviceSharing.content')}</label>
      <div className={styles['clipboard-actions']}>
        <Button type="text" size="small" disabled={disabled || !text} icon={<Copy size={14} />} onClick={() => void copy()}>
          {t('deviceSharing.copyDraft')}
        </Button>
        <Button type="text" size="small" disabled={disabled} icon={<ClipboardPaste size={14} />} onClick={() => void paste()}>
          {t('deviceSharing.paste')}
        </Button>
      </div>
    </div>
    <Input.TextArea ref={input} id={id} value={text} rows={6} disabled={disabled} spellCheck={false}
      className={styles['text-input']} status={overLimit ? 'error' : undefined} aria-invalid={overLimit}
      placeholder={t('deviceSharing.textPlaceholder')} onChange={event => onChange(event.target.value)} />
    {feedback && <FeedbackMessage {...feedback} duration={4} onClose={() => setFeedback(undefined)} />}
  </>
}
