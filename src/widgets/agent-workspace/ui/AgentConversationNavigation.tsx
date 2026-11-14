import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { LoaderCircle, RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AgentNavigationEntry } from '#entities/agent'
import type { AgentNavigationProps } from '../model/useAgentConversationNavigation.ts'
import { useAgentNavigationIndex } from '../model/useAgentNavigationIndex.ts'
import { AgentNavigationPreview, agentNavigationPreviewHeight } from './AgentNavigationPreview.tsx'
import styles from './AgentConversationNavigation.module.scss'
const emptyEntries: AgentNavigationEntry[] = []

export function AgentConversationNavigation({ onLoadNavigation, onLoadNavigationPreview, navigationVersion,
  viewport, messageWindowKey, onNavigate, busy, error, onRetry, onCancelNavigation }: AgentNavigationProps & {
    messageWindowKey?: string
    viewport: RefObject<HTMLDivElement | null>; onNavigate: (entry: AgentNavigationEntry) => void; busy?: string; error?: boolean; onRetry?: () => void
  }) {
  const { t } = useTranslation()
  const index = useAgentNavigationIndex(onLoadNavigation, navigationVersion)
  const rail = useRef<HTMLDivElement>(null)
  const previous = useRef<{ id?: string; offset: number }>({ offset: 0 })
  const [activeId, setActiveId] = useState<string>()
  const [focusId, setFocusId] = useState<string>()
  const [hovered, setHovered] = useState<{ entry: AgentNavigationEntry; top: number; immediate: boolean }>()
  const previewId = useId()
  const items = index.page?.items ?? emptyEntries
  const initial = useRef(true)
  const locate = useRef(index.locate); locate.current = index.locate
  const activeAnchor = useRef<string | undefined>(undefined)
  const initialSync = useRef(false)
  const visibleSequence = useRef<number | undefined>(undefined)
  const hoveredPosition = hovered ? items.findIndex(entry => entry.id === hovered.entry.id) : -1

  useEffect(() => {
    const element = viewport.current
    if (!element) return
    let frame: number | undefined
    const update = (allowLocate = false) => {
      frame = undefined
      const top = element.getBoundingClientRect().top + 32
      const messages = [...element.querySelectorAll<HTMLElement>('[data-agent-message]')]
      const visible = messages.find(node => node.getBoundingClientRect().bottom > top)
      const sequence = Number(visible?.dataset.agentSequence)
      if (!sequence) return
      const moved = visibleSequence.current !== sequence
      visibleSequence.current = sequence
      const current = items
      const active = [...current].reverse().find(entry => entry.sequence <= sequence)
      setActiveId(active?.id)
      const anchor = visible?.dataset.agentMessage
      const user = messages.filter(node => node.dataset.agentRole === 'user' && Number(node.dataset.agentSequence) <= sequence).pop()
      if ((allowLocate || moved) && current.length && (sequence < current[0]!.sequence || user && !current.some(entry => entry.id === user.dataset.agentMessage))
        && anchor && activeAnchor.current !== anchor) {
        activeAnchor.current = anchor; void locate.current(anchor)
      }
    }
    const scroll = () => { if (frame === undefined) frame = requestAnimationFrame(() => update(true)) }
    update(!initialSync.current && items.length > 0)
    if (items.length) initialSync.current = true
    element.addEventListener('scroll', scroll, { passive: true })
    return () => { element.removeEventListener('scroll', scroll); if (frame !== undefined) cancelAnimationFrame(frame) }
  }, [viewport, items, messageWindowKey])

  useLayoutEffect(() => {
    const element = rail.current
    if (!element || !items.length) return
    if (initial.current) { element.scrollTop = element.scrollHeight; initial.current = false }
    else {
      const anchor = [...element.querySelectorAll<HTMLElement>('[data-navigation-id]')].find(node => node.dataset.navigationId === previous.current.id)
      if (anchor) element.scrollTop += anchor.offsetTop - element.scrollTop - previous.current.offset
    }
    const anchor = [...element.querySelectorAll<HTMLElement>('[data-navigation-id]')].find(node => node.offsetTop + node.offsetHeight > element.scrollTop)
    previous.current = { id: anchor?.dataset.navigationId, offset: (anchor?.offsetTop ?? 0) - element.scrollTop }
  }, [items])

  useLayoutEffect(() => {
    const element = rail.current
    const tick = element && [...element.querySelectorAll<HTMLElement>('[data-navigation-id]')].find(node => node.dataset.navigationId === activeId)
    if (!element || !tick) return
    if (tick.offsetTop < element.scrollTop) element.scrollTop = tick.offsetTop
    else if (tick.offsetTop + tick.offsetHeight > element.scrollTop + element.clientHeight) element.scrollTop = tick.offsetTop + tick.offsetHeight - element.clientHeight
  }, [activeId])

  const cleanup = useRef(onCancelNavigation); cleanup.current = onCancelNavigation
  useEffect(() => () => { cleanup.current?.() }, [])
  const show = (entry: AgentNavigationEntry, element: HTMLElement, immediate: boolean) => {
    const outer = element.closest('nav')?.getBoundingClientRect()
    const bounds = element.getBoundingClientRect()
    const top = Math.max(0, Math.min((outer?.height ?? 200) - agentNavigationPreviewHeight,
      bounds.top + bounds.height / 2 - (outer?.top ?? 0) - agentNavigationPreviewHeight / 2))
    setHovered(current => ({ entry, top, immediate: current?.entry.id === entry.id ? current.immediate : immediate }))
  }
  const remember = () => {
    const element = rail.current
    if (!element) return
    const anchor = [...element.querySelectorAll<HTMLElement>('[data-navigation-id]')].find(node => node.offsetTop + node.offsetHeight > element.scrollTop)
    previous.current = { id: anchor?.dataset.navigationId, offset: (anchor?.offsetTop ?? 0) - element.scrollTop }
    const focused = document.activeElement
    if (hovered?.immediate && focused instanceof HTMLElement && focused.dataset.navigationId === hovered.entry.id) show(hovered.entry, focused, true)
    else setHovered(undefined)
  }
  const hidden = Boolean(index.page && !items.length && !index.failed && !index.loading)
  const scrollWithWheel = useEffectEvent((event: WheelEvent) => {
    const element = rail.current
    if (!element || event.ctrlKey || !event.deltaY || !Number.isFinite(event.deltaY)) return
    // 短列表没有原生滚动事件，仍需按滚轮方向分页；边界处也不把滚动传给正文。
    event.preventDefault(); event.stopPropagation()
    const scale = event.deltaMode === 1 ? 12 : event.deltaMode === 2 ? element.clientHeight : 1
    element.scrollTop += event.deltaY * scale
    remember()
    if (index.loading || index.failed) return
    if (event.deltaY < 0 && element.scrollTop < 24 && index.page?.has_older) void index.more('before')
    else if (event.deltaY > 0 && element.scrollHeight - element.scrollTop - element.clientHeight < 24 && index.page?.has_newer) void index.more('after')
  })
  useEffect(() => {
    const element = rail.current
    if (!element) return
    element.addEventListener('wheel', scrollWithWheel, { passive: false })
    return () => element.removeEventListener('wheel', scrollWithWheel)
  }, [hidden])
  if (hidden) return null
  return <nav className={styles.navigation} aria-label={t('agentNavigation.label')} aria-busy={index.loading}
    onMouseLeave={() => setHovered(undefined)}
    onBlur={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setHovered(undefined) }}
    onKeyDown={event => {
      if (event.key !== 'Escape') return
      if (hovered && event.target instanceof HTMLElement && !event.target.dataset.navigationId) {
        const tick = [...rail.current?.querySelectorAll<HTMLElement>('[data-navigation-id]') ?? []].find(node => node.dataset.navigationId === hovered.entry.id)
        tick?.focus({ preventScroll: true })
      }
      setHovered(undefined)
    }}>
    <div className={styles.track}>
      <div ref={rail} className={styles.rail} onScroll={remember}>
        {!items.length && index.loading && <div className={styles['index-loading']} role="status" aria-label={t('agentNavigation.indexLoading')}>
          {Array.from({ length: 48 }, (_, position) => <span key={position} aria-hidden="true" />)}
        </div>}
        {items.map((entry, position) => <button key={entry.id} type="button" data-navigation-id={entry.id}
          data-distance={hoveredPosition >= 0 ? Math.min(Math.abs(position - hoveredPosition), 4) : undefined}
          tabIndex={entry.id === (items.some(item => item.id === focusId) ? focusId : activeId ?? items[items.length - 1]?.id) ? 0 : -1}
          className={`${styles.tick} ${activeId === entry.id ? styles.current : ''}`}
          aria-label={entry.question || t('agentNavigation.attachment')} aria-current={activeId === entry.id ? 'location' : undefined}
          aria-describedby={hovered?.entry.id === entry.id ? previewId : undefined} aria-busy={busy === entry.id}
          onPointerDown={event => { event.preventDefault(); event.currentTarget.focus({ preventScroll: true }) }}
          onMouseEnter={event => show(entry, event.currentTarget, false)}
          onFocus={event => { setFocusId(entry.id); show(entry, event.currentTarget, true) }}
          onClick={() => { setHovered(undefined); onNavigate(entry) }}
          onKeyDown={event => {
            if (event.key === 'Escape') { setHovered(undefined); return }
            const offset = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
            const target = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : position + offset
            if (!offset && !['Home', 'End'].includes(event.key)) return
            event.preventDefault()
            const next = rail.current?.querySelectorAll<HTMLButtonElement>('[data-navigation-id]')[target]
            if (next && rail.current) {
              next.focus({ preventScroll: true })
              const element = rail.current
              if (next.offsetTop < element.scrollTop) element.scrollTop = next.offsetTop
              else if (next.offsetTop + next.offsetHeight > element.scrollTop + element.clientHeight) element.scrollTop = next.offsetTop + next.offsetHeight - element.clientHeight
            }
            else if (offset && !index.loading && (offset < 0 ? index.page?.has_older : index.page?.has_newer)) void index.more(offset < 0 ? 'before' : 'after')
          }}><span /></button>)}
      </div>
      {index.failed || error ? <button type="button" className={styles.feedback} data-state="error" aria-label={t('agentNavigation.retry')} title={t('agentNavigation.failed')} onClick={() => { if (error && !index.failed) onRetry?.(); else void index.retry() }}><RotateCcw size={12} /></button>
        : items.length > 0 && index.loading && <span className={styles.feedback} role="status" aria-label={t('agentNavigation.indexLoading')}><LoaderCircle className={styles.loading} size={12} /></span>}
    </div>
    {hovered && <AgentNavigationPreview id={previewId} entry={hovered.entry} top={hovered.top} immediate={hovered.immediate}
      version={navigationVersion} load={onLoadNavigationPreview} />}
  </nav>
}
