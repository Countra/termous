import { useTranslation } from 'react-i18next'
import type { McpApprovalOperation } from '#entities/mcp-access'
import { ApprovalValue } from './ApprovalDetailFields'

export function MountApprovalRenderer({ operation }: { operation: McpApprovalOperation }) {
  const { t } = useTranslation()
  const source = operation.target_resource_name || operation.target_resource_id

  return <>
    <ApprovalValue label={t('settings.mcp.approval.mount.action')} value={t(`settings.mcp.approval.mount.actions.${operation.action}`)} />
    {operation.resource_name && <ApprovalValue label={t('mounts.configuration')} value={operation.resource_name} />}
    {source && <ApprovalValue label={t('mounts.source')} value={source} />}
    {operation.remote_paths?.map((path, index, paths) => <ApprovalValue key={index} label={t(paths.length > 1 && index === 0 ? 'mounts.previousDirectory' : 'mounts.sourceDirectory')} value={path} code />)}
    {operation.local_target && <ApprovalValue label={t('settings.mcp.approval.mount.location')} value={operation.local_target} code />}
    <ApprovalValue label={t('settings.mcp.approval.mount.mode')} value={t(operation.mode === 'read_only' ? 'mounts.readOnly' : 'mounts.readWrite')} />
    {operation.enabled !== undefined && <ApprovalValue label={t('mounts.autoStartBadge')} value={t(operation.enabled ? 'settings.mcp.approval.mount.enabled' : 'settings.mcp.approval.mount.disabled')} />}
  </>
}
