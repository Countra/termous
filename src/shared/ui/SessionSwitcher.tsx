import { Check, List } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ActionDropdown } from './ActionDropdown'
import { SessionToolbarButton } from './SessionNewTabButton'
import styles from './SessionSwitcher.module.scss'

export interface SessionSwitcherItem {
  id: string
  title: string
  icon: ReactNode
  detail: string
  context?: string
  status: 'connected' | 'connecting' | 'waiting_trust' | 'waiting_host_trust' | 'reconnecting' | 'failed' | 'disconnected' | 'closing'
  statusLabel: string
  disabled?: boolean
}

interface SessionSwitcherProps {
  items: readonly SessionSwitcherItem[]
  activeId?: string | null
  label: string
  enabled?: boolean
  onSelect: (id: string) => void
}

export function SessionSwitcher({ items, activeId, label, enabled = true, onSelect }: SessionSwitcherProps) {
  const trigger = useRef<HTMLButtonElement>(null)
  const focusedRow = useRef<{ id: string; element: HTMLElement } | null>(null)
  const [open, setOpen] = useState(false)
  const available = enabled && items.length > 0
  const visible = available && open

  useEffect(() => {
    if (!available) {
      focusedRow.current = null
      setOpen(false)
    }
  }, [available])

  useLayoutEffect(() => {
    const row = focusedRow.current
    if (!visible || !row || items.some((item) => item.id === row.id && !item.disabled)) return

    // 当前菜单项失效时结束这次选择，焦点仍在菜单内或已落回页面时回到入口。
    const ownerDocument = row.element.ownerDocument
    if (ownerDocument.activeElement === row.element || ownerDocument.activeElement === ownerDocument.body) {
      trigger.current?.focus({ preventScroll: true })
    }
    focusedRow.current = null
    setOpen(false)
  }, [items, visible])

  function dismiss() {
    focusedRow.current = null
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  if (items.length === 0) return null

  return (
    <ActionDropdown
      placement="bottomRight"
      align={{ overflow: { shiftX: true, adjustY: true } }}
      popupClassName={styles.menu}
      destroyOnHidden
      open={visible}
      onOpenChange={(next) => {
        if (!next) focusedRow.current = null
        setOpen(available && next)
      }}
      menu={{
        selectable: true,
        selectedKeys: activeId ? [activeId] : [],
        items: items.map(({ id, title, icon, detail, context, status, statusLabel, disabled }) => {
          const selected = id === activeId

          return {
            key: id,
            role: 'menuitemradio',
            'aria-checked': selected,
            'data-session-switcher-row': id,
            disabled,
            label: (
              <span className={styles.item}>
                <span className={styles.icon} aria-hidden="true">{icon}</span>
                <span className={styles.name} title={title}>{title}</span>
                <span className={styles.detail} title={context ? `${detail} · ${context}` : detail}>
                  <span className={styles.profile}>{detail}</span>
                  {context && <><span aria-hidden="true">·</span><span className={styles.context}>{context}</span></>}
                </span>
                <span className={styles.status} data-status={status}>{statusLabel}</span>
                {selected && <Check className={styles.check} size={14} aria-hidden="true" />}
              </span>
            ),
          }
        }),
        onFocus: (event) => {
          const row = event.target.closest<HTMLElement>('[data-session-switcher-row]')
          const id = row?.dataset.sessionSwitcherRow
          if (row && id) focusedRow.current = { id, element: row }
        },
        onKeyDown: (event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
          event.stopPropagation()
          dismiss()
        },
        onClick: ({ key, domEvent }) => {
          const item = items.find((candidate) => candidate.id === key)
          if (!visible || !item || item.disabled) return
          // 回车选中后焦点会回到入口，阻止原按键重新打开菜单。
          domEvent.preventDefault()
          dismiss()
          if (key !== activeId) onSelect(key)
        },
      }}
    >
      <SessionToolbarButton
        ref={trigger}
        label={label}
        active={visible}
        disabled={!enabled}
        data-session-switcher=""
        aria-haspopup="menu"
        aria-expanded={visible}
        icon={<List size={17} aria-hidden="true" />}
      />
    </ActionDropdown>
  )
}
