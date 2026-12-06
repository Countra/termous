import { CircleAlert, WifiOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentFailure } from '#common/coding-agent'
import { CodingAgentDisclosure } from './CodingAgentDisclosure'
import styles from './CodingAgentActivity.module.scss'

export function CodingAgentTurnFailure({ failure, onExpand }: {
  failure?: CodingAgentFailure
  onExpand?: (expanded: boolean) => void
}) {
  const { t } = useTranslation()
  const retrying = failure?.will_retry === true
  // 原生没有单独的重连计数字段，只识别完整的进度文案。
  const progress = /^Reconnecting(?:\.{3}|…)?\s+(\d+\/\d+)$/i.exec(failure?.message.trim() ?? '')?.[1]
  const title = retrying
    ? progress ? t('codingAgent.nativeReconnecting', { attempt: progress }) : t('codingAgent.nativeRetrying')
    : t('codingAgent.turnFailed')
  const http = failure?.http_status ? `HTTP ${failure.http_status}` : undefined
  const message = progress ? undefined : failure?.message
  const detail = failure?.details !== failure?.message ? failure?.details : undefined
  const reason = failure?.code === 'contextWindowExceeded' ? 'context'
    : failure?.code === 'usageLimitExceeded' ? 'usage'
    : failure?.http_status === 401 || failure?.code === 'unauthorized' ? 'authentication'
    : failure?.http_status === 429 ? 'limited'
    : failure?.http_status === 403 ? 'forbidden' : undefined
  const cause = reason ? t(`codingAgent.diagnostic.turn.${reason}`) : message || detail || t('codingAgent.failureUnknown')
  const Icon = retrying ? WifiOff : CircleAlert
  return <CodingAgentDisclosure
    className={styles.recovery}
    detailClass={styles['recovery-detail']}
    anchor={JSON.stringify(['failure', failure?.turn_id ?? ''])}
    onExpand={onExpand}
    label={<><Icon size={14} aria-hidden="true" /><span aria-live="polite">{title}{http && ` · ${http}`}</span></>}
  >
    <p>{cause}</p>
    {message && message !== cause && <p>{message}</p>}
    {detail && detail !== cause && <p>{detail}</p>}
    {failure?.code && <small>{failure.code}</small>}
    {failure?.http_status === 403 && <p>{t('codingAgent.providerForbidden')}</p>}
  </CodingAgentDisclosure>
}
