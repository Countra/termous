import { Alert, InputNumber } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentConnection, CodingAgentSettingsContext, CodingAgentUsage } from '#common/coding-agent'

export function CodingAgentContextSettings({ connection, context, usage, window, limit, valid, setWindow, setLimit }: {
  connection: CodingAgentConnection; context?: CodingAgentSettingsContext; usage?: CodingAgentUsage
  window: number | null; limit: number | null; valid: boolean
  setWindow: (value: number | null) => void; setLimit: (value: number | null) => void
}) {
  const { t } = useTranslation()
  const tokens = (value?: number | null) => value == null ? t('codingAgent.nativeValueUnavailable') : `${value.toLocaleString()} tokens`
  // 查询可能包含本次启动覆盖，不承诺清空草稿后下次连接仍继承同一数值。
  const connected = connection.state === 'connected'
  return <>
    <p>{t('codingAgent.contextSettingsHint')}</p>
    <label>{t('codingAgent.contextWindow')}<InputNumber aria-label={t('codingAgent.contextWindow')} value={window} onChange={setWindow} min={1} max={Number.MAX_SAFE_INTEGER} placeholder={t('codingAgent.inherit')} style={{ width: '100%' }} />
      <small>{t('codingAgent.nativeConfiguredValue')}: {tokens(context?.context.window)}</small>
    </label>
    <label>{t('codingAgent.compactLimit')}<InputNumber aria-label={t('codingAgent.compactLimit')} value={limit} onChange={setLimit} min={1} max={Number.MAX_SAFE_INTEGER} placeholder={t('codingAgent.inherit')} style={{ width: '100%' }} />
      <small>{t('codingAgent.nativeConfiguredValue')}: {tokens(context?.context.compact_limit)}</small>
    </label>
    <dl>
      <dt>{t('codingAgent.appliedWindow')}</dt><dd>{connected ? connection.context_config?.window == null ? t('codingAgent.noOverride') : tokens(connection.context_config.window) : t('codingAgent.disconnected')}</dd>
      <dt>{t('codingAgent.appliedLimit')}</dt><dd>{connected ? connection.context_config?.compact_limit == null ? t('codingAgent.noOverride') : tokens(connection.context_config.compact_limit) : t('codingAgent.disconnected')}</dd>
      <dt>{t('codingAgent.reportedWindow')}</dt><dd>{tokens(usage?.context_window)}</dd>
      <dt>{t('codingAgent.compactScope')}</dt><dd>{context?.compact_scope || t('codingAgent.nativeValueUnavailable')}</dd>
    </dl>
    <small>{t('codingAgent.nativeContextValuesHint')}</small>
    <small>{t('codingAgent.compactScopeHint')}</small>
    {!valid && <Alert type="error" title={t('codingAgent.contextInvalid')} />}
  </>
}
