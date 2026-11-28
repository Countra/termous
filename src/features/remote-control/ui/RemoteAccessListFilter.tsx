import { ListChecks, ListFilter, SearchX } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { WorkspaceEmptyState } from '#shared/ui'
import styles from './RemoteAccessListFilter.module.scss'

export function RemoteAccessSelectedFilter({ pressed, onToggle }: {
  pressed: boolean
  onToggle(): void
}) {
  const { t } = useTranslation()
  return <button type="button" className={styles.filter} aria-pressed={pressed} onClick={onToggle}>
    <ListFilter size={15} aria-hidden="true" />
    {t('remoteControl.profileAccess.selectedOnly')}
  </button>
}

export function RemoteAccessFilterEmpty({ selectionEmpty, onReset }: {
  selectionEmpty: boolean
  onReset(): void
}) {
  const { t } = useTranslation()
  return <WorkspaceEmptyState className={styles.empty}
    icon={selectionEmpty ? <ListChecks size={20} aria-hidden="true" /> : <SearchX size={20} aria-hidden="true" />}
    title={<span role="status">{selectionEmpty ? t('remoteControl.profileAccess.noSelected') : t('remoteControl.profileAccess.noMatch')}</span>}
    description={selectionEmpty ? t('remoteControl.profileAccess.noSelectedHint') : t('remoteControl.profileAccess.noMatchHint')}
    action={<button type="button" className={styles.reset} onClick={onReset}>
      {selectionEmpty ? t('remoteControl.profileAccess.showAll') : t('remoteControl.profileAccess.clearSearch')}
    </button>} />
}
