import { Button } from 'antd'
import { CircleAlert, CodeXml } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import styles from './CodingAgentWorkspaceStartup.module.scss'

export function CodingAgentWorkspaceStartup({ error, retry }: { error?: string; retry: () => void }) {
  const { t } = useTranslation()
  return <div className={styles.root}>
    {error !== undefined ? <div className={styles.content}>
      <span className={styles.mark} aria-hidden="true"><CircleAlert size={20} /></span>
      <div className={styles.failure} role="alert">
        <p>{t('codingAgent.workspaceLoadFailed')}</p>
        {error && <small>{error}</small>}
      </div>
      <Button type="default" size="small" onClick={retry}>{t('codingAgent.retry')}</Button>
    </div> : <div className={`${styles.content} ${styles.loading}`} role="status">
      <span className={styles.mark} aria-hidden="true"><CodeXml size={22} /></span>
      <span className={styles.status}><span className={styles.indicator} aria-hidden="true" />{t('codingAgent.openingWorkspace')}</span>
    </div>}
  </div>
}
