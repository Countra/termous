import { Alert, Button, Modal, Tag } from 'antd'
import { useTranslation } from 'react-i18next'
import type { SkillInstallPlan } from '#common/contracts'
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
