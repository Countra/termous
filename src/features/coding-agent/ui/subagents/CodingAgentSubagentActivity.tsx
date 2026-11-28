import { useContext } from 'react'
import { Bot, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentItem, CodingAgentSubagentActivity as Activity } from '#common/coding-agent'
import { CodingAgentSessionSidebarContext } from '../session-sidebar/sessionSidebarContext'
import { CodingAgentSubagentContext, SUBAGENTS_TAB } from './subagentContext'
import { subagentColor, subagentName } from './subagentPresentation'
import styles from './CodingAgentSubagents.module.scss'

export function CodingAgentSubagentActivity({ items }: { items: CodingAgentItem[] }) {
  const values = new Map(items.flatMap(item => item.subagent_activity ?? []).map(agent => [agent.id, agent]))
  const groups = new Map<string, Activity[]>()
  for (const agent of values.values()) {
    const group = groups.get(agent.state)
    if (group) group.push(agent)
    else groups.set(agent.state, [agent])
  }
  return [...groups].map(([state, agents]) => <ActivityRow key={state} agents={agents} />)
}

function ActivityRow({ agents }: { agents: Activity[] }) {
  const subagents = useContext(CodingAgentSubagentContext)
  const sidebar = useContext(CodingAgentSessionSidebarContext)
  const interactive = !!subagents && !!sidebar
  const { t, i18n } = useTranslation()
  const name = t('codingAgent.subagent.fallbackName')
  const label = agents.map(agent => subagentName(subagents?.agents.get(agent.id), name)).join(i18n?.language?.startsWith('zh') ? '、' : ', ')
  const state = agents[0].state
  const text = t(`codingAgent.subagent.activity.${state}`, { names: label, defaultValue: label })
  const contents = <>
    <span className={styles.icons} aria-hidden="true">{agents.slice(0, 4).map(agent => <Bot key={agent.id} size={15} className={styles.avatar} data-tone={subagentColor(agent.id)} />)}</span>
    <span className={styles['activity-label']}>{text}</span>
    {interactive && <ChevronRight size={13} aria-hidden="true" />}
  </>
  return interactive
    ? <button type="button" className={styles.activity} aria-controls={sidebar.visible ? sidebar.id : undefined}
      onClick={event => {
        subagents.select(agents.length === 1 ? agents[0].id : undefined)
        sidebar.openTab(SUBAGENTS_TAB, event.currentTarget)
      }}>{contents}</button>
    : <div className={styles.activity}>{contents}</div>
}
