import { useTranslation } from 'react-i18next'
import type { CodingAgentItem } from '#common/coding-agent'
import { CodingAgentMarkdown } from '../timeline/CodingAgentMarkdown'
import { CodingAgentCopyButton } from '../timeline/CodingAgentCopyButton'
import type { CodingAgentMessageContext } from '../timeline/messageContext'
import timelineStyles from '../timeline/CodingAgentTimeline.module.scss'
import styles from './CodingAgentSessionSummary.module.scss'

export function CodingAgentPlanPage({ plan, ...context }: CodingAgentMessageContext & { plan: CodingAgentItem }) {
  const { t } = useTranslation()
  return <article className={styles['plan-page']} tabIndex={0} data-session-sidebar-initial-focus="">
    <div className={styles['plan-document']}>
      <div className={styles['plan-actions']}>
        <CodingAgentCopyButton text={plan.text} label={t('codingAgent.copy')} />
      </div>
      <div className={timelineStyles.markdown}><CodingAgentMarkdown {...context} item={plan} text={plan.text} /></div>
      {plan.truncated && <p className={styles.note}>{t('codingAgent.trimmed')}</p>}
    </div>
  </article>
}
