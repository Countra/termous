import { Alert } from 'antd'
import { useTranslation } from 'react-i18next'
import type { McpApprovalOperation } from '#entities/mcp-access'
import { ApprovalPaths, ApprovalValue } from './ApprovalDetailFields'

export function EnvironmentApprovalRenderer({ operation }: { operation: McpApprovalOperation }) {
  const { t } = useTranslation()
  const env = operation.environment
  const key = 'settings.mcp.approval.environment'
  if (!env) return <Alert type="warning" showIcon title={t(`${key}.invalid`)} />
  const profiles = env.ssh_profile_ids.map(id => {
    const label = env.profile_names[id]
    const name = label ? `${label} · ${id}` : id
    if (env.add.includes(id)) return t(`${key}.link`, { name })
    if (env.remove.includes(id)) return t(`${key}.unlink`, { name })
    return name
  })
  return <>
    <ApprovalValue label={t(`${key}.action`)} value={t(`${key}.actions.${operation.action.replace(/\./g, '_')}`)} />
    <ApprovalValue label={t(`commandEnvironmentManager.${env.kind}`)} value={env.name} />
    <ApprovalValue label={t('commandEnvironmentManager.source')} value={t(`commandEnvironmentManager.sources.${env.source}`)} />
    {env.id && env.revision > 0 && <ApprovalValue label={t(`${key}.id`)} value={`${env.id} · v${env.revision}`} code />}
    {env.fields.length > 0 && <ApprovalValue label={t(`${key}.fields`)}
      value={env.fields.map(field => t(`${key}.field.${field}`)).join(' · ')} />}
    <ApprovalPaths label={t(`${key}.set`)} paths={env.env_set} focusable />
    <ApprovalPaths label={t(`${key}.unset`)} paths={env.env_unset} focusable />
    <ApprovalPaths label={t(`${key}.read`)} paths={[...env.names, ...(env.include_path_entries ? [t(`${key}.field.path_entries`)] : [])]} focusable />
    {profiles.length
      ? <ApprovalPaths label={t(`${key}.affected`, { count: profiles.length })} paths={profiles} focusable />
      : <ApprovalValue label={t('commandEnvironmentManager.binding')} value={t('commandEnvironmentManager.unbound')} />}
    {operation.action === 'values.read' && <Alert type="warning" showIcon title={t(`${key}.disclosure`)} />}
  </>
}
