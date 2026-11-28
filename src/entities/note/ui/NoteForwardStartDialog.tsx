import { Info, Network, Play, RadioTower, Route } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { NoteForwardPreview } from '../model/forwardRuntime'
import { NoteForwardDialog } from './NoteForwardDialog'
import { NoteForwardRoute } from './NoteForwardRoute'
import styles from './NoteForwardStartDialog.module.scss'

const modeIcons = { local: Route, remote: RadioTower, dynamic: Network }

export function NoteForwardStartDialog({ task, device, disabled, onClose, onConfirm }: {
  task: NoteForwardPreview
  device: string
  disabled: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  const ModeIcon = modeIcons[task.mode]
  const type = t(`notes.forward.${task.mode}`)

  return <NoteForwardDialog title={t('notes.forward.confirm')} width={516} action={t('notes.forward.start')}
    icon={Play} disabled={disabled} onClose={onClose} onConfirm={onConfirm}>
    <div className={styles.review}>
      <div className={styles['task-heading']}>
        <strong>{task.name || t('notes.forward.title')}</strong>
        <span className={styles.mode} data-mode={task.mode}>
          <ModeIcon size={14} aria-hidden="true" />{type}
        </span>
      </div>
      <dl className={styles.connection}>
        <div><dt>{t('notes.forward.device')}</dt><dd>{device}</dd></div>
        <div><dt>{t('notes.ssh_profile')}</dt><dd>{task.ssh_profile_name || task.ssh_profile_id}
          {task.ssh_host && <code>{task.ssh_host}</code>}</dd></div>
      </dl>
      <NoteForwardRoute spec={task} preview />
      {task.mode !== 'local' && <p className={styles.hint}>
        <Info size={14} aria-hidden="true" />
        {t(task.mode === 'remote' ? 'notes.forward.reverseScope' : 'notes.forward.dynamicScope')}
      </p>}
    </div>
  </NoteForwardDialog>
}
