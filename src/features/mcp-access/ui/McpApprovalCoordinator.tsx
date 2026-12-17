import { useEffect, useMemo, useRef, useState } from 'react'
import { App as AntdApp, Button, Checkbox, Modal } from 'antd'
import { ServerCog, ShieldCheck, ShieldX } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { modalSurfaceStyles, termousNotificationClassName } from '#shared/ui'
import { useMcpAccessRuntime } from '../runtime/mcpAccessContext'
import { environmentDecisionFeedback } from '../model/environmentDecision'
import { McpApprovalDetails } from './approval/McpApprovalDetails'
import { McpApprovalExpiry } from './approval/McpApprovalExpiry'
import styles from './McpApprovalCoordinator.module.scss'

interface McpApprovalCoordinatorProps {
  blocked?: boolean
  preferredApprovalId?: string
}

export function McpApprovalCoordinator({ blocked = false, preferredApprovalId }: McpApprovalCoordinatorProps) {
  const { t } = useTranslation()
  const { notification } = AntdApp.useApp()
  const { clients, approvals, mutationKey, decideApproval, reload, readFileReview } = useMcpAccessRuntime()
  const approval = blocked ? null : approvals.find((item) => item.id === preferredApprovalId) ?? approvals[0] ?? null
  const approvalId = approval?.id ?? ''
  const [rememberFor, setRememberFor] = useState('')
  const approvalClient = clients.find((client) => client.id === approval?.client_id)
  const localApproval = approval?.kind === 'local_tool'
  const canRemember = approval?.kind === 'external_tool' || localApproval && approval.operation.local?.remember_allowed === true
  const approvalClientName = localApproval ? t('localTools.title') : approval?.kind === 'external_tool' ? approval.operation.external?.source_name : approvalClient?.source === 'builtin_agent'
    ? t('settings.mcp.builtinAgentName')
    : approvalClient
      ? approval?.client_name || approval?.client_id || t('settings.mcp.unknownClient')
      : approval?.client_id || t('settings.mcp.unknownClient')
  const approvalClientMissing = Boolean(approval && !localApproval && approval.kind !== 'external_tool' && !approvalClient)
  const mutationBusy = Boolean(mutationKey)
  const approvalBusy = approval ? mutationKey === `approval:${approval.id}` : false
  const [now, setNow] = useState(() => Date.now())
  const expiryTimestamp = useMemo(
    () => approval?.expires_at ? Date.parse(approval.expires_at) : Number.NaN,
    [approval?.expires_at],
  )
  const remainingSeconds = Number.isFinite(expiryTimestamp)
    ? Math.max(0, Math.ceil((expiryTimestamp - now) / 1_000))
    : 0
  const expired = Boolean(approval) && remainingSeconds === 0
  const clientReconciledApprovalRef = useRef('')
  const expiryReconciledRef = useRef('')
  const preferredReconciledRef = useRef('')

  useEffect(() => {
    if (!preferredApprovalId || preferredReconciledRef.current === preferredApprovalId || approvals.some((item) => item.id === preferredApprovalId)) return
    // 系统消息可能先于审批订阅恢复；只对账一次，避免点击后暂时没有对应审批窗口。
    preferredReconciledRef.current = preferredApprovalId
    void reload().catch(() => undefined)
  }, [approvals, preferredApprovalId, reload])

  useEffect(() => {
    if (!approvalId || !approvalClientMissing || clientReconciledApprovalRef.current === approvalId) return
    // 审批事件可能早于客户端目录到达；先对账来源，避免展示持久化技术名称。
    clientReconciledApprovalRef.current = approvalId
    void reload().catch(() => undefined)
  }, [approvalClientMissing, approvalId, reload])

  useEffect(() => {
    if (!approvalId) return undefined
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(timer)
  }, [approvalId])

  useEffect(() => {
    if (!approval || !expired || expiryReconciledRef.current === approval.id) return
    expiryReconciledRef.current = approval.id
    void reload().catch(() => undefined)
  }, [approval, expired, reload])

  const decide = (decision: 'approve' | 'reject') => {
    if (!approval || expired) return
    if (decision === 'approve' && approval.kind === 'environment' && !approval.operation.environment) return
    const pending = approval.kind === 'environment'
      ? decideApproval(approval.id, decision, false, approval.revision)
      : decideApproval(approval.id, decision, decision === 'approve' && canRemember && rememberFor === approval.id)
    void pending.then(result => {
      if (approval.kind !== 'environment') return
      const feedback = environmentDecisionFeedback(approval, result)
      notification[feedback.type]({ title: t(feedback.title), duration: 4, className: termousNotificationClassName })
    }).catch(() => notification.error({
      title: t(approval.kind === 'environment' ? 'settings.mcp.approval.environment.unknown' : 'settings.mcp.operationFailed'),
      duration: 4,
      className: termousNotificationClassName,
    }))
  }

  return (
    <Modal
      open={Boolean(approval)}
      centered
      width={localApproval && approval.operation.local?.tool !== 'termous.local.commands.execute' ? 880 : 620}
      zIndex={3900}
      title={(
        <header className={styles.header}>
          <span className={styles.icon} aria-hidden="true">
            <ShieldCheck size={23} />
          </span>
          <div>
            <h2>{t('settings.mcp.approval.title')}</h2>
            <p>{t(localApproval ? 'localTools.approvalDescription' : approvalClient?.source === 'builtin_agent' ? 'settings.mcp.approval.descriptionAgent' : 'settings.mcp.approval.description')}</p>
          </div>
        </header>
      )}
      footer={null}
      closable={false}
      keyboard={false}
      mask={{ closable: false }}
      destroyOnHidden
      rootClassName={`${modalSurfaceStyles.root} ${styles['approval-modal-root']}`}
      className={styles['approval-modal']}
      classNames={{ container: styles['modal-container'], header: styles['modal-header'], body: styles['modal-body'] }}
    >
      {approval ? (
        <section className={styles.dialog}>
          <div className={styles.content}>
            <div className={styles.client}>
              <ServerCog size={17} aria-hidden="true" />
              <span>{t('settings.mcp.approval.client')}</span>
              <strong>{approvalClientName}{approval.kind === 'environment' && approval.agent_session_id &&
                <> · <bdi>{approval.agent_session_id}</bdi></>}</strong>
            </div>

            <McpApprovalDetails key={approval.id} approval={approval} readFileReview={readFileReview} />
            {canRemember && <Checkbox checked={rememberFor===approval.id} disabled={mutationBusy || expired}
              onChange={event => setRememberFor(event.target.checked ? approval.id : '')}>{t(localApproval ? 'localTools.rememberCommand' : 'extensions.rememberSession')}</Checkbox>}
          </div>

          <footer className={styles.footer}>
            <McpApprovalExpiry expired={expired} remainingSeconds={remainingSeconds} />
            <div className={styles.actions}>
              <Button
                danger
                icon={<ShieldX size={16} aria-hidden="true" />}
                disabled={mutationBusy || expired}
                onClick={() => decide('reject')}
              >
                {t('settings.mcp.approval.reject')}
              </Button>
              <Button
                type="primary"
                icon={<ShieldCheck size={16} aria-hidden="true" />}
                loading={approvalBusy}
                disabled={mutationBusy || expired || approval.kind === 'environment' && !approval.operation.environment}
                onClick={() => decide('approve')}
              >
                {t('settings.mcp.approval.allowOnce')}
              </Button>
            </div>
          </footer>
        </section>
      ) : null}
    </Modal>
  )
}
