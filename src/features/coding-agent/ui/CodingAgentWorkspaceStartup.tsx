import { Button } from 'antd'
import { CircleAlert, CodeXml } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { FeedbackMessage } from '#shared/ui'
import styles from './CodingAgentWorkspaceStartup.module.scss'

export function CodingAgentWorkspaceStartup({ error, retry }: { error?: string; retry: () => void }) {
  const { t } = useTranslation()
  return <div className={styles.root}>
    {error && <FeedbackMessage type="error" title={t('codingAgent.diagnostic.operations.snapshot')} description={error} />}
    {error !== undefined ? <div className={styles.content}>
      <span className={styles.mark} aria-hidden="true"><CircleAlert size={20} /></span>
      <p className={styles.failure}>{t('codingAgent.workspaceLoadFailed')}</p>
      <Button type="default" size="small" onClick={retry}>{t('codingAgent.retry')}</Button>
    </div> : <div className={`${styles.content} ${styles.loading}`} role="status">
      <span className={styles.mark} aria-hidden="true"><CodeXml size={22} /></span>
      <span className={styles.status}><span className={styles.indicator} aria-hidden="true" />{t('codingAgent.openingWorkspace')}</span>
    </div>}
  </div>
}
