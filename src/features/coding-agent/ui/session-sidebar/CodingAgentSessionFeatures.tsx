import type { ReactNode } from 'react'
import { Lightbulb, Workflow } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentItem, CodingAgentScope } from '#common/coding-agent'
import { transcriptKey } from '#entities/coding-agent'
import type { SubagentEvents } from '../../model/subagentEvents'
import type { SubagentReadGateway } from '../subagents/CodingAgentSubagentDetail'
import { CodingAgentSubagents } from '../subagents/CodingAgentSubagents'
import { SUBAGENTS_TAB } from '../subagents/subagentContext'
import { CodingAgentSessionSidebar, type CodingAgentSidebarTab } from './CodingAgentSessionSidebar'
import { CodingAgentSessionSummary } from './CodingAgentSessionSummary'
import { CodingAgentPlanPage } from './CodingAgentPlanPage'
import styles from './CodingAgentSessionSidebar.module.scss'

interface SessionFeaturesProps {
  api: SubagentReadGateway; scope: CodingAgentScope; root: string; events: SubagentEvents
  subagents: boolean; showReasoning?: boolean; directory?: string; plan?: CodingAgentItem
  header?: ReactNode; children: ReactNode
}

export function CodingAgentSessionFeatures(props: SessionFeaturesProps) {
  const { scope, root, header, children } = props
  if (!root) return <div className={styles.frame}><header className={styles.header}>{header}</header>{children}</div>
  return <LocalSessionFeatures key={transcriptKey(scope, root)} {...props} />
}

function LocalSessionFeatures({ api, scope, root, events, subagents, showReasoning, directory, plan, header, children }: SessionFeaturesProps) {
  const { t } = useTranslation()
  const planTab: CodingAgentSidebarTab | undefined = plan && {
    key: 'plan', title: t('codingAgent.sessionSummary.plan'), icon: <Lightbulb size={15} aria-hidden="true" />,
    content: <CodingAgentPlanPage api={api} scope={scope} session={root} directory={directory} plan={plan} />,
  }
  const renderSidebar = (subagentTab?: CodingAgentSidebarTab) => <CodingAgentSessionSidebar
    tabs={[...(planTab ? [planTab] : []), ...(subagentTab ? [subagentTab] : [])]}
    header={header} summary={<CodingAgentSessionSummary plan={plan} />}>
    {children}
  </CodingAgentSessionSidebar>

  if (!subagents || !api.subagents) return renderSidebar()
  return <CodingAgentSubagents api={api} scope={scope} root={root} events={events} showReasoning={showReasoning}>
    {(content, onClose) => renderSidebar({
      key: SUBAGENTS_TAB, title: t('codingAgent.subagent.title'), icon: <Workflow size={15} aria-hidden="true" />, content, onClose,
    })}
  </CodingAgentSubagents>
}
