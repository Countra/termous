import { Tag } from 'antd'
import { useTranslation } from 'react-i18next'
import type { SkillInstallResult } from '#common/contracts'
import styles from './McpSkillInstallDialog.module.scss'

export function McpSkillInstallResultList({ result }: { result: SkillInstallResult }) {
  const { t } = useTranslation()
  return <div className={styles.result}>
    <ul className={styles.skills} role="list" aria-label={t('settings.mcp.skills.resultDetails')}>
      {result.items.map(item => <li key={item.name} className={styles['result-item']}>
        <div><code>{item.name}</code>
          <Tag color={item.status === 'failed' ? 'error' : item.status === 'installed' ? 'success' : undefined}>
            {t(`settings.mcp.skills.status.${item.status}`)}
          </Tag>
        </div>
        {item.error && <p>{t(`settings.mcp.skills.errors.${item.error}`)}</p>}
        {item.recovery_path && <p>{t('settings.mcp.skills.recovery')} <code>{item.recovery_path}</code></p>}
      </li>)}
    </ul>
    {result.items.some(item => item.status === 'installed') && <p className={styles.hint}>{t('settings.mcp.skills.afterInstall')}</p>}
  </div>
}
