import { Workflow } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import styles from './RemoteWorkflowLoading.module.scss'

export function RemoteWorkflowLoading() {
  const { t } = useTranslation()
  return <div className={styles.loading} role="status">
    <div className={styles.flow} aria-hidden="true">
      <span className={styles.track} />
      <span className={styles.mark}><Workflow size={25} strokeWidth={1.6} /></span>
      <span className={styles.track} />
    </div>
    <span>{t('desktopWorkflow.remote.loading')}</span>
  </div>
}
