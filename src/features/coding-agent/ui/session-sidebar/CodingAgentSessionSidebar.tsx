import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { PanelsTopLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useRafResizablePanelWidth } from '#shared/hooks'
import { PanelToggleButton } from '#shared/ui'
import { CodingAgentToolbarTooltip } from '../primitives/CodingAgentToolbarTooltip'
import { CodingAgentSidebarTabs } from './CodingAgentSidebarTabs'
import { CodingAgentSessionSidebarContext } from './sessionSidebarContext'
import styles from './CodingAgentSessionSidebar.module.scss'

export interface CodingAgentSidebarTab {
  key: string
  title: string
  icon: ReactNode
  content: ReactNode
  onClose?: () => void
}

interface SidebarState {
  keys: string[]
  active?: string
  visible: boolean
}

const defaultState: SidebarState = { keys: [], visible: false }
const minWidth = 310
const defaultWidth = 430
const maxWidth = 920
const conversationMinWidth = 390
const stackedBreakpoint = 740

export function CodingAgentSessionSidebar({ tabs, header, summary, children }: {
  tabs: CodingAgentSidebarTab[]; header?: ReactNode; summary?: ReactNode; children: ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLElement>(null)
  const opener = useRef<HTMLElement>(null)
  const focusNext = useRef<'tab' | 'content' | 'conversation'>(undefined)
  const [state, setState] = useState(defaultState)
  const [docked, setDocked] = useState(false)
  const [availableWidth, setAvailableWidth] = useState<number>()
  const limit = availableWidth ? Math.min(maxWidth, Math.max(minWidth, availableWidth - conversationMinWidth)) : maxWidth
  const resize = useRafResizablePanelWidth({
    storageKey: 'termous.coding-agent.session-sidebar-width.v1',
    defaultWidth, minWidth, maxWidth: limit, side: 'right', targetRef: root, cssVariableName: '--session-sidebar-width',
  })
  const { cancelResize } = resize

  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const measure = () => {
      const width = element.clientWidth
      if (!width) return
      if (width <= stackedBreakpoint) cancelResize()
      setAvailableWidth(width)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [cancelResize])

  const byKey = new Map(tabs.map(tab => [tab.key, tab]))
  const opened = state.keys.flatMap(key => byKey.get(key) ?? [])
  const keys = opened.map(tab => tab.key)
  const active = state.active && keys.includes(state.active) ? state.active : keys[0]
  if (keys.length !== state.keys.length) setState({ ...state, keys, active })
  const visible = state.visible
  const stacked = availableWidth !== undefined && availableWidth <= stackedBreakpoint

  useLayoutEffect(() => {
    if (!visible || stacked) {
      setDocked(false)
      return
    }
    // 平移结束后再提交分栏宽度，避免长消息在动画期间逐帧重排。
    const slide = panel.current?.getAnimations?.().find(animation =>
      'transitionProperty' in animation && animation.transitionProperty === 'translate')
    if (!slide) {
      setDocked(true)
      return
    }
    let current = true
    const finish = () => { if (current) setDocked(true) }
    void slide.finished.then(finish, finish)
    return () => { current = false }
  }, [visible, stacked])

  useLayoutEffect(() => {
    const focus = focusNext.current
    if (!focus) return
    focusNext.current = undefined
    if (focus === 'conversation') {
      const trigger = opener.current
      const fallback = root.current?.parentElement?.querySelector<HTMLElement>('[data-session-sidebar-toggle]')
      ;(trigger?.isConnected ? trigger : fallback ?? main.current)?.focus({ preventScroll: true })
    } else if (active) {
      const contentTarget = focus === 'content' && document.getElementById(`${id}-content-${active}`)
        ?.querySelector<HTMLElement>('[data-session-sidebar-initial-focus]')
      ;(contentTarget || document.getElementById(`${id}-tab-${active}`))?.focus({ preventScroll: true })
    } else {
      panel.current?.focus({ preventScroll: true })
    }
  })

  function openTab(key: string, trigger: HTMLElement) {
    if (!byKey.has(key)) return
    if (root.current?.parentElement?.contains(trigger) && !panel.current?.contains(trigger)) opener.current = trigger
    focusNext.current = 'content'
    setState({
      keys: keys.includes(key) ? keys : [...keys, key],
      active: key,
      visible: true,
    })
  }

  function hide(restoreFocus: boolean) {
    cancelResize()
    if (restoreFocus) focusNext.current = 'conversation'
    setState(previous => ({ ...previous, visible: false }))
  }

  function closeTab(key: string) {
    const index = keys.indexOf(key)
    if (index < 0) return
    const remaining = keys.filter(openKey => openKey !== key)
    const next = active === key ? remaining[Math.min(index, remaining.length - 1)] : active
    byKey.get(key)?.onClose?.()
    focusNext.current = 'tab'
    setState({ keys: remaining, active: next, visible: true })
  }

  const toggleLabel = t(visible ? 'codingAgent.sessionSidebar.hide' : 'codingAgent.sessionSidebar.show')
  const title = t('codingAgent.sessionSidebar.title')
  return <CodingAgentSessionSidebarContext.Provider value={{ id, visible, openTab }}>
    <div className={styles.frame}>
      <header className={styles.header}>
        {header ?? <div className={styles.spacer} />}
        <div className={styles.actions}>
          {summary}
          <CodingAgentToolbarTooltip title={toggleLabel}>
            <PanelToggleButton side="right" expanded={visible} iconSize={16}
              aria-label={toggleLabel} aria-controls={id} data-session-sidebar-toggle=""
              onClick={() => {
                if (visible) hide(false)
                else {
                  opener.current = null
                  focusNext.current = 'tab'
                  setState(previous => ({ ...previous, visible: true }))
                }
              }}
              onKeyDown={event => {
                if (event.key !== 'Escape' || !visible) return
                event.stopPropagation()
                hide(true)
              }} />
          </CodingAgentToolbarTooltip>
        </div>
      </header>
      <div className={styles.layout} ref={root} data-sidebar-open={visible} data-docked={visible && docked}
        data-resizing={resize.resizing || undefined}>
        <div className={styles.main} ref={main} tabIndex={-1} inert={stacked && visible}>{children}</div>
        <aside id={id} ref={panel} className={styles.sidebar} aria-label={title} aria-hidden={!visible} inert={!visible} tabIndex={-1}
          onKeyDown={event => {
            if (event.key !== 'Escape' || event.defaultPrevented) return
            event.stopPropagation()
            hide(true)
          }}>
          <div className={styles.separator} role="separator" tabIndex={0} aria-orientation="vertical"
            aria-controls={id} aria-label={t('codingAgent.sessionSidebar.resize')} aria-valuemin={minWidth}
            aria-valuemax={limit} aria-valuenow={resize.width} onPointerDown={resize.beginResize}
            onDoubleClick={() => resize.setWidth(defaultWidth)} onKeyDown={event => {
              const next = { ArrowLeft: resize.width + 24, ArrowRight: resize.width - 24, Home: minWidth, End: limit }[event.key]
              if (next === undefined) return
              event.preventDefault()
              resize.setWidth(next)
            }} />
          <div className={styles.surface}>
            {opened.length > 0 && <CodingAgentSidebarTabs id={id} tabs={opened} active={active} visible={visible} label={title}
              select={key => setState(previous => ({ ...previous, active: key }))} close={closeTab} />}
            {opened.length === 0 && <div className={styles.empty}>
              <PanelsTopLeft size={26} strokeWidth={1.5} aria-hidden="true" />
              <p>{t('codingAgent.sessionSidebar.empty')}</p>
            </div>}
            {opened.map(tab => <div key={tab.key} id={`${id}-content-${tab.key}`} role="tabpanel" tabIndex={0}
              aria-labelledby={`${id}-tab-${tab.key}`} className={styles.content} hidden={active !== tab.key}>{tab.content}</div>)}
          </div>
        </aside>
      </div>
    </div>
  </CodingAgentSessionSidebarContext.Provider>
}
