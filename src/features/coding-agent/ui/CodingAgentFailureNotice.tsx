import { Alert } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentFailure } from '#common/coding-agent'
import { DisclosureSummary } from '#shared/ui'
import styles from './CodingAgent.module.scss'

export function CodingAgentFailureNotice({ failure, status }: { failure?: CodingAgentFailure; status?: string }) {
  const { t } = useTranslation()
  if (!failure && status !== 'systemError' && status !== 'failed') return null
  const title = t(failure?.will_retry ? 'codingAgent.nativeRetrying' : 'codingAgent.turnFailed')
  return <Alert
    className={styles['failure-notice']}
    type={failure?.will_retry ? 'warning' : 'error'}
    showIcon
    title={`${title}${failure?.http_status ? ` · HTTP ${failure.http_status}` : ''}`}
    description={<>
      <p>{failure?.message || t('codingAgent.failureUnknown')}</p>
      {failure?.http_status === 403 && <p>{t('codingAgent.providerForbidden')}</p>}
      {(failure?.details || failure?.code) && <details>
        <DisclosureSummary>{t('codingAgent.errorDetails')}</DisclosureSummary>
        {failure.code && <div>{failure.code}</div>}
        {failure.details && <p>{failure.details}</p>}
      </details>}
    </>}
  />
}
