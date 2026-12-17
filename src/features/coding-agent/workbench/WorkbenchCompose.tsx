import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Input, Segmented } from 'antd'
import { ArrowUp, ListPlus, Paperclip, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import styles from './Workbench.module.scss'
import { useRemoteDraftAttachments, type AttachmentTarget } from './useRemoteDraftAttachments'
import { CodingAgentAttachmentImage } from '../ui/attachments/CodingAgentAttachmentImage'
import { parseCodingAgentCommand } from '../model/commands'
import type { InboxTaskDraft } from '#common/coding-workbench'

export function WorkbenchCompose({ disabled, onSubmit, allowPlan, placeholder, onError, tools, optionsKey = '', attachments, draftMemory, onPersistent, queuing = false }: {
  queuing?: boolean
  disabled?: boolean; allowPlan: boolean; placeholder: string
  tools?: ReactNode; optionsKey?: string
  attachments?: AttachmentTarget
  draftMemory?: InboxTaskDraft
  onPersistent?: (hasTask: boolean) => void
  onSubmit: (text: string, plan: boolean, operation: string, attachmentIds: string[], persistent: boolean) => Promise<void | 'cancel' | 'rejected'>; onError: (error: string) => void
}) {
  const { t } = useTranslation()
  const actionLabel = t(queuing ? 'codingAgent.queue' : 'codingAgent.send')
  const [text, setText] = useState(draftMemory?.text || ''), [selectedPlan, setPlan] = useState(allowPlan && !!draftMemory?.plan), [sending, setSending] = useState(false)
  const plan = allowPlan && selectedPlan
  const live = useRef<{ disabled?: boolean; allowPlan: boolean; optionsKey: string } | undefined>(undefined)
  useLayoutEffect(() => {
    live.current = { disabled, allowPlan, optionsKey }
    return () => { live.current = undefined }
  }, [disabled, allowPlan, optionsKey])
  useEffect(() => {
    if (!allowPlan) {
      setPlan(false)
      if (draftMemory) draftMemory.plan = false
    }
  }, [allowPlan, draftMemory])
  const pending = useRef(draftMemory?.submission)
  const lock = useRef(false)
  const picker = useRef<HTMLInputElement>(null)
  const draft = useRemoteDraftAttachments(attachments, onError)
  const key = JSON.stringify([optionsKey, ...draft.files.map(file => file.id)])
  const canSend = !!text.trim() || draft.files.length > 0
  async function send() {
    if (!canSend || disabled || lock.current) return
    const previous = pending.current, submission = previous?.text === text && previous.plan === plan && previous.optionsKey === key ? previous : { text, plan, optionsKey: key, id: crypto.randomUUID() }
    pending.current = submission
    if (draftMemory) draftMemory.submission = submission
    lock.current = true; setSending(true)
    try {
      const command = parseCodingAgentCommand(text)
      const persistent = command?.name === 'persistent'
      if (persistent) {
        if (!onPersistent) throw new Error(t('codingAgent.persistentUnavailable'))
        onPersistent(!!command.argument)
        if (!command.argument) {
          pending.current = undefined
          setText('')
          return
        }
      }
      const ids = await draft.upload()
      const context = live.current
      if (!context) return
      if (context.disabled || context.optionsKey !== optionsKey || plan && !context.allowPlan) throw new Error('coding_state_changed')
      const outcome = await onSubmit(persistent ? command.argument : text, plan, submission.id, ids, persistent)
      if (outcome === 'cancel') return
      pending.current = undefined
      if (outcome === 'rejected') return
      if (draftMemory?.submission === submission) {
        draftMemory.submission = undefined
        // 关闭后可以重新编辑同一项目的草稿，旧请求只清除它提交的内容。
        if (draftMemory.text === text && draftMemory.plan === plan) {
          draftMemory.text = ''
          draftMemory.plan = false
        }
      }
      if (live.current) {
        draft.clear()
        setText('')
      }
    } catch (error) {
      if (live.current) onError(error instanceof Error ? error.message : String(error))
    }
    finally { lock.current = false; setSending(false) }
  }
  return <form className={styles.compose} onSubmit={e => { e.preventDefault(); void send() }}>
    {draft.files.length > 0 && <div className={styles.attachments}>{draft.files.map(file => <span key={file.id}>
      {file.kind === 'image' ? <CodingAgentAttachmentImage id={file.id} label={file.file.name} source={{ kind: 'local', blob: file.file }} compact showName /> : file.file.name}
      <Button type="text" size="small" aria-label={t('codingAgent.removeAttachment', { name: file.file.name })} disabled={sending} icon={<X size={12} />} onClick={() => draft.remove(file)} />
    </span>)}</div>}
    {draft.progress && <small role="status">{draft.progress}</small>}
    <Input.TextArea variant="borderless" value={text} placeholder={placeholder} aria-label={placeholder} maxLength={16000} autoSize={{ minRows: 2, maxRows: 9 }}
      disabled={disabled || sending} onChange={e => { setText(e.target.value); if (draftMemory) draftMemory.text = e.target.value }} onKeyDown={e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); if (!e.repeat) void send() }
      }} />
    <div>{attachments && <><input ref={picker} type="file" multiple hidden onChange={e => { draft.add(e.target.files); e.target.value = '' }} />
      <Button type="text" size="small" aria-label={t('codingAgent.attachment')} disabled={disabled || sending || draft.files.length >= 8}
        icon={<Paperclip size={16} />} onClick={() => picker.current?.click()} /></>}{tools}{allowPlan && <Segmented size="small" disabled={disabled || sending} value={plan ? 'plan' : 'default'} onChange={v => { setPlan(v === 'plan'); if (draftMemory) draftMemory.plan = v === 'plan' }}
          options={[{ label: t('codingAgent.modeDefault'), value: 'default' }, { label: 'Plan', value: 'plan' }]} />}
      <Button aria-label={actionLabel} title={actionLabel} htmlType="submit" type="primary" shape="circle" size="small"
        icon={queuing ? <ListPlus size={15} /> : <ArrowUp size={15} />}
        disabled={disabled || !canSend} loading={sending} /></div>
  </form>
}
