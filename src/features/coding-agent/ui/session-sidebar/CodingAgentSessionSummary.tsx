import { useContext, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Bot, ChevronRight, Lightbulb, List } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentItem } from '#common/coding-agent'
import { subagentGroup } from '../../model/useSubagents'
import { CodingAgentPopover } from '../primitives/CodingAgentPopover'
import { CodingAgentToolbarTooltip } from '../primitives/CodingAgentToolbarTooltip'
import { CodingAgentSubagentContext, SUBAGENTS_TAB } from '../subagents/subagentContext'
import { subagentColor } from '../subagents/subagentPresentation'
import { CodingAgentSessionSidebarContext } from './sessionSidebarContext'
import styles from './CodingAgentSessionSummary.module.scss'

function planExcerpt(text: string) {
  const firstLine = text.split('\n').find(line => line.trim())
  return firstLine?.trim().replace(/^(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+)/u, '').replace(/(?:\*\*|__)/gu, '').slice(0, 180)
}

export function CodingAgentSessionSummary({ plan }: { plan?: CodingAgentItem }) {
  const { t } = useTranslation()
  const sidebar = useContext(CodingAgentSessionSidebarContext)
  const subagents = useContext(CodingAgentSubagentContext)
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  const planHeading = `${id}-plan`
  const subagentHeading = `${id}-subagents`
  const title = t('codingAgent.sessionSummary.title')
  const members = [...(subagents?.agents.values() ?? [])]
  const working = members.filter(member => subagentGroup(member.state) === 'active')
  const ended = members.filter(member => subagentGroup(member.state) === 'ended').length
  const agents = working.length ? working : members
  const memberStatus = [
    working.length ? t('codingAgent.sessionSummary.working', { count: working.length }) : '',
    ended ? t('codingAgent.sessionSummary.ended', { count: ended }) : '',
  ].filter(Boolean).join(' · ') || t('codingAgent.sessionSummary.agents', { count: members.length })

  function openPage(key: string) {
    if (!trigger.current) return
    setOpen(false)
    if (key === SUBAGENTS_TAB) subagents?.select(undefined)
    sidebar?.openTab(key, trigger.current)
  }

  function closeOnEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape' || !open) return
    event.stopPropagation()
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  return <CodingAgentPopover id={`${id}-popover`} open={open} onOpenChange={setOpen} trigger="click" placement="bottomRight"
    afterOpenChange={visible => {
      const node = panel.current
      if (visible && node && !node.contains(document.activeElement)) {
        (node.querySelector('button') ?? node).focus({ preventScroll: true })
      }
    }}
    destroyOnHidden content={<div id={id} role="dialog" aria-label={title} tabIndex={-1}
      className={styles.summary} ref={panel} onKeyDown={closeOnEscape}>
      <section className={styles.section} aria-labelledby={planHeading}>
        <h3 id={planHeading}>{t('codingAgent.sessionSummary.plan')}</h3>
        {plan ? (
          <button type="button" className={styles.row} onClick={() => openPage('plan')}>
            <span className={styles['row-icon']} aria-hidden="true"><Lightbulb size={16} strokeWidth={1.7} /></span>
            <span className={styles.label}>{planExcerpt(plan.text) || t('codingAgent.sessionSummary.plan')}</span>
            <ChevronRight size={14} className={styles.chevron} aria-hidden="true" />
          </button>
        ) : <p className={styles.empty}>
          <span className={styles['row-icon']} aria-hidden="true"><Lightbulb size={16} strokeWidth={1.7} /></span>
          {t('codingAgent.sessionSummary.emptyPlan')}
        </p>}
      </section>
      <section className={styles.section} aria-labelledby={subagentHeading}>
        <h3 id={subagentHeading}>{t('codingAgent.subagent.title')}</h3>
        {members.length > 0 ? (
          <button type="button" className={styles.row} onClick={() => openPage(SUBAGENTS_TAB)}>
            <span className={styles.agents} aria-hidden="true">
              {agents.slice(0, 3).map(agent => <span key={agent.id} className={styles['agent-icon']} data-tone={subagentColor(agent.id)}>
                <Bot size={14} strokeWidth={1.7} />
              </span>)}
            </span>
            <span className={styles.label}>{memberStatus}</span>
            <ChevronRight size={14} className={styles.chevron} aria-hidden="true" />
          </button>
        ) : <p className={styles.empty}>
          <span className={styles['row-icon']} aria-hidden="true"><Bot size={16} strokeWidth={1.7} /></span>
          {t('codingAgent.sessionSummary.emptySubagents')}
        </p>}
      </section>
    </div>}>
    <CodingAgentToolbarTooltip id={`${id}-hint`} title={title} disabled={open}>
      <button ref={trigger} type="button" className={styles.trigger} aria-label={title}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} onKeyDown={closeOnEscape}>
        <List size={16} strokeWidth={1.65} aria-hidden="true" />
      </button>
    </CodingAgentToolbarTooltip>
  </CodingAgentPopover>
}
