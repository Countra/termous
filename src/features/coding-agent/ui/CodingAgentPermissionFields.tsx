import { useTranslation } from 'react-i18next'
import type { CodingAgentNativePermissionDefaults, CodingAgentOptions, CodingAgentSettingsContext } from '#common/coding-agent'
import { SelectControl } from '#shared/ui'

export function CodingAgentPermissionFields({ value, context, native, scope, disabled, fullAccessEnabled = true, change }: { value: CodingAgentOptions; context?: CodingAgentSettingsContext; native?: CodingAgentNativePermissionDefaults & { profile?: string }; scope: 'session' | 'defaults'; disabled: boolean; fullAccessEnabled?: boolean; change: (value: CodingAgentOptions) => void }) {
  const { t } = useTranslation()
  const policyLabel = (value: string) => t(`codingAgent.policy_${value}`, { defaultValue: value })
  const permissionLabels: Record<string, string> = { ':read-only': 'readOnly', 'read-only': 'readOnly', ':workspace': 'workspaceWrite', 'workspace-write': 'workspaceWrite', ':danger-full-access': 'fullAccess', 'danger-full-access': 'fullAccess' }
  const permissionLabel = (value: string) => permissionLabels[value] ? t(`codingAgent.${permissionLabels[value]}`) : value
  const reviewerLabel = (value: string) => t(`codingAgent.reviewer_${value}`, { defaultValue: value })
  const describe = (value: string | undefined, label: (value: string) => string) => {
    if (!value) return t('codingAgent.nativeValueUnavailable')
    const translated = label(value)
    return translated === value ? value : `${translated} (${value})`
  }
  const permission = describe(native?.profile || native?.sandbox, permissionLabel)
  const approval = describe(native?.approval, policyLabel), reviewer = describe(native?.reviewer, reviewerLabel)
  const placeholder = (value: string) => t(scope === 'session' ? 'codingAgent.keepCurrentValue' : 'codingAgent.inheritValue', { value })
  const sourceLabel = t(scope === 'session' ? 'codingAgent.confirmedNativeValue' : 'codingAgent.nativeConfiguredValue')
  const reviewerInactive = (value.approval ?? native?.approval) === 'never'
  return <>
    <label>{t('codingAgent.sandbox')}<SelectControl aria-label={t('codingAgent.sandbox')} value={value.permissions ?? value.sandbox} placeholder={placeholder(permission)} allowClear disabled={disabled || !context}
      options={context?.permissions.map((choice) => ({ value: choice.id, label: permissionLabels[choice.id] ? t(`codingAgent.${permissionLabels[choice.id]}`) : choice.description || choice.id, title: choice.description, disabled: !choice.allowed || !fullAccessEnabled && [':danger-full-access', 'danger-full-access'].includes(choice.id) })) ?? []}
      onChange={(id) => change({ ...value, sandbox: undefined, permissions: undefined, ...(context?.permissions.find((choice) => choice.id === id)?.options ?? {}) })} /><small>{t('codingAgent.accessBoundaryHint')}</small><small>{sourceLabel}: {permission}</small></label>
    <label>{t('codingAgent.approval')}<SelectControl aria-label={t('codingAgent.approval')} value={value.approval} placeholder={placeholder(approval)} allowClear disabled={disabled || !context}
      options={context?.approval_policies.map((id) => ({ value: id, label: policyLabel(id) })) ?? []} onChange={(approval) => change({ ...value, approval })} /><small>{t('codingAgent.approvalPolicyHint')}</small><small>{sourceLabel}: {approval}</small></label>
    <label>{t('codingAgent.reviewer')}<SelectControl aria-label={t('codingAgent.reviewer')} value={value.reviewer} placeholder={placeholder(reviewer)} allowClear disabled={disabled || !context || reviewerInactive}
      options={context?.reviewers.map((id) => ({ value: id, label: reviewerLabel(id) })) ?? []} onChange={(reviewer) => change({ ...value, reviewer })} /><small>{t(reviewerInactive ? 'codingAgent.reviewerInactiveHint' : 'codingAgent.reviewerRoleHint')}</small><small>{sourceLabel}: {reviewer}</small></label>
  </>
}
