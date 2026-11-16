import { useTranslation } from 'react-i18next'
import type { CodingAgentExecutionSettings, CodingAgentModel, CodingAgentOptions } from '#common/coding-agent'
import { SelectControl } from '#shared/ui'
import { displayExecutionOptions } from '../model/executionOptions'
import styles from './CodingAgent.module.scss'

interface Props {
  settings: CodingAgentExecutionSettings
  overrides: CodingAgentOptions
  models: CodingAgentModel[]
  planAvailable: boolean
  update: (update: (options: CodingAgentOptions) => CodingAgentOptions) => void
}

// 目录外的原生值仍可见，但不冒充可选择的能力，也不转换成新的执行参数。
function withCurrent(options: { value: string; label: string; disabled?: boolean }[], current?: string) {
  return current && !options.some((option) => option.value === current) ? [...options, { value: current, label: current, disabled: true }] : options
}

export function CodingAgentExecutionOptions({ settings, overrides, models, planAvailable, update }: Props) {
  const { t } = useTranslation()
  const displayed = displayExecutionOptions(settings, overrides)
  const selectedModel = models.find((model) => model.id === displayed.model)
  const inherited = t('codingAgent.inherit')
  return <div className={styles.options}>
    <SelectControl aria-label={t('codingAgent.model')} placeholder={inherited} value={displayed.model} allowClear={overrides.model !== undefined}
      onChange={(value) => update((options) => ({ ...options, model: value, effort: value && value !== settings.model ? models.find((model) => model.id === value)?.default_effort || undefined : undefined }))}
      options={withCurrent(models.map((model) => ({ value: model.id, label: model.name || model.id })), displayed.model)} />
    <SelectControl aria-label={t('codingAgent.effort')} placeholder={inherited} value={displayed.effort || undefined} allowClear={overrides.effort !== undefined} disabled={!selectedModel && overrides.effort === undefined}
      onChange={(value) => update((options) => ({ ...options, effort: value }))}
      options={withCurrent(selectedModel?.efforts.map((effort) => ({ value: effort, label: effort })) ?? [], displayed.effort)} />
    <SelectControl aria-label={t('codingAgent.mode')} placeholder={inherited} value={displayed.mode} allowClear={overrides.mode !== undefined} disabled={!displayed.model && overrides.mode === undefined}
      onChange={(value) => update((options) => ({ ...options, mode: value }))}
      options={withCurrent([{ value: 'default', label: t('codingAgent.default'), disabled: !displayed.model }, { value: 'plan', label: 'Plan', disabled: !displayed.model || !planAvailable }], displayed.mode)} />
    <SelectControl aria-label={t('codingAgent.sandbox')} placeholder={inherited} value={displayed.sandbox} allowClear={overrides.sandbox !== undefined}
      onChange={(value) => update((options) => ({ ...options, sandbox: value }))}
      options={withCurrent([{ value: 'read-only', label: t('codingAgent.readOnly') }, { value: 'workspace-write', label: t('codingAgent.workspaceWrite') }, { value: 'danger-full-access', label: t('codingAgent.fullAccess') }, { value: 'external-sandbox', label: t('codingAgent.externalSandbox'), disabled: true }, { value: 'custom', label: t('codingAgent.nativeCustom'), disabled: true }], displayed.sandbox)} />
    <SelectControl aria-label={t('codingAgent.approval')} placeholder={inherited} value={displayed.approval} allowClear={overrides.approval !== undefined}
      onChange={(value) => update((options) => ({ ...options, approval: value }))}
      options={withCurrent([{ value: 'on-request', label: t('codingAgent.onRequest') }, { value: 'untrusted', label: t('codingAgent.untrusted') }, { value: 'never', label: t('codingAgent.never') }, { value: 'on-failure', label: t('codingAgent.onFailure'), disabled: true }, { value: 'custom', label: t('codingAgent.nativeCustom'), disabled: true }], displayed.approval)} />
  </div>
}
