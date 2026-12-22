import { useEffect, useRef, useState } from 'react'
import { BookOpen, Bot, Check, ChevronDown, FileCode2, LayoutDashboard, LayoutGrid, Monitor, Route, Terminal, Workflow, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RemoteCopy } from '#features/remote-control'
import { ActionDropdown } from '#shared/ui'
import styles from './RemoteResources.module.scss'

export type RemoteWorkbenchTool = 'desktop' | 'coding' | 'agent' | 'notes' | 'snippets' | 'forwarding' | 'automation'
export type RemoteWorkbenchView = 'overview' | 'session' | RemoteWorkbenchTool

interface Tool {
  id: RemoteWorkbenchTool
  label: string
  icon: LucideIcon
}

interface Props {
  active: RemoteWorkbenchView
  available: Record<RemoteWorkbenchTool, boolean>
  ready: boolean
  hidden: boolean
  copy: RemoteCopy
  navigate(view: Exclude<RemoteWorkbenchView, 'session'>): void
}

export function RemoteSidebarNavigation({ active, available, ready, hidden, copy, navigate }: Props) {
  const { t } = useTranslation()
  const trigger = useRef<HTMLButtonElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const entries: Tool[] = [
    { id: 'desktop', label: copy.deviceDesktop, icon: Monitor },
    { id: 'automation', label: t('desktopWorkflow.remote.title'), icon: Workflow },
    { id: 'coding', label: copy.coding, icon: Terminal },
    { id: 'agent', label: copy.agent, icon: Bot },
    { id: 'notes', label: copy.notes, icon: BookOpen },
    { id: 'snippets', label: t('snippets.title'), icon: FileCode2 },
    { id: 'forwarding', label: t('forwards.title'), icon: Route },
  ]
  const tools = entries.filter(tool => available[tool.id])
  const current = tools.find(tool => tool.id === active)
  const ToolIcon = current?.icon ?? LayoutGrid
  const label = current?.label ?? copy.workbenchTools
  const canOpen = !hidden && tools.length > 0
  const open = menuOpen && canOpen

  useEffect(() => {
    if (!canOpen) setMenuOpen(false)
  }, [canOpen])

  return <nav className={styles.navigation} aria-label={copy.workbenchNavigation}>
    <button type="button" className={styles['nav-entry']} aria-current={active === 'overview' ? 'page' : undefined} onClick={() => navigate('overview')}>
      <LayoutDashboard size={15} aria-hidden="true" /><span>{copy.overview}</span>
    </button>
    {tools.length > 0 && <ActionDropdown placement="bottomRight" popupClassName={styles['tool-menu']} open={open} onOpenChange={setMenuOpen}
      menu={{
        selectable: true,
        selectedKeys: current ? [current.id] : [],
        items: tools.map(({ id, label, icon: Icon }) => ({
          key: id, label, icon: <Icon size={15} aria-hidden="true" />, disabled: !ready,
          extra: current?.id === id ? <Check size={14} aria-hidden="true" /> : undefined,
        })),
        onKeyDown: event => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
          event.stopPropagation()
          setMenuOpen(false)
          trigger.current?.focus({ preventScroll: true })
        },
        onClick: ({ key }) => {
          const tool = tools.find(item => item.id === key)
          if (!tool || !ready) return
          setMenuOpen(false)
          trigger.current?.focus({ preventScroll: true })
          navigate(tool.id)
        },
      }}>
      <button ref={trigger} type="button" className={`${styles['nav-entry']} ${styles['tool-trigger']}`}
        aria-haspopup="menu" aria-expanded={open} aria-label={current ? `${copy.workbenchTools} · ${label}` : label}
        data-current={Boolean(current)} title={label}>
        <ToolIcon size={15} aria-hidden="true" /><span>{label}</span><ChevronDown size={13} aria-hidden="true" />
      </button>
    </ActionDropdown>}
  </nav>
}
