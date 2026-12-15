import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button, Spin } from 'antd'
import { ArrowLeft, Bot, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { effortName } from '../../model/reasoning'
import { codingAgentEngineId, type CodingAgentScope, type CodingAgentSubagent } from '#common/coding-agent'
import { FeedbackMessage } from '#shared/ui'
import type { SubagentEvents } from '../../model/subagentEvents'
import { subagentGroup, useSubagents } from '../../model/useSubagents'
import { formatWorkDuration } from '../../model/turnPresentation'
import { CodingAgentSubagentDetail, type SubagentReadGateway } from './CodingAgentSubagentDetail'
import { CodingAgentSubagentContext } from './subagentContext'
import { subagentColor, subagentName } from './subagentPresentation'
import styles from './CodingAgentSubagents.module.scss'

export function CodingAgentSubagents({ api, scope, root, events, showReasoning, children }: {
  api: SubagentReadGateway
  scope: CodingAgentScope
  root: string
  events: SubagentEvents
  showReasoning?: boolean
  children: (content: ReactNode, onClose: () => void) => ReactNode
}) {
  const engine = codingAgentEngineId(scope)
  const stableScope = useMemo(() => ({ engine_id: engine, source_id: scope.source_id, generation: scope.generation }), [engine, scope.source_id, scope.generation])
  const roster = useSubagents(api, stableScope, root, events)
  const [selectedId, select] = useState<string>()
  const panel = <SubagentPanel api={api} scope={stableScope} root={root} roster={roster} selectedId={selectedId}
    select={select} events={events} showReasoning={showReasoning} />
  return <CodingAgentSubagentContext.Provider value={{ agents: roster.agents, select }}>
    {children(panel, () => select(undefined))}
  </CodingAgentSubagentContext.Provider>
}

function SubagentPanel({ api, scope, root, roster, events, selectedId, select, showReasoning }: {
  api: SubagentReadGateway
  scope: CodingAgentScope
  roster: ReturnType<typeof useSubagents>
  root: string
  events: SubagentEvents
  selectedId?: string
  select: (id?: string) => void
  showReasoning?: boolean
}) {
  const { t, i18n } = useTranslation()
  const selected = selectedId ? roster.agents.get(selectedId) : undefined
  const surface = useRef<HTMLDivElement>(null)
  const returnRow = useRef<string>(undefined)

  useLayoutEffect(() => {
    const root = surface.current
    if (!root || !selectedId && !returnRow.current) return
    const row = !selectedId && [...root.querySelectorAll<HTMLElement>('[data-subagent-id]')]
      .find(element => element.dataset.subagentId === returnRow.current)
    if (!selectedId) returnRow.current = undefined
    ;(row || root.querySelector<HTMLElement>('[data-session-sidebar-initial-focus]'))?.focus({ preventScroll: true })
  }, [selectedId])

  const fallback = t('codingAgent.subagent.fallbackName')
  const title = subagentName(selected, fallback)
  const status = selected ? t(`codingAgent.subagent.state.${selected.state}`, { defaultValue: t('codingAgent.subagent.state.unknown') }) : undefined
  return <div className={styles.surface} ref={surface}>
    {selectedId && <header className={styles.header}>
      <Button type="text" size="small" data-session-sidebar-initial-focus="" aria-label={t('codingAgent.subagent.back')}
        icon={<ArrowLeft size={16} aria-hidden="true" />} onClick={() => { returnRow.current = selectedId; select(undefined) }} />
      {selected && <Bot size={18} className={styles.avatar} data-tone={subagentColor(selected.id)} aria-hidden="true" />}
      <div className={styles.heading}>
        <h2 title={title}>{title}</h2>
        {selected && <span>{[status, selected.model, selected.effort && effortName(t, selected.effort)].filter(Boolean).join(' · ')}</span>}
      </div>
    </header>}
    {selected ? <CodingAgentSubagentDetail key={selected.id} api={api} scope={scope} root={root} agent={selected}
      events={events} refresh={roster.refresh} showReasoning={showReasoning} />
      : <div className={styles.list} aria-busy={roster.loading} tabIndex={-1}
        data-session-sidebar-initial-focus={!selectedId ? '' : undefined}>
        {roster.coverage === 'observed' && <p className={styles.notice}>{t('codingAgent.subagent.observed')}</p>}
        {roster.failed && <FeedbackMessage type="warning" title={t('codingAgent.subagent.listError')}
          action={<Button size="small" onClick={() => void roster.load()}>{t('codingAgent.diagnostic.retryRead')}</Button>} />}
        {selectedId ? !roster.loading && <p className={styles.notice}>{t('codingAgent.subagent.unavailable')}</p>
          : <SubagentList agents={[...roster.agents.values()]} locale={i18n?.language} select={select} />}
        {roster.loading && <div className={styles.loading}><Spin size="small" aria-label={t('codingAgent.loading')} /></div>}
        {!selectedId && !roster.loading && !roster.failed && !roster.agents.size &&
          <p className={styles.notice}>{t('codingAgent.subagent.emptyList')}</p>}
        {!selectedId && roster.next && <Button type="text" block disabled={roster.loading} onClick={() => void roster.load(roster.next)}>{t('codingAgent.more')}</Button>}
      </div>}
  </div>
}

function SubagentList({ agents, locale, select }: { agents: CodingAgentSubagent[]; locale?: string; select: (id: string) => void }) {
  const { t } = useTranslation()
  const [now, setNow] = useState(Date.now)
  const ticking = agents.some(agent => !!agent.started_at && subagentGroup(agent.state) === 'active')
  useEffect(() => {
    if (!ticking) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [ticking])
  return (['active', 'ended', 'unknown'] as const).map(group => {
    const rows = agents.filter(agent => subagentGroup(agent.state) === group)
    if (!rows.length) return null
    rows.sort((a, b) => group === 'ended' ? (b.finished_at ?? 0) - (a.finished_at ?? 0) : (a.started_at ?? 0) - (b.started_at ?? 0))
    const label = t(`codingAgent.subagent.group.${group}`, { count: rows.length })
    return <section key={group} aria-label={label} className={styles.group}>
      <h3>{label}</h3>
      {rows.map(agent => <button key={agent.id} type="button" data-subagent-id={agent.id} className={styles.row} onClick={() => select(agent.id)}>
        <Bot size={17} className={styles.avatar} data-tone={subagentColor(agent.id)} aria-hidden="true" />
        <span className={styles['row-body']}>
          <strong>{subagentName(agent, t('codingAgent.subagent.fallbackName'))}</strong>
          <span title={agent.activity}>{group === 'active' && agent.state === 'running' && agent.activity
            ? agent.activity : t(`codingAgent.subagent.state.${agent.state}`, { defaultValue: t('codingAgent.subagent.state.unknown') })}</span>
        </span>
        {group === 'active' && !!agent.started_at && <span className={styles.time}>{formatWorkDuration(Math.max(0, now - agent.started_at * 1000), locale)}</span>}
        {group === 'ended' && !!agent.finished_at && <time className={styles.time} dateTime={new Date(agent.finished_at * 1000).toISOString()}>
          {new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(agent.finished_at * 1000)}
        </time>}
        <ChevronRight size={14} aria-hidden="true" />
      </button>)}
    </section>
  })
}
