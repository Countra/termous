import { Alert, Input, Modal } from 'antd'
import { useTranslation } from 'react-i18next'
import { SelectControl } from '#shared/ui'
import { isTerminalDraftSafe } from '../model/noteActions'
import styles from './NoteMarkdown.module.scss'

export type NoteInputBinding = string | symbol
export interface NoteCommandTarget {
  id: string
  capture: () => NoteInputBinding | undefined
  verify?: (signal: AbortSignal) => Promise<boolean>
  maxBytes?: number
  insert: (text: string, binding: NoteInputBinding) => boolean | 'queue_full'
}
export interface NoteCommandReview {
  original: string
  text: string
  targetId: string
  revision?: string | number
  binding?: NoteInputBinding
  error?: 'terminalUnavailable' | 'targetChanged' | 'verifyFailed' | 'queueFull'
}

export function NoteCommandDraft({review, current, busy, maxBytes, change, cancel, confirm}: {
  review: NoteCommandReview
  current: boolean
  busy: boolean
  maxBytes?: number
  change: (text: string) => void
  cancel: () => void
  confirm: () => void
}) {
  const { t } = useTranslation()
  const lines = review.original.split('\n')
  const error = current ? review.error : review.binding === undefined ? 'terminalUnavailable' : 'targetChanged'
  const tooLong = maxBytes !== undefined && new TextEncoder().encode(review.text).byteLength > maxBytes
  return <Modal open title={t('notes.insertReview')} okText={t('notes.insert')} cancelText={t('notes.cancel')}
    onCancel={cancel} onOk={confirm} confirmLoading={busy} okButtonProps={{ 'aria-label': t('notes.insert'), disabled: !current || tooLong || !isTerminalDraftSafe(review.text) }}>
    {error && <Alert type="warning" title={t(`notes.${error}`)} />}
    {tooLong && <Alert type="warning" title={t('notes.commandTooLong')} />}
    {lines.length > 1 && <SelectControl<number> disabled={busy} className={styles['command-line-select']} aria-label={t('notes.chooseLine')}
      placeholder={t('notes.chooseLine')} value={undefined} onChange={(index: number) => change(lines[index])}
      options={lines.flatMap((line, index) => isTerminalDraftSafe(line) ? [{value: index, label: (index + 1) + ' · ' + line}] : [])} />}
    <Input.TextArea disabled={busy} aria-label={t('notes.commandText')} value={review.text} onChange={e => change(e.target.value)} autoSize={{minRows: 2, maxRows: 8}} />
  </Modal>
}
