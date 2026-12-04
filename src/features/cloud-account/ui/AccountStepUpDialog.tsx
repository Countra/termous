import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Button, Form, Modal, Spin } from 'antd'
import { CircleAlert, KeyRound, ShieldCheck, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CloudMFAProof, CloudMFAStatus } from '#common/contracts'
import { cloudDeadlineRemaining, isCloudMFAUncertainError, type CloudGateway } from '#entities/cloud'
import { modalSurfaceStyles } from '#shared/ui'
import { useCloudOperationFeedback } from '../model/useCloudOperationFeedback'
import { buildCloudStepUpProof } from '../model/stepUpProof'
import { useCloudDeadline } from '../model/useCloudDeadline'
import { AccountOperationError } from './AccountOperationError'
import { AccountStepUpFields } from './AccountStepUpFields'
import styles from './AccountStepUpDialog.module.scss'

interface Props {
  api: CloudGateway
  generation: string
  mfa?: CloudMFAStatus
  loading?: boolean
  unavailable: boolean
  busy: boolean
  title: string
  description: string
  danger?: boolean
  confirmation?: { icon: ReactNode; subject: ReactNode; label: string; verifyLabel: string }
  run: <T>(action: () => Promise<T>) => Promise<T | undefined>
  action: () => Promise<void>
  accept: (value: CloudMFAStatus) => void
  reload: () => Promise<CloudMFAStatus | undefined>
  onUncertain: () => void
  onClose: () => void
}

export function AccountStepUpDialog({
  api, generation, mfa, loading = false, unavailable, busy, title, description, danger, confirmation, run, action, accept, reload, onUncertain, onClose,
}: Props) {
  const { t } = useTranslation()
  const [form] = Form.useForm<CloudMFAProof>()
  const formId = useId()
  const feedback = useCloudOperationFeedback(api, generation, run)
  const policy = useRef({ enabled: mfa?.enabled, revision: mfa?.revision })
  useEffect(() => { policy.current = { enabled: mfa?.enabled, revision: mfa?.revision } }, [mfa?.enabled, mfa?.revision])
  const disabled = busy || feedback.working
  const ready = !loading && !unavailable && !!mfa
  const { expired } = useCloudDeadline(mfa, mfa?.verified_until)
  const verified = Boolean(mfa?.verified_until && !expired)
  const confirmLabel = (verified ? confirmation?.label : confirmation?.verifyLabel) ?? t('cloud.mfa.continue')
  const cancel = () => { if (!disabled) onClose() }

  return <Modal open centered width={460} className={styles.dialog} rootClassName={modalSurfaceStyles.root}
    classNames={{ container: styles.container, header: styles.header, body: styles.body, footer: styles.footer, close: styles.close }}
    title={<h2 className={styles.heading}>
      <span className={styles.glyph} data-danger={danger || undefined} aria-hidden="true">{confirmation?.icon ?? <KeyRound size={18} />}</span>
      {title}
    </h2>}
    destroyOnHidden closable={disabled ? false : { 'aria-label': t('app.close') }} closeIcon={<X size={17} aria-hidden="true" />}
    mask={{ closable: !disabled }} keyboard={!disabled} onCancel={cancel}
    footer={<div className={styles.actions}>
      <Button type="text" disabled={disabled} onClick={cancel}>{t('app.cancel')}</Button>
      <Button type="primary" danger={danger} htmlType="submit" form={formId} loading={feedback.working} disabled={disabled || !ready}>{confirmLabel}</Button>
    </div>}>
    {confirmation?.subject}
    <p className={styles.description}>{description}</p>
    <AccountOperationError code={feedback.errorCode} />
    <Form name={formId} className={styles.form} form={form} clearOnDestroy layout="vertical" requiredMark={false} aria-busy={loading || disabled} onFinish={values => void feedback.perform(async current => {
      if (!ready || !mfa || busy) return
      const startedPolicy = policy.current
      const currentPolicy = () => current() && policy.current === startedPolicy
      try {
        // 使用服务端确认的期限，过期时在同一弹窗补验；响应不明时只允许用户再次决定。
        const deadline = cloudDeadlineRemaining(mfa, mfa?.verified_until)
        if (!Number.isFinite(deadline) || deadline <= 0) {
          if (verified) throw new Error('reauthentication_required')
          const result = await api.reauthenticate(generation, buildCloudStepUpProof(mfa.enabled, values))
          if (!current()) return
          // 因子在其他会话修改后，旧证明结果不能补写期限或继续当前操作。
          if (!currentPolicy()) throw new Error('mfa_revision_conflict')
          accept({ ...mfa, server_time: result.server_time, verified_until: result.verified_until })
        }
        if (!currentPolicy()) return
        await action()
        if (current()) onClose()
      } catch (cause) {
        if (currentPolicy() && cause instanceof Error && cause.message === 'reauthentication_required') accept({ ...mfa, verified_until: undefined })
        if (current() && isCloudMFAUncertainError(cause)) { await reload(); if (current()) onUncertain() }
        throw cause
      } finally { if (currentPolicy()) form.resetFields(['password']) }
    })}>
      {loading ? <div className={styles.status} role="status"><Spin size="small" />{t('cloud.stepUp.loading')}</div>
        : !ready ? <div className={styles.status}>
          <CircleAlert className={styles.warning} size={16} aria-hidden="true" />
          <span role="alert">{t('cloud.stepUp.unavailable')}</span>
          <Button type="link" size="small" disabled={disabled} onClick={() => void feedback.perform(async () => { await reload() })}>{t('cloud.retry')}</Button>
          </div>
          : verified ? <div className={styles.status} role="status"><ShieldCheck className={styles.verified} size={16} aria-hidden="true" />{t('cloud.stepUp.verified')}</div>
            : null}
      {/* 后台补读期间锁定输入与提交，只有因子策略变化才清空草稿。 */}
      {mfa && !verified ? <AccountStepUpFields key={generation} enabled={mfa.enabled} revision={mfa.revision} disabled={disabled || !ready} gap={8}
        autoSubmit={!confirmation} /> : null}
    </Form>
  </Modal>
}
