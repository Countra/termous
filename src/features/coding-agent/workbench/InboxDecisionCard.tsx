import { useEffect, useId, useRef, useState } from 'react'
import { Alert, Button } from 'antd'
import { ClipboardCheck, FileText, MessageSquare, Activity } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useTranslation } from 'react-i18next'
import { cardInteraction, type InboxCard, type InboxCommand, type InboxOperation } from '#common/coding-workbench'
import { CodingAgentPlanDecision } from '../ui/composer/CodingAgentPlanDecision'
import { CodingAgentQuestions } from '../ui/interactions/CodingAgentQuestions'
import { CodingAgentInteraction } from '../ui/CodingAgentInteraction'
import timeline from '../ui/timeline/CodingAgentTimeline.module.scss'
import styles from './CodingWorkbenchInbox.module.scss'

type SendDecision = (id: string, command: InboxCommand) => Promise<void>

export interface DecisionSubmission {
  id: string
  action: string
  ticket?: string
  payload?: string
  state: 'sending' | 'submitted' | 'retry'
}

export function InboxDecisionCard({ card, context, send, operations, submission, updateSubmission }: {
  card: InboxCard; context?: string; send: SendDecision; operations: InboxOperation[]
  submission?: DecisionSubmission
  updateSubmission: (update: (current?: DecisionSubmission) => DecisionSubmission | undefined) => void
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const [feedback, setFeedback] = useState('')
  const [editing, setEditing] = useState(true)
  const [error, setError] = useState('')
  const [, tick] = useState(0)
  const locked = useRef(false)
  const interaction = cardInteraction(card)
  const operation = submission && operations.find(op => op.host === card.host && op.operation_id === submission.id)
  const rejected = operation && ['failed', 'expired', 'cancelled'].includes(operation.state)
  const pending = card.status === 'pending' && !!card.decisions?.length
  const needsRefresh = !card.ticket || !card.expires_at || card.expires_at <= Date.now() / 1000
  const busy = submission?.state === 'sending'
  const waiting = !!submission && !rejected && (submission.state === 'submitted' || !!operation)
    && (submission.action !== 'refresh' || submission.ticket === card.ticket)
  useEffect(() => {
    if (!card.expires_at || !pending) return
    const delay = card.expires_at * 1000 - Date.now()
    if (delay <= 0) return
    const timer = setTimeout(() => tick(value=>value+1),delay+10)
    return () => clearTimeout(timer)
  },[card.expires_at,pending])
  const Icon = card.kind === 'plan' ? ClipboardCheck : card.kind === 'final' ? FileText : card.kind === 'progress' ? Activity : MessageSquare
  const kind = card.kind === 'plan' ? 'Plan'
    : t(card.kind === 'final' ? 'codingAgent.workbench.final'
      : card.kind === 'progress' ? 'codingAgent.workbench.progress'
      : card.kind === 'questions' ? 'codingAgent.workbench.questions' : 'codingAgent.workbench.decision')
  async function respond(action: string, text?: string, answers?: Record<string, string[]>) {
    if (locked.current || busy || waiting) return
    if (action !== 'refresh' && (!card.decisions?.includes(action) || !card.ticket || !card.expires_at || card.expires_at <= Date.now() / 1000)) {
      throw new Error(t('codingAgent.workbench.refreshBeforeDecision'))
    }
    const command: InboxCommand = {
      grant: card.grant, engine: card.engine, source: card.source,
      generation: card.generation, session: card.session, turn: card.turn, item: card.item,
      action, text, answers, ticket: action === 'refresh' ? undefined : card.ticket, digest: card.digest
    }
    const payload = JSON.stringify(command)
    const id = !rejected && submission?.payload === payload ? submission.id : crypto.randomUUID()
    const attempt: DecisionSubmission = { id, action, ticket: card.ticket, payload, state: 'sending' }
    locked.current = true
    updateSubmission(() => attempt)
    setError('')
    try {
      await send(id, command)
      updateSubmission(current => current === attempt ? { id, action, ticket: attempt.ticket, state: 'submitted' } : current)
      if (action !== 'refresh') setFeedback('')
    } catch (error) {
      updateSubmission(current => current === attempt ? { ...attempt, state: 'retry' } : current)
      throw error
    } finally {
      locked.current = false
    }
  }
  const report = (e: unknown) => setError(e instanceof Error ? e.message : String(e))
  return <article className={styles.card} aria-labelledby={titleId}>
    <header className={styles['card-header']}>
      <span className={styles['record-icon']}><Icon size={16} aria-hidden="true" /></span>
      <div className={styles['card-title']}>
        <h2 id={titleId}>{card.title || card.session}</h2>
        {context && <span>{context}</span>}
      </div>
      <span className={styles['card-kind']}>{kind}</span>
    </header>
    {card.text && <div className={`${timeline.markdown} ${styles['card-content']}`}><ReactMarkdown remarkPlugins={[remarkGfm]}
      components={{ img: ({ alt }) => <span>{alt}</span>, a: ({ children }) => <span>{children}</span> }}>{card.text}</ReactMarkdown></div>}
    {error && <Alert type="warning" title={error} />}
    {rejected && <small className={styles['card-status']} role="status">{operation.code || operation.state}</small>}
    {pending && waiting && <p className={styles['card-status']} role="status">{t(operation?.state === 'uncertain'
      ? 'codingAgent.workbench.deliveryStates.uncertain' : 'codingAgent.workbench.awaitingConfirmation')}</p>}
    {pending && !waiting && needsRefresh && <div className={styles['card-actions']}>
      <Button size="small" loading={busy} onClick={() => void respond('refresh').catch(report)}>{t('codingAgent.workbench.refreshDecision')}</Button>
    </div>}
    {pending && <div className={styles['card-actions']} hidden={waiting || needsRefresh}>
      {card.kind === 'plan' ? editing ? <CodingAgentPlanDecision disabled={busy || waiting || needsRefresh} canImplement={card.decisions!.includes('implement')} text={feedback}
          onTextChange={setFeedback} implement={() => void respond('implement').catch(report)} refine={() => void respond('refine', feedback.trim()).catch(report)} dismiss={() => setEditing(false)} />
          : <Button size="small" onClick={() => setEditing(true)}>{t('codingAgent.workbench.reviewPlan')}</Button>
          : card.kind === 'questions' && interaction.questions.length && card.decisions!.includes('submit')
            ? <CodingAgentQuestions key={rejected ? operation.operation_id : ''} inline value={interaction}
              disabled={busy || waiting || needsRefresh} answer={fields => respond('submit', undefined, fields)} onError={setError} />
            : <CodingAgentInteraction value={interaction} disabled={busy || waiting || needsRefresh} answer={(decision, fields) => respond(decision, undefined, fields)} onError={setError} />}
    </div>}
  </article>
}
