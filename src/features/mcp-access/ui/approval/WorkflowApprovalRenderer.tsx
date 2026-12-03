import { WorkflowExchangeApprovalRenderer } from './WorkflowExchangeApprovalRenderer'
import { Workflow } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { McpApprovalOperation } from '#entities/mcp-access'
import { ApprovalValue } from './ApprovalDetailFields'
import { ApprovalNotice } from './ApprovalNotice'
import { DesktopApprovalTarget } from './DesktopApprovalTarget'
import styles from './ApprovalDetails.module.scss'

export function WorkflowApprovalRenderer({ operation }: { operation: McpApprovalOperation }) {
  const { t } = useTranslation()
  if (['import', 'export', 'export_template'].includes(operation.action)) return <WorkflowExchangeApprovalRenderer operation={operation} />
  const running = operation.action === 'run'
  const host = operation.resource_kind === 'host_desktop'
  const mixed = operation.mode === 'mixed_desktop'
  const windowMode = operation.mode === 'window_read' || operation.mode === 'window_write'
  const hostRunHint = operation.host_source?.kind === 'window' ? 'desktopWorkflow.approval.hostWindowRunHint'
    : operation.host_source?.kind === 'screen' ? 'desktopWorkflow.approval.hostRunHint' : 'desktopWorkflow.approval.hostTargetRunHint'
  const items = [
    { key: 'script', label: t('desktopWorkflow.scriptName'), children: running ? operation.target_resource_name : operation.resource_name },
    { key: 'version', label: t('desktopWorkflow.approval.version'), children: `v${operation.script_version}` },
  ]
  return <>
    <section className={styles.operation}>
      <div className={styles['operation-title']}><Workflow size={16} aria-hidden="true" /><strong>{t('desktopWorkflow.workflow')}</strong></div>
      {items.map(item => <ApprovalValue key={item.key} label={item.label} value={item.children || '—'} />)}
      {running && (mixed || !operation.workflow_windows) && <DesktopApprovalTarget operation={operation} />}
      {running && operation.workflow_windows?.map((window, index) =>
        <ApprovalValue key={window.scope_id}
          label={window.scope_name || t('desktopWorkflow.windows.groupNumber', { count: index + 1 })}
          value={`${window.title || t(mixed && window.title_match === 'any' ? 'desktopWorkflow.windows.anyRuntimeTitle' : 'desktopWorkflow.elements.untitledWindow')} · ${t(window.mode === 'window_write' || window.mode === 'window_control' ? 'desktopWorkflow.windows.readWrite' : 'desktopWorkflow.windows.readOnly')}${window.title_match ? ` · ${t(`desktopWorkflow.windows.modes.${window.title_match}`, { defaultValue: window.title_match })}` : ''}`} />)}
      {(running ? [
        { key: 'steps', label: t('desktopWorkflow.steps'), children: String(operation.item_count ?? 0) },
        { key: 'lifecycle', label: t(host ? 'desktopWorkflow.approval.bindingEnd' : 'desktopWorkflow.approval.connectionEnd'), children: t(`desktopWorkflow.approval.${operation.lifecycle}`) },
        ...(!windowMode && !mixed ? [{ key: 'duration', label: t('remoteDesktop.automation.duration'), children: t('remoteDesktop.automation.limits') }] : []),
      ] : []).map((item) => <ApprovalValue key={item.key} label={item.label} value={item.children || '—'} />)}
    </section>
    <ApprovalNotice warning={!running || operation.mode === 'takeover'}
      title={t(running ? operation.mode === 'takeover' ? 'desktopWorkflow.approval.takeover' : 'desktopWorkflow.approval.run' : 'desktopWorkflow.deleteScript')}
      description={t(running ? mixed ? 'desktopWorkflow.windows.mixedConsent' : windowMode ? operation.mode === 'window_write' ? 'desktopWorkflow.elements.runWrite' : 'desktopWorkflow.elements.runRead'
        : host ? hostRunHint : 'desktopWorkflow.approval.runHint' : 'desktopWorkflow.deleteHint')} />
  </>
}
