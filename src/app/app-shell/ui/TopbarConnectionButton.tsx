import { Tooltip, type MenuProps } from 'antd'
import { ChevronDown, PlugZap, Server, SquareTerminal, Terminal } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { LocalShell } from '#entities/session'
import { useOptionalShortcutRuntime } from '#entities/shortcuts'
import { ActionDropdown } from '#shared/ui'
import styles from './TopbarConnectionButton.module.scss'

interface TopbarConnectionButtonProps {
  disabled: boolean
  launcherOpen?: boolean
  onOpenLauncher: () => void
  onOpenLocalTerminal: (shell: LocalShell) => void
}

export function TopbarConnectionButton({
  disabled,
  launcherOpen = false,
  onOpenLauncher,
  onOpenLocalTerminal,
}: TopbarConnectionButtonProps) {
  const { t } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)
  const menuId = useId()
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const canOpenMenu = !disabled && !launcherOpen
  const open = menuOpen && !disabled
  const showTooltip = canOpenMenu && !open
  const connectLabel = t('app.connect')
  const optionsLabel = t('app.connectionOptions')
  const shortcut = useOptionalShortcutRuntime()?.labels.get('app.host_launcher.open')?.[0]
  const connectTooltip = shortcut ? `${connectLabel} · ${shortcut}` : connectLabel

  useLayoutEffect(() => {
    if (canOpenMenu || !menuOpen) return
    // 在连接窗口记录返回焦点之前，把即将卸载的菜单内焦点交还给入口。
    if (launcherOpen && document.getElementById(menuId)?.contains(document.activeElement)) {
      menuTrigger.current?.focus({ preventScroll: true })
    }
    setMenuOpen(false)
  }, [canOpenMenu, launcherOpen, menuId, menuOpen])

  const items: MenuProps['items'] = [
    {
      key: 'host',
      icon: <Server size={16} aria-hidden="true" />,
      label: t('workbench.hostLauncher.kicker'),
    },
    { type: 'divider' },
    {
      type: 'group',
      label: <span className={styles['menu-group-label']}>{t('workbench.localTerminal')}</span>,
      children: [
        { key: 'powershell', icon: <Terminal size={16} aria-hidden="true" />, label: t('workbench.openPowerShell') },
        { key: 'cmd', icon: <SquareTerminal size={16} aria-hidden="true" />, label: t('workbench.openCmd') },
      ],
    },
  ]

  const launch = () => {
    setMenuOpen(false)
    onOpenLauncher()
  }

  return (
    <div className={styles.group} data-tour="topbar-connect" data-disabled={disabled}>
      <Tooltip title={showTooltip ? connectTooltip : null} placement="bottom">
        <button
          type="button"
          className={`${styles.button} ${styles.primary}`}
          disabled={disabled}
          aria-label={connectLabel}
          aria-description={shortcut}
          aria-haspopup="dialog"
          aria-expanded={launcherOpen}
          onClick={launch}
        >
          <span className={styles.glyph} aria-hidden="true">
            <PlugZap size={19} strokeWidth={1.9} />
          </span>
          <span className={styles.label}>{connectLabel}</span>
        </button>
      </Tooltip>
      <Tooltip title={showTooltip ? optionsLabel : null} placement="bottom">
        <ActionDropdown
          placement="bottomRight"
          align={{ overflow: { shiftX: true, adjustY: true } }}
          transitionName=""
          destroyOnHidden
          disabled={disabled}
          open={open}
          onOpenChange={(nextOpen) => setMenuOpen(nextOpen && canOpenMenu)}
          popupClassName={styles.popup}
          menu={{
            id: menuId,
            items,
            onKeyDown: (event) => {
              if (event.key === 'Escape') {
                queueMicrotask(() => menuTrigger.current?.focus({ preventScroll: true }))
              }
            },
            onClick: ({ key, domEvent }) => {
              if (!open) return
              // 焦点回到按钮时，阻止同一次 Enter 触发按钮的原生点击。
              if (domEvent.type === 'keydown') domEvent.preventDefault()
              setMenuOpen(false)
              menuTrigger.current?.focus({ preventScroll: true })
              if (key === 'host') onOpenLauncher()
              else if (key === 'powershell' || key === 'cmd') onOpenLocalTerminal(key)
            },
          }}
        >
          <button
            ref={menuTrigger}
            type="button"
            className={`${styles.button} ${styles.options}`}
            disabled={disabled}
            aria-label={optionsLabel}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-controls={open ? menuId : undefined}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' && canOpenMenu && !open) {
                event.preventDefault()
                setMenuOpen(true)
              }
            }}
          >
            <span className={styles['menu-glyph']} aria-hidden="true">
              <ChevronDown size={15} strokeWidth={2} />
            </span>
          </button>
        </ActionDropdown>
      </Tooltip>
    </div>
  )
}
