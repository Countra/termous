import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentConnection, CodingAgentSettingsContext } from '#common/coding-agent'
import { DisclosureSummary } from '#shared/ui'
import { CodingAgentTokenInput } from './CodingAgentTokenInput'
import styles from './CodingAgentSettingsForms.module.scss'

export function CodingAgentContextSettings({ connection, context, window, limit, disabled, setWindow, setLimit }: {
  connection: CodingAgentConnection; context?: CodingAgentSettingsContext
  window: number | null; limit: number | null; disabled: boolean
  setWindow: (value: number | null) => void; setLimit: (value: number | null) => void
}) {
  const { t } = useTranslation(), id = useId()
  const tokens = (value: number) => `${value.toLocaleString()} tokens`
  const nativeWindow = context?.context.window
  const nativeLimit = context?.context.compact_limit
  // 查询可能包含本次启动覆盖，不承诺清空草稿后下次连接仍继承同一数值。
  const connected = connection.state === 'connected'
  return <section className={styles.section}>
    <p className={styles.hint}>{t('codingAgent.contextSettingsHint')}</p>
    <div className={styles.panel}>
      <div className={styles['numeric-row']}>
        <div className={styles['field-heading']}><label htmlFor={`${id}-window`}>{t('codingAgent.contextWindow')}</label></div>
        <div className={styles['field-control']}><CodingAgentTokenInput id={`${id}-window`} kind="window" aria-label={t('codingAgent.contextWindow')} value={window} onChange={setWindow} disabled={disabled} />
          {nativeWindow != null && <small className={styles['native-value']}>{t('codingAgent.nativeConfiguredValue')}: {tokens(nativeWindow)}</small>}
        </div>
      </div>
      <div className={styles['numeric-row']}>
        <div className={styles['field-heading']}><label htmlFor={`${id}-limit`}>{t('codingAgent.compactLimit')}</label></div>
        <div className={styles['field-control']}><CodingAgentTokenInput id={`${id}-limit`} kind="compact" aria-label={t('codingAgent.compactLimit')} value={limit} onChange={setLimit} disabled={disabled} />
          {nativeLimit != null && <small className={styles['native-value']}>{t('codingAgent.nativeConfiguredValue')}: {tokens(nativeLimit)}</small>}
          {context?.compact_scope && <small className={styles['native-value']}>{t('codingAgent.compactScope')}: {t(`codingAgent.compactScopeValues.${context.compact_scope}`, { defaultValue: context.compact_scope })}</small>}
        </div>
      </div>
    </div>
    {connected && <details className={styles.advanced}>
      <DisclosureSummary>{t('codingAgent.settingsCurrentConnection')}</DisclosureSummary>
      <dl className={styles.readout}>
        <div><dt>{t('codingAgent.appliedWindow')}</dt><dd>{connection.context_config?.window == null ? t('codingAgent.noOverride') : tokens(connection.context_config.window)}</dd></div>
        <div><dt>{t('codingAgent.appliedLimit')}</dt><dd>{connection.context_config?.compact_limit == null ? t('codingAgent.noOverride') : tokens(connection.context_config.compact_limit)}</dd></div>
      </dl>
    </details>}
  </section>
}
