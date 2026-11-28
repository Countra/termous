import { Alert, Button, Modal, Tag } from 'antd'
import { useTranslation } from 'react-i18next'
import type { SkillInstallError, SkillInstallPlan, SkillInstallResult } from '#common/contracts'
import { modalSurfaceStyles } from '#shared/ui'
import styles from './SkillChangeDialogs.module.scss'

export function SkillChangeReview({ plan, onApply, onClose }: { plan?: SkillInstallPlan; onApply: (replace: boolean) => void; onClose: () => void }) {
  const { t } = useTranslation()
  if (!plan?.installation) return null
  const conflicts = plan.installation.items.filter(item => item.state === 'modified' || item.state === 'conflict')
  const safe = plan.installation.items.some(item => item.state === 'missing' || item.state === 'update' || item.state === 'retired')
  return <Modal open centered width={520} title={t('settings.mcp.skills.manage.review')} rootClassName={modalSurfaceStyles.root}
    onCancel={onClose} footer={<>
      <Button onClick={onClose}>{t('app.cancel')}</Button>
      {safe && <Button onClick={() => onApply(false)}>{t('settings.mcp.skills.manage.keepConflicts')}</Button>}
      <Button danger disabled={!conflicts.length} onClick={() => onApply(true)}>{t('settings.mcp.skills.manage.replaceConflicts')}</Button>
    </>}>
    <div className={styles.content}>
      <Alert type="warning" showIcon title={t('settings.mcp.skills.manage.conflictHint')} />
      <code className={styles.path}>{plan.target_directory}</code>
      <ul className={styles.list}>{conflicts.map(item => <li key={item.name}>
        <code>{item.name}</code><Tag>{t(`settings.mcp.skills.manage.state.${item.state}`)}</Tag>
      </li>)}</ul>
    </div>
  </Modal>
}

export function SkillChangeFeedback({ result, error }: { result?: SkillInstallResult; error?: SkillInstallError }) {
  const { t } = useTranslation()
  if (error) return <Alert type="error" showIcon title={t(`settings.mcp.skills.errors.${error}`)} />
  if (!result) return null
  const failures = result.items.filter(item => item.error || item.status === 'failed')
  const changed = result.items.filter(item => item.status === 'installed' || item.status === 'removed').length
  const skipped = result.items.filter(item => item.status === 'skipped').length
  return <div className={styles.content} role="status">
    <Alert type={failures.length ? 'warning' : 'info'} showIcon title={t('settings.mcp.skills.manage.result', { changed, skipped, failed: failures.length })} />
    {failures.length > 0 && <ul className={styles.list}>{failures.map(item => <li key={item.name}>
      <div><code>{item.name}</code>{item.recovery_path && <code className={styles.path}>{item.recovery_path}</code>}</div>
      <small>{t(`settings.mcp.skills.errors.${item.error ?? 'io_error'}`)}</small>
    </li>)}</ul>}
  </div>
}
