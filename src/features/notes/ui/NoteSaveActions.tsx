import { Button, Tooltip } from 'antd'
import { Save } from 'lucide-react'
import type { MouseEventHandler, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import styles from './NoteSaveActions.module.scss'

export function NoteSaveActions({ dirty, unchanged, saving, saveAsCopy, busy, onDone, save, tools }: {
  dirty: boolean
  unchanged: boolean
  saving: boolean
  saveAsCopy: boolean
  busy: boolean
  onDone: () => void
  save: MouseEventHandler<HTMLElement>
  tools?: ReactNode
}) {
  const { t } = useTranslation()
  const label = t(saveAsCopy ? 'notes.saveCopy' : 'notes.save')
  const state = saving ? 'saving' : dirty || saveAsCopy ? 'dirty' : unchanged ? 'saved' : undefined
  const status = state === 'saving' ? t('notes.saving') : state === 'dirty' ? t('notes.unsaved') : state === 'saved' ? t('notes.savedState') : ''

  return <div className={styles.actions} role="group" aria-label={t('notes.saveActions')}>
    <span className={styles.state} data-state={state} role="status">
      {status && <><span className={styles.dot} aria-hidden="true" /><span className={styles['state-label']}>{status}</span></>}
    </span>
    {tools}
    <Button size="small" className={styles.done} disabled={busy} onClick={onDone}>{t('notes.doneEditing')}</Button>
    <Tooltip title={unchanged ? t('notes.noChanges') : saveAsCopy ? label : undefined} placement="bottomRight" trigger={['hover', 'focus']}>
      <span className={styles.trigger}>
        <Button type="primary" size="small" className={styles.save} loading={saving} disabled={busy || unchanged}
          aria-label={label}
          icon={<Save size={14} aria-hidden="true" />} onMouseDown={event => { if (event.button === 0) event.preventDefault() }} onClick={save}>
          <span>{saveAsCopy ? t('notes.saveCopyShort') : label}</span>
        </Button>
      </span>
    </Tooltip>
  </div>
}
