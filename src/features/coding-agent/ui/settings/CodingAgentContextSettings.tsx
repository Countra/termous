import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentConnection, CodingAgentSettingsContext, CodingAgentUsage } from '#common/coding-agent'
import { CodingAgentTokenInput } from './CodingAgentTokenInput'
import styles from './CodingAgentSettingsForms.module.scss'

export function CodingAgentContextSettings({ connection, context, usage, window, limit, disabled, setWindow, setLimit }: {
  connection: CodingAgentConnection; context?: CodingAgentSettingsContext; usage?: CodingAgentUsage
  window: number | null; limit: number | null; disabled: boolean
  setWindow: (value: number | null) => void; setLimit: (value: number | null) => void
}) {
  const { t } = useTranslation(), id = useId()
  const tokens = (value?: number | null) => value == null ? t('codingAgent.nativeValueUnavailable') : `${value.toLocaleString()} tokens`
  // 查询可能包含本次启动覆盖，不承诺清空草稿后下次连接仍继承同一数值。
  const connected = connection.state === 'connected'
  return <>
    <div className={styles.panel}>
      <div className={styles['numeric-row']}>
        <div className={styles['field-heading']}><label htmlFor={`${id}-window`}>{t('codingAgent.contextWindow')}</label></div>
        <div className={styles['field-control']}><CodingAgentTokenInput id={`${id}-window`} kind="window" aria-label={t('codingAgent.contextWindow')} value={window} onChange={setWindow} disabled={disabled} />
          <small className={styles['native-value']}>{t('codingAgent.nativeConfiguredValue')}: {tokens(context?.context.window)}</small>
        </div>
      </div>
      <div className={styles['numeric-row']}>
        <div className={styles['field-heading']}><label htmlFor={`${id}-limit`}>{t('codingAgent.compactLimit')}</label></div>
        <div className={styles['field-control']}><CodingAgentTokenInput id={`${id}-limit`} kind="compact" aria-label={t('codingAgent.compactLimit')} value={limit} onChange={setLimit} disabled={disabled} />
          <small className={styles['native-value']}>{t('codingAgent.nativeConfiguredValue')}: {tokens(context?.context.compact_limit)}</small>
        </div>
      </div>
    </div>
    <section className={styles.section}>
      <h3>{t('codingAgent.settingsCurrentConnection')}</h3>
      <dl className={styles.readout}>
        <div><dt>{t('codingAgent.appliedWindow')}</dt><dd>{connected ? connection.context_config?.window == null ? t('codingAgent.noOverride') : tokens(connection.context_config.window) : t('codingAgent.disconnected')}</dd></div>
        <div><dt>{t('codingAgent.appliedLimit')}</dt><dd>{connected ? connection.context_config?.compact_limit == null ? t('codingAgent.noOverride') : tokens(connection.context_config.compact_limit) : t('codingAgent.disconnected')}</dd></div>
        <div><dt>{t('codingAgent.reportedWindow')}</dt><dd>{tokens(usage?.context_window)}</dd></div>
        <div><dt>{t('codingAgent.compactScope')}</dt><dd>{context?.compact_scope || t('codingAgent.nativeValueUnavailable')}</dd></div>
      </dl>
    </section>
  </>
}
