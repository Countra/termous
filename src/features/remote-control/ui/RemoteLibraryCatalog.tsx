import { Button, Input, Tooltip } from 'antd'
import { ChevronRight, FileText, RefreshCw, Search, SquareTerminal, Star } from 'lucide-react'
import { uiStyles } from '#shared/ui'
import styles from './RemoteLibrary.module.scss'

interface SearchProps {
  label: string
  placeholder?: string
  hint?: string
  refreshLabel: string
  value: string
  onChange(value: string): void
  onCompositionChange(composing: boolean): void
  onSubmit?(): void
  onRefresh(): void
}

export function LibrarySearch({ label, placeholder, hint, refreshLabel, value, onChange, onCompositionChange, onSubmit, onRefresh }: SearchProps) {
  return <div className={styles['search-row']}>
    <Input className={`${uiStyles['search-input']} ${uiStyles['compact-search-input']} ${styles.search} termous-search-input`}
      prefix={<Search size={15} aria-hidden="true" />} value={value} maxLength={128} allowClear
      aria-label={label} placeholder={placeholder ?? label} title={hint}
      onChange={event => onChange(event.target.value)} onCompositionStart={() => onCompositionChange(true)}
      onCompositionEnd={event => { onCompositionChange(false); onChange(event.currentTarget.value) }}
      onPressEnter={event => { if (!event.nativeEvent.isComposing) onSubmit?.() }} />
    <Tooltip title={refreshLabel} trigger={['hover', 'focus']}>
      <Button type="text" className={styles['toolbar-button']} aria-label={refreshLabel} icon={<RefreshCw size={15} />} onClick={onRefresh} />
    </Tooltip>
  </div>
}

interface RowProps {
  kind: 'note' | 'snippet'
  title: string
  metadata: (string | undefined)[]
  favorite?: boolean
  selected: boolean
  onSelect(): void
}

export function LibraryRow({ kind, title, metadata, favorite, selected, onSelect }: RowProps) {
  const Icon = kind === 'note' ? FileText : SquareTerminal
  const subtitle = Array.from(new Set(metadata.filter(Boolean))).join(' · ')
  return <li>
    <button type="button" className={styles['item-row']} aria-label={title} aria-current={selected ? 'true' : undefined}
      title={title} onClick={onSelect}>
      <span className={styles['item-icon']}><Icon size={16} strokeWidth={1.75} aria-hidden="true" /></span>
      <span className={styles['row-copy']}>
        <strong>{title}</strong>
        {subtitle && <small title={subtitle}>{subtitle}</small>}
      </span>
      {favorite ? <Star className={styles.favorite} size={13} fill="currentColor" aria-hidden="true" />
        : <ChevronRight className={styles['row-arrow']} size={14} aria-hidden="true" />}
    </button>
  </li>
}
