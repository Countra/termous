import { Tooltip } from 'antd'
import { Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useShortcutRuntime } from '#entities/shortcuts'
import styles from './AppSearchTrigger.module.scss'

export function AppSearchTrigger({open, disabled, onClick}: {open: boolean; disabled?: boolean; onClick: () => void}) {
  const {t} = useTranslation()
  const {labels} = useShortcutRuntime()
  const label = t('appSearch.title')
  const shortcut = labels.get('app.search.open')?.[0]
  const tooltip = shortcut ? `${label} · ${shortcut}` : label
  return <Tooltip title={open ? null : tooltip} placement="bottom">
    <button type="button" className={styles.button} data-tour="global-search" aria-label={label} aria-haspopup="dialog"
      aria-description={shortcut} aria-expanded={open} disabled={disabled} onClick={onClick}>
      <Search size={16} strokeWidth={1.8} aria-hidden="true" />
    </button>
  </Tooltip>
}
