import { Monitor } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { elementActionKinds } from '#common/contracts'
import type { McpApprovalOperation } from '#entities/mcp-access'
import { ApprovalValue } from './ApprovalDetailFields'
import { ApprovalNotice } from './ApprovalNotice'
import { DesktopApprovalTarget } from './DesktopApprovalTarget'
import styles from './ApprovalDetails.module.scss'

const hostApprovalCopy = {
  window: {
    title: 'hostDesktop.windowApprovalTitle', allow: 'hostDesktop.windowControlApproval',
    takeover: 'hostDesktop.windowTakeoverApproval', hint: 'hostDesktop.windowControlHint',
  },
  screen: {
    title: 'hostDesktop.approvalTitle', allow: 'hostDesktop.controlApproval',
    takeover: 'remoteDesktop.automation.takeoverApproval', hint: 'hostDesktop.controlHint',
  },
  unknown: {
    title: 'hostDesktop.targetApprovalTitle', allow: 'hostDesktop.targetControlApproval',
    takeover: 'hostDesktop.targetTakeoverApproval', hint: 'hostDesktop.targetControlHint',
  },
} as const

export function DesktopApprovalRenderer({ operation }: { operation: McpApprovalOperation }) {
  const { t } = useTranslation()
  const elementAction = elementActionKinds.find(kind => operation.action === `elements.${kind}`)
  if (elementAction) return <section className={styles.operation}>
    <div className={styles['operation-title']}><Monitor size={16} aria-hidden="true" /><strong>{t('desktopWorkflow.elements.approvalTitle')}</strong></div>
    <DesktopApprovalTarget operation={operation} />
    <ApprovalValue label={t('desktopWorkflow.elements.approvalControl')} value={operation.target_resource_name || '—'} />
    <ApprovalValue label={t('desktopWorkflow.elements.action')} value={t(`desktopWorkflow.elements.actions.${elementAction}`)} />
  </section>
  const takeover = operation.mode === 'takeover'
  const hostCopy = operation.resource_kind === 'host_desktop'
    ? hostApprovalCopy[operation.host_source?.kind ?? 'unknown'] : undefined
  const title = hostCopy?.title ?? 'remoteDesktop.automation.approvalTitle'
  const notice = takeover ? hostCopy?.takeover ?? 'remoteDesktop.automation.takeoverApproval'
    : hostCopy?.allow ?? 'remoteDesktop.automation.controlApproval'
  const description = [
    takeover && operation.resource_kind === 'vnc' ? t('remoteDesktop.automation.takeoverVncHint') : '',
    t(hostCopy?.hint ?? 'remoteDesktop.automation.shares'),
  ].filter(Boolean).join(' ')
  return <>
    <section className={styles.operation}>
      <div className={styles['operation-title']}><Monitor size={16} aria-hidden="true" /><strong>{t(title)}</strong></div>
      <DesktopApprovalTarget operation={operation} />
      <ApprovalValue label={t('remoteDesktop.automation.duration')} value={t('remoteDesktop.automation.limits')} />
    </section>
    <ApprovalNotice warning={takeover} title={t(notice)} description={description} />
  </>
}
