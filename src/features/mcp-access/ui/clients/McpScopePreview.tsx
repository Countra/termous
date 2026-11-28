import { Tag, Tooltip } from 'antd'
import { ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { McpScope } from '#entities/mcp-access'
import { uiStyles } from '#shared/ui'
import { getMcpScopeCatalogEntry } from '../../model/mcpScopeCatalog'
import styles from './McpScopePreview.module.scss'

const visibleScopeLimit = 5

export function McpScopePreview({ scopes, variant = 'tags' }: {
  scopes: readonly McpScope[]
  variant?: 'tags' | 'count'
}) {
  const { t } = useTranslation()
  const items = scopes.map(scope => {
    const entry = getMcpScopeCatalogEntry(scope)
    return { scope, label: t(entry.labelKey), destructive: entry.destructive }
  })
  const hiddenCount = Math.max(0, items.length - visibleScopeLimit)
  const showTooltip = variant === 'count' ? items.length > 0 : hiddenCount > 0
  const title = t('settings.mcp.permissions')
  const trigger = variant === 'count' ? (
    <span className={styles.count} tabIndex={showTooltip ? 0 : undefined}>
      <ShieldCheck size={13} aria-hidden="true" />
      {t('settings.mcp.codexManagement.scopeCount', { count: items.length })}
    </span>
  ) : (
    <div
      className={`${styles.scopes} ${showTooltip ? styles['is-truncated'] : ''}`}
      role="group"
      aria-label={`${title}: ${items.map(item => item.label).join(', ')}`}
    >
      {items.slice(0, visibleScopeLimit).map(({ scope, label, destructive }) => (
        <Tag key={scope} color={destructive ? 'error' : undefined}>{label}</Tag>
      ))}
      {hiddenCount > 0 && <Tag className={styles['scope-overflow']}>+{hiddenCount}</Tag>}
    </div>
  )

  if (!showTooltip) return trigger

  return (
    <Tooltip
      title={(
        <span className={styles['tooltip-content']}>
          <strong>{title}</strong>
          <span className={styles['tooltip-items']}>
            {items.map(({ scope, label, destructive }) => (
              <span key={scope} className={destructive ? styles['is-danger'] : undefined}>{label}</span>
            ))}
          </span>
        </span>
      )}
      trigger={['hover', 'focus']}
      placement="topLeft"
      mouseEnterDelay={0.35}
      destroyOnHidden
      classNames={{ root: `${uiStyles.tooltip} termous-tooltip ${styles.tooltip}` }}
    >
      {trigger}
    </Tooltip>
  )
}
