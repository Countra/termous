import { Radio } from 'antd'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { SkillInstallation, SkillInstallRemovalRequest } from '#common/contracts'
import { ConfirmDialog } from '#shared/ui'
import styles from './McpSkillRemovalDialog.module.scss'

type RemovalMode = SkillInstallRemovalRequest['mode']

export function McpSkillRemovalDialog({ installation, open, onConfirm, onCancel, afterClose }: {
  installation: SkillInstallation
  open: boolean
  onConfirm: (mode: RemovalMode) => void
  onCancel: () => void
  afterClose: () => void
}) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<RemovalMode>(installation.removal_pending ? 'remove_files' : 'keep_files')
  const uninstall = mode === 'remove_files'
  const confirmKey = installation.removal_pending ? 'retry' : uninstall ? 'confirmUninstall' : 'confirmKeep'

  return <ConfirmDialog open={open} width={500} danger={uninstall}
    title={t('settings.mcp.skills.manage.removal.title')}
    confirmLabel={t(`settings.mcp.skills.manage.removal.${confirmKey}`)}
    onConfirm={() => onConfirm(mode)} onCancel={onCancel} onAfterClose={afterClose}
    description={<div className={styles.body}>
      <code className={styles.path}>{installation.target_directory}</code>
      <Radio.Group className={styles.options} aria-label={t('settings.mcp.skills.manage.removal.mode')}
        value={mode} onChange={event => setMode(event.target.value)}>
        <Radio className={styles.option} value="keep_files" disabled={installation.removal_pending}>
          <strong>{t('settings.mcp.skills.manage.removal.keep')}</strong>
          <small>{t(installation.removal_pending ? 'settings.mcp.skills.manage.removal.pendingHint' : 'settings.mcp.skills.manage.removal.keepHint')}</small>
        </Radio>
        <Radio className={styles.option} value="remove_files">
          <strong>{t('settings.mcp.skills.manage.removal.uninstall')}</strong>
          <small>{t('settings.mcp.skills.manage.removal.uninstallHint')}</small>
        </Radio>
      </Radio.Group>
    </div>}
  />
}
