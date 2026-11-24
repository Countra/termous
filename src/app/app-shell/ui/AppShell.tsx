import {
  Bot,
  ClipboardList,
  CodeXml,
  ChevronDown,
  CircleHelp,
  DatabaseZap,
  FileCode2,
  FolderTree,
  HardDrive,
  Info,
  Monitor,
  MonitorCog,
  MonitorPlay,
  NotebookPen,
  PlugZap,
  Route,
  Server,
  Shell,
  TerminalSquare,
  UserRound,
} from 'lucide-react'
import { Button, Dropdown, Space, Tooltip, type MenuProps } from 'antd'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { getTermousBridge } from '#shared/bridge'
import type { CloudTab, WindowCloseBehavior } from '#common/contracts'
import type { LocalShell } from '#entities/session'
import type { NavigationTarget, PageKey } from '#shared/model'
import { contextActionMenuPopupClassName, PanelToggleButton } from '#shared/ui'
import { BrandVersionControl, useOpenUpdateWindow } from '#features/update'
import { WindowControls } from './WindowControls'
import { SidebarAccountMenu, type SidebarAccountIdentity } from './SidebarAccountMenu'
import styles from './AppShell.module.scss'

export interface AppShellProps {
  account?: SidebarAccountIdentity
  onOpenAccount?: (tab: CloudTab) => void
  notificationControl?: ReactNode
  searchControl?: ReactNode
  page: PageKey
  appVersion: string
  windowCloseBehavior: WindowCloseBehavior
  sidebarCollapsed: boolean
  contentInert?: boolean
  actionBusy: boolean
  onNavigate: (target: NavigationTarget) => void
  onOpenConnectionLauncher: () => void
  onOpenLocalTerminal: (shell: LocalShell) => void
  onOpenProductTour: () => void
  onToggleSidebar: () => void
  onBeforeClose?: () => Promise<void>
  onCloseError?: (error: unknown) => void
  children: React.ReactNode
}

const navItems = [
  { key: 'workbench' as const, icon: TerminalSquare },
  { key: 'remote-desktop' as const, icon: MonitorPlay },
  { key: 'files' as const, icon: FolderTree },
  { key: 'agent' as const, icon: Bot },
  { key: 'hosts' as const, icon: Server },
  { key: 'vault' as const, icon: DatabaseZap },
  { key: 'forwards' as const, icon: Route },
  { key: 'mounts' as const, icon: HardDrive },
  { key: 'snippets' as const, icon: FileCode2 },
  { key: 'notes' as const, icon: NotebookPen },
  { key: 'audit' as const, icon: ClipboardList },
  { key: 'coding-agent' as const, icon: CodeXml },
]

const topbarPageIcons: Partial<Record<PageKey, typeof TerminalSquare>> = {
  workbench: MonitorCog,
  account: UserRound,
}

const helpDropdownClassName = [
  contextActionMenuPopupClassName,
  styles['app-help-dropdown'],
].join(' ')

export function AppShell({
  account,
  onOpenAccount,
  notificationControl,
  searchControl,
  page,
  appVersion,
  windowCloseBehavior,
  sidebarCollapsed,
  contentInert = false,
  actionBusy,
  onNavigate,
  onOpenConnectionLauncher,
  onOpenLocalTerminal,
  onOpenProductTour,
  onToggleSidebar,
  onBeforeClose,
  onCloseError,
  children,
}: AppShellProps) {
  const { t } = useTranslation()
  const { opening: openingAbout, open: openAbout } = useOpenUpdateWindow()
  const [sidebarHelpOpen, setSidebarHelpOpen] = useState(false)
  const [topbarHelpOpen, setTopbarHelpOpen] = useState(false)
  const sidebarHelpButtonRef = useRef<HTMLButtonElement>(null)
  const sidebarFooterActionsRef = useRef<HTMLDivElement>(null)
  const topbarHelpButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const closeHelpMenus = () => {
      setSidebarHelpOpen(false)
      setTopbarHelpOpen(false)
    }
    window.addEventListener('resize', closeHelpMenus)
    return () => window.removeEventListener('resize', closeHelpMenus)
  }, [])

  const bridge = getTermousBridge()
  const platform = bridge?.platform ?? 'web'
  const showWindowControls = Boolean(bridge?.windowControls) && platform !== 'darwin'
  const pageTitle = t(`nav.${page}`)
  const PageIcon = topbarPageIcons[page] ?? navItems.find((item) => item.key === page)?.icon ?? TerminalSquare
  const connectionMenuItems: MenuProps['items'] = [
    {
      key: 'host',
      label: <TopbarConnectionMenuItem icon={<PlugZap size={15} />} title={t('workbench.hostLauncher.kicker')} />,
    },
    {
      key: 'powershell',
      label: <TopbarConnectionMenuItem icon={<Shell size={15} />} title={t('workbench.openPowerShell')} />,
    },
    {
      key: 'cmd',
      label: <TopbarConnectionMenuItem icon={<Monitor size={15} />} title={t('workbench.openCmd')} />,
    },
  ]
  const helpMenuItems: MenuProps['items'] = [
    {
      key: 'product-tour',
      icon: <CircleHelp size={15} aria-hidden="true" />,
      label: t('productTour.menuLabel'),
    },
    {
      key: 'about',
      icon: <Info size={15} aria-hidden="true" />,
      label: t('update.global.aboutMenuLabel'),
      disabled: openingAbout,
    },
  ]

  const handleConnectionMenuClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'host') {
      onOpenConnectionLauncher()
      return
    }
    if (key === 'powershell' || key === 'cmd') {
      onOpenLocalTerminal(key)
    }
  }

  const handleHelpMenuClick: MenuProps['onClick'] = ({ key }) => {
    setSidebarHelpOpen(false)
    setTopbarHelpOpen(false)
    if (key === 'product-tour') onOpenProductTour()
    if (key === 'about') void openAbout()
  }

  return (
    <div className={`${styles['app-shell']} ${sidebarCollapsed ? styles['is-collapsed'] : ''}`}>
      <aside className={styles.sidebar} aria-label="Primary">
        <div className={styles['brand-row']}>
          <div className={styles['brand-mark']} aria-hidden="true">
            <img src="./termous-icon.png" alt="" />
          </div>
          <div className={styles['brand-copy']}>
            <strong>{t('app.name')}</strong>
            <BrandVersionControl
              appVersion={appVersion}
              collapsed={sidebarCollapsed}
            />
          </div>
        </div>
        <nav className={styles['primary-nav']}>
          {navItems.filter((item) => item.key !== 'coding-agent' || platform !== 'web').map((item) => {
            const Icon = item.icon
            return (
              <Tooltip key={item.key} title={sidebarCollapsed ? t(`nav.${item.key}`) : undefined} placement="right">
                <Button
                  type="text"
                  className={`${styles['nav-item']} ${page === item.key ? styles['is-active'] : ''}`}
                  data-tour={`nav-${item.key}`}
                  onClick={() => onNavigate(item.key)}
                  aria-label={t(`nav.${item.key}`)}
                  aria-current={page === item.key ? 'page' : undefined}
                  icon={<Icon size={18} aria-hidden="true" />}
                >
                  <span>{t(`nav.${item.key}`)}</span>
                </Button>
              </Tooltip>
            )
          })}
        </nav>
        <div className={styles['sidebar-footer']}>
          <div ref={sidebarFooterActionsRef} className={styles['sidebar-footer-actions']}>
            <SidebarAccountMenu identity={account} collapsed={sidebarCollapsed} active={page === 'account'}
              getPopupWidth={() => sidebarFooterActionsRef.current?.getBoundingClientRect().width}
              onAccount={(tab) => onOpenAccount ? onOpenAccount(tab) : onNavigate('account')} onSettings={() => onNavigate('settings')} />
            <span className={styles['product-tour-trigger']} data-tour="product-tour-trigger">
              <Tooltip title={t('productTour.helpButton')} placement={sidebarCollapsed ? 'right' : 'top'}>
                <Dropdown
                  autoFocus
                  trigger={['click']}
                  placement="topLeft"
                  open={sidebarHelpOpen}
                  onOpenChange={(open) => {
                    setSidebarHelpOpen(open)
                    if (open) setTopbarHelpOpen(false)
                  }}
                  classNames={{ root: helpDropdownClassName }}
                  menu={{
                    items: helpMenuItems,
                    onClick: handleHelpMenuClick,
                    rootClassName: helpDropdownClassName,
                    onKeyDown: (event) => {
                      if (event.key === 'Escape') {
                        queueMicrotask(() => sidebarHelpButtonRef.current?.focus({ preventScroll: true }))
                      }
                    },
                  }}
                >
                  <Button
                    ref={sidebarHelpButtonRef}
                    type="text"
                    className={styles['sidebar-help-button']}
                    aria-label={t('productTour.helpButton')}
                    aria-haspopup="menu"
                    aria-expanded={sidebarHelpOpen}
                    icon={<CircleHelp size={18} aria-hidden="true" />}
                  />
                </Dropdown>
              </Tooltip>
            </span>
          </div>
        </div>
      </aside>

      <div className={styles['main-frame']}>
        <header className={styles['window-chrome']}>
          <div className={styles['chrome-drag-region']}>
            <Tooltip title={sidebarCollapsed ? t('app.expand') : t('app.collapse')}>
              <PanelToggleButton
                side="left"
                expanded={!sidebarCollapsed}
                onClick={onToggleSidebar}
                aria-label={sidebarCollapsed ? t('app.expand') : t('app.collapse')}
              />
            </Tooltip>
            <div className={styles['chrome-title']}>
              <span>{pageTitle}</span>
              <PageIcon className={styles['chrome-title-icon']} size={18} strokeWidth={2.1} aria-hidden="true" />
            </div>
          </div>
          <div className={styles['topbar-actions']}>
            <span
              className={`${styles['product-tour-trigger']} ${styles['topbar-product-tour-trigger']}`}
              data-tour="product-tour-trigger"
            >
              <Tooltip title={t('productTour.helpButton')} placement="bottom">
                <Dropdown
                  autoFocus
                  trigger={['click']}
                  placement="bottomLeft"
                  open={topbarHelpOpen}
                  onOpenChange={(open) => {
                    setTopbarHelpOpen(open)
                    if (open) setSidebarHelpOpen(false)
                  }}
                  classNames={{ root: helpDropdownClassName }}
                  menu={{
                    items: helpMenuItems,
                    onClick: handleHelpMenuClick,
                    rootClassName: helpDropdownClassName,
                    onKeyDown: (event) => {
                      if (event.key === 'Escape') {
                        queueMicrotask(() => topbarHelpButtonRef.current?.focus({ preventScroll: true }))
                      }
                    },
                  }}
                >
                  <Button
                    ref={topbarHelpButtonRef}
                    type="text"
                    className={styles['icon-button']}
                    aria-label={t('productTour.helpButton')}
                    aria-haspopup="menu"
                    aria-expanded={topbarHelpOpen}
                    icon={<CircleHelp size={18} aria-hidden="true" />}
                  />
                </Dropdown>
              </Tooltip>
            </span>
            <div className={styles['topbar-connect-group']} aria-label={t('app.connect')} data-tour="topbar-connect">
              <Space.Compact className={styles['topbar-connect-dropdown-button']}>
                <Button type="primary" disabled={actionBusy} onClick={onOpenConnectionLauncher}>
                  <span className={styles['topbar-connect-content']}>
                    <span className={styles['topbar-connect-mark']} aria-hidden="true">
                      <PlugZap size={18} strokeWidth={2.15} />
                    </span>
                    <span className={styles['topbar-connect-label']}>{t('app.connect')}</span>
                  </span>
                </Button>
                <Dropdown
                  trigger={['click']}
                  placement="bottomRight"
                  disabled={actionBusy}
                  classNames={{ root: styles['topbar-connect-dropdown'] }}
                  menu={{ items: connectionMenuItems, onClick: handleConnectionMenuClick }}
                >
                  <Button type="primary" disabled={actionBusy} aria-label={t('app.connect')} icon={<ChevronDown size={15} aria-hidden="true" />} />
                </Dropdown>
              </Space.Compact>
            </div>
            {(searchControl || notificationControl) && <>
              <span className={styles['topbar-action-divider']} aria-hidden="true" />
              <div className={styles['topbar-utilities']}>
                {searchControl}
                {notificationControl && <span className={styles['topbar-notifications']} data-tour="notification-entry">{notificationControl}</span>}
              </div>
            </>}
            {showWindowControls ? (
              <WindowControls
                closeBehavior={windowCloseBehavior}
                onBeforeClose={onBeforeClose}
                onCloseError={onCloseError}
              />
            ) : null}
          </div>
        </header>
        <main className={styles['content-frame']} inert={contentInert}>{children}</main>
      </div>
    </div>
  )
}

function TopbarConnectionMenuItem({ icon, title }: { icon: ReactNode; title: string }) {
  return (
    <span className={styles['topbar-connect-menu-item']}>
      <span className={styles['topbar-connect-menu-icon']}>{icon}</span>
      <span>{title}</span>
    </span>
  )
}
