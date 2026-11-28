import { useId, useRef, useState } from 'react'
import { Alert, Input, Modal, type InputRef } from 'antd'
import { useTranslation } from 'react-i18next'
import { modalSurfaceStyles } from '#shared/ui'
import { CodingAgentPendingOperation } from '../../model/operation'
import styles from './CodingAgentSessionDialogs.module.scss'

export function CodingAgentSessionRenameDialog({ title, busy, save, close }: {
  title: string; busy: boolean; save: (title: string) => Promise<unknown>; close: () => void
}) {
  const { t } = useTranslation(), id = useId(), input = useRef<InputRef>(null)
  const [value, setValue] = useState(title), [pending, setPending] = useState(false), [uncertain, setUncertain] = useState(false), [error, setError] = useState('')
  const submitting = useRef(false), name = value.trim()
  // 后端名称上限按 UTF-8 字节计算，不能以输入框字符数代替。
  const tooLong = new TextEncoder().encode(name).length > 512
  const disabled = busy || pending || uncertain || !name || tooLong || name === title
  async function submit() {
    if (disabled || submitting.current) return
    submitting.current = true; setPending(true); setError('')
    try { await save(name); close() }
    catch (e) {
      const unresolved = e instanceof CodingAgentPendingOperation
      setUncertain(unresolved); setError(unresolved ? t('codingAgent.operationuncertain') : e instanceof Error ? e.message : String(e))
    } finally { submitting.current = false; setPending(false) }
  }
  return <Modal open centered title={t('codingAgent.rename')} width={440} rootClassName={modalSurfaceStyles.root}
    okText={t('codingAgent.save')} cancelText={t('codingAgent.cancel')} onOk={() => void submit()} onCancel={() => { if (!pending) close() }}
    confirmLoading={pending} okButtonProps={{ disabled }} cancelButtonProps={{ disabled: pending }}
    closable={!pending} keyboard={!pending} mask={{ closable: !pending }} afterOpenChange={open => { if (open) input.current?.focus({ cursor: 'all' }) }}>
    <div className={styles.rename}>
      <label htmlFor={id}>{t('codingAgent.sessionName')}</label>
      <Input ref={input} id={id} value={value} disabled={pending || uncertain} status={tooLong ? 'error' : undefined}
        aria-invalid={tooLong} aria-describedby={tooLong || error ? `${id}-error` : undefined}
        onChange={event => { setValue(event.target.value); setError('') }}
        onPressEnter={event => { if (!event.nativeEvent.isComposing && event.keyCode !== 229) void submit() }} />
      {(tooLong || error) && <Alert id={`${id}-error`} type="error" showIcon title={tooLong ? t('codingAgent.sessionNameTooLong') : error} />}
    </div>
  </Modal>
}
