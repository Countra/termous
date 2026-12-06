import { Button } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentScope, CodingAgentSubagent } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { FeedbackMessage } from '#shared/ui'
import type { SubagentEvents } from '../../model/subagentEvents'
import { useSubagentTranscript } from '../../model/useSubagentTranscript'
import { CodingAgentTimeline } from '../timeline/CodingAgentTimeline'
import styles from './CodingAgentSubagents.module.scss'

export type SubagentReadGateway = Pick<CodingAgentGateway, 'subagents' | 'history' | 'image' | 'fileDiff'>

export function CodingAgentSubagentDetail({ api, scope, agent, root, events, refresh, showReasoning }: {
  api: SubagentReadGateway; scope: CodingAgentScope; agent: CodingAgentSubagent; root: string; events: SubagentEvents; refresh: number; showReasoning?: boolean
}) {
  const { t } = useTranslation()
  const state = useSubagentTranscript(api, scope, agent.id, root, events, refresh)
  const history = state.history
  return <>
    {(history?.live_only || agent.ephemeral) && <p className={styles.notice}>{t('codingAgent.subagent.liveOnly')}</p>}
    {state.failure === 'head' && <FeedbackMessage type="warning" title={t('codingAgent.subagent.historyError')}
      action={<Button size="small" onClick={state.retryHead}>{t('codingAgent.diagnostic.retryRead')}</Button>} />}
    <CodingAgentTimeline api={api} scope={scope} session={agent.id} directory={agent.directory}
      history={history} reading={!!state.reading} older={state.older}
      olderStatus={state.reading === 'older' ? 'loading' : state.failure === 'older' ? 'failed' : undefined}
      activeTurnId={agent.state === 'running' ? agent.turn_id : undefined} failed={agent.state === 'failed'}
      emptyDescription={t('codingAgent.subagent.emptyHistory')} historyUnavailable={state.failure === 'head'} showReasoningSummaries={showReasoning} />
  </>
}
