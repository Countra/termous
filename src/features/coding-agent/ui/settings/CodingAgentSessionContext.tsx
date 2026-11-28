import { useTranslation } from 'react-i18next'
import type { CodingAgentSettingsContext, CodingAgentUsage } from '#common/coding-agent'
import { codingAgentContextUsage, formatCodingAgentTokens } from '../../model/contextUsage'
import styles from './CodingAgentSettingsForms.module.scss'

export function CodingAgentSessionContext({ usage, workspaceConfig }: {
  usage?: CodingAgentUsage
  workspaceConfig?: Pick<CodingAgentSettingsContext, 'context' | 'compact_scope'>
}) {
  const { t } = useTranslation()
  const configured = workspaceConfig?.context
  const scope = workspaceConfig?.compact_scope
  const used = usage?.last?.total_tokens
  const window = usage?.context_window
  const reportedWindow = window != null && window > 0 ? window : undefined
  const utilization = codingAgentContextUsage(usage)
  const tokens = (value: number) => `${value.toLocaleString()} tokens`
  const unavailable = t('codingAgent.nativeValueUnavailable')

  return <>
    <h2>{t('codingAgent.contextSettings')}</h2>
    <div className={styles.panel}>
      <dl className={styles.readout}>
        <div><dt>{t('codingAgent.sessionContextUsed')}</dt><dd title={used != null && used >= 1_000 ? tokens(used) : undefined}>
          {used == null ? unavailable : `${formatCodingAgentTokens(used)} tokens`}
        </dd></div>
        <div><dt>{t('codingAgent.reportedWindow')}</dt><dd title={reportedWindow != null && reportedWindow >= 1_000 ? tokens(reportedWindow) : undefined}>
          {reportedWindow == null ? unavailable : `${formatCodingAgentTokens(reportedWindow)} tokens`}
        </dd></div>
        {utilization && <div><dt>{t('codingAgent.sessionContextUtilization')}</dt><dd>{utilization.percent}%</dd></div>}
      </dl>
    </div>
    {(configured?.window != null || configured?.compact_limit != null || scope) && <section className={styles.section}>
      <h3>{t('codingAgent.workspaceContextConfig')}</h3>
      <div className={styles.panel}>
        <dl className={styles.readout}>
          {configured?.window != null && <div><dt>{t('codingAgent.contextWindow')}</dt><dd>{tokens(configured.window)}</dd></div>}
          {configured?.compact_limit != null && <div><dt>{t('codingAgent.compactLimit')}</dt><dd>{tokens(configured.compact_limit)}</dd></div>}
          {scope && <div><dt>{t('codingAgent.compactScope')}</dt><dd>{t(`codingAgent.compactScopeValues.${scope}`, { defaultValue: scope })}</dd></div>}
        </dl>
      </div>
    </section>}
  </>
}
