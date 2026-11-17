import { Button, Popover } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentUsage } from '#common/coding-agent'
import { codingAgentContextUsage, formatContextTokens } from '../model/contextUsage'
import styles from './CodingAgentControls.module.scss'

export function CodingAgentContextUsage({ usage, compacting }: { usage?: CodingAgentUsage; compacting?: boolean }) {
  const { t } = useTranslation()
  const value = codingAgentContextUsage(usage)
  const label = value ? t('codingAgent.contextUsed', { percent: value.percent }) : t('codingAgent.contextUnknown')
  return <Popover trigger={['hover', 'focus', 'click']} placement="top" content={<div className={styles['context-details']}>
    <span>{t('codingAgent.contextWindow')}</span><strong>{label}</strong>
    {value && <span title={`${value.used.toLocaleString()} / ${value.capacity.toLocaleString()} tokens`}>{formatContextTokens(value.used)} / {formatContextTokens(value.capacity)} tokens</span>}
    {compacting && <small>{t('codingAgent.compacting')}</small>}
    {value && <small>{t('codingAgent.contextStatistics')}</small>}
  </div>}>
    <Button type="text" className={styles['context-button']} aria-label={`${t('codingAgent.contextWindow')} · ${label}`}>
      <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" className={styles.ring} data-unknown={!value} data-busy={!!compacting}>
        <circle cx="10" cy="10" r="7" className={styles['ring-track']} />
        <circle cx="10" cy="10" r="7" pathLength="100" strokeDasharray={`${(value?.ratio ?? 0.22) * 100} 100`} className={styles['ring-value']} />
      </svg>
    </Button>
  </Popover>
}
