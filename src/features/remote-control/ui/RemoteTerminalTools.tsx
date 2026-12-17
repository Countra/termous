import { App, Tabs } from 'antd'
import { useLayoutEffect, useRef, useState, type ReactNode, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import type { RemoteClient } from '#entities/remote-control'
import { useRafResizablePanelWidth } from '#shared/hooks'
import { featureSidePanelStyles, SidebarResizeHandle } from '#shared/ui'
import type { RemoteCopy } from '../model/copy'
import { RemoteNotesWorkspace } from './RemoteNotesWorkspace'
import type { SnippetInputTarget } from './snippets/RemoteSnippetDetail'
import { RemoteSnippetsWorkspace } from './snippets/RemoteSnippetsWorkspace'
import styles from './RemoteTerminalTools.module.scss'

export type ObservationTools = Partial<Record<'system' | 'monitor' | 'processes', ReactNode>>
export type TerminalTool = 'notes' | 'snippets' | keyof ObservationTools

type NoteTarget = Pick<ComponentProps<typeof RemoteNotesWorkspace>, 'capture' | 'onInsert'>

interface Props {
  id: string
  client: RemoteClient
  copy: RemoteCopy
  width: number
  expanded: boolean
  selected: TerminalTool
  scope: string
  observation?: ObservationTools
  notes?: NoteTarget
  snippets?: SnippetInputTarget
  snippetLease: string
  select(tool: TerminalTool): void
  close(): void
}

const minToolsWidth = 264
const minTerminalWidth = 356
const maxToolsWidth = 704

export function RemoteTerminalTools({ id, client, copy, width, expanded, selected, scope, observation, notes, snippets, snippetLease, select, close }: Props) {
  const { t } = useTranslation()
  const { message } = App.useApp()
  const panel = useRef<HTMLDivElement>(null)
  const compact = width > 0 && width < minToolsWidth + minTerminalWidth
  const docked = width > 0 && !compact
  const resizeEnabled = expanded && docked
  const resize = useRafResizablePanelWidth({
    storageKey: 'termous.remote-workbench.terminal-tools-width.v1', defaultWidth: 344,
    minWidth: minToolsWidth, maxWidth: docked ? Math.min(maxToolsWidth, width - minTerminalWidth) : maxToolsWidth,
    side: 'right', enabled: resizeEnabled, targetRef: panel, cssVariableName: '--remote-terminal-tools-width',
  })

  // 仅在收起动画期间保留画面。再次展开使用新实例，未完成的命令核验不能跨越两次打开。
  const [view, setView] = useState({ open: expanded, present: expanded, cycle: 0 })
  if (view.open !== expanded) {
    setView({ open: expanded, present: true, cycle: view.cycle + Number(expanded) })
  }
  useLayoutEffect(() => {
    if (!expanded) {
      if (!view.present) return
      const transition = panel.current?.getAnimations?.().find(animation =>
        'transitionProperty' in animation && animation.transitionProperty === '--workspace-sidebar-progress')
      const release = () => setView(current => current === view ? { ...current, present: false } : current)
      if (!transition) release()
      else void transition.finished.then(release, release)
      return
    }
    const frame = requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [expanded, view])

  const interactive = () => panel.current !== null && !panel.current.hasAttribute('inert')
  const tabs: { key: TerminalTool; label: string; children: ReactNode }[] = []
  if (notes) tabs.push({
    key: 'notes', label: copy.notes,
    children: selected === 'notes' && <RemoteNotesWorkspace key={scope} client={client} copy={copy} {...notes}
      capture={() => interactive() ? notes.capture?.() : undefined} />,
  })
  for (const [key, label] of [
    ['system', 'workbench.detailsTabs.systemInfo'],
    ['monitor', 'workbench.detailsTabs.systemMonitor'],
    ['processes', 'workbench.detailsTabs.processes'],
  ] as const) {
    if (observation?.[key]) tabs.push({
      key, label: t(label), children: selected === key && observation[key],
    })
  }
  if (snippets) tabs.push({
    key: 'snippets', label: t('snippets.title'),
    children: selected === 'snippets' && <RemoteSnippetsWorkspace key={`${scope}:${snippetLease}`} client={client} copy={copy}
      target={{ ...snippets, capture: () => interactive() ? snippets.capture() : undefined, onSent: binding => {
        if (!interactive()) return
        snippets.onSent(binding)
        void message.success(t('remoteSnippets.sent'))
      } }} />,
  })

  return <aside aria-label={copy.terminalTools} ref={panel} id={id} className={styles.frame} data-compact={compact} data-expanded={expanded}
    inert={!expanded} aria-hidden={!expanded} onKeyDown={event => {
      if (expanded && event.key === 'Escape' && !event.defaultPrevented) { event.stopPropagation(); close() }
    }}>
    {resizeEnabled && <SidebarResizeHandle controls={id} resize={resize} className={styles['resize-handle']} />}
    {view.present && <div key={view.cycle} className={styles.panel}>
      <Tabs className={featureSidePanelStyles['details-tabs']} activeKey={selected} items={tabs} size="small"
        classNames={{ popup: { root: featureSidePanelStyles['details-tabs-dropdown'] } }}
        onChange={key => select(key as TerminalTool)} />
    </div>}
  </aside>
}
