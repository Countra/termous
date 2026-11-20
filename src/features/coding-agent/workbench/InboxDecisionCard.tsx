import { useEffect, useRef, useState } from 'react'
import { Alert, Button } from 'antd'
import { ClipboardCheck, FileText, MessageSquare, Activity } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { cardInteraction, type InboxCard, type InboxCommand, type InboxOperation } from '#common/coding-workbench'
import { CodingAgentPlanDecision } from '../ui/composer/CodingAgentPlanDecision'
import { CodingAgentQuestions } from '../ui/interactions/CodingAgentQuestions'
import { CodingAgentInteraction } from '../ui/CodingAgentInteraction'
import timeline from '../ui/timeline/CodingAgentTimeline.module.scss'
import styles from './Workbench.module.scss'

type SendDecision = (id: string, command: InboxCommand) => Promise<void>

export function InboxDecisionCard({ card, zh, send, operations }: {
  card: InboxCard; zh: boolean; send: SendDecision; operations: InboxOperation[]
}) {
  const [feedback, setFeedback] = useState('')
  const [editing, setEditing] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState<{ id:string; action:string; ticket?:string }>()
  const [, tick] = useState(0)
  const locked = useRef(false)
  const previous = useRef<{ payload: string; id: string }>(undefined)
  const interaction = cardInteraction(card)
  const operation = operations.find(op => op.host === card.host && op.operation_id === submitted?.id)
  const rejected = operation && ['failed', 'expired', 'cancelled'].includes(operation.state)
  const pending = card.status === 'pending' && !!card.decisions?.length
  const needsRefresh = !card.ticket || !card.expires_at || card.expires_at <= Date.now() / 1000
  const waiting = !!submitted && !rejected && (submitted.action !== 'refresh' || submitted.ticket === card.ticket)
  useEffect(() => {
    if (!card.expires_at || !pending) return
    const delay = card.expires_at * 1000 - Date.now()
    if (delay <= 0) return
    const timer = setTimeout(() => tick(value=>value+1),delay+10)
    return () => clearTimeout(timer)
  },[card.expires_at,pending])
  const Icon = card.kind === 'plan' ? ClipboardCheck : card.kind === 'final' ? FileText : card.kind === 'progress' ? Activity : MessageSquare
  async function respond(action: string, text?: string, answers?: Record<string, string[]>) {
    if (locked.current || waiting) return
    if (action !== 'refresh' && (!card.decisions?.includes(action) || !card.ticket || !card.expires_at || card.expires_at <= Date.now() / 1000)) {
      throw new Error(zh ? '请刷新后再确认' : 'Refresh before confirming')
    }
    const command: InboxCommand = {
      grant: card.grant, engine: card.engine, source: card.source,
      generation: card.generation, session: card.session, turn: card.turn, item: card.item,
      action, text, answers, ticket: action === 'refresh' ? undefined : card.ticket, digest: card.digest
    }
    const payload = JSON.stringify(command)
    const id = !rejected && previous.current?.payload === payload ? previous.current.id : crypto.randomUUID()
    previous.current = { payload, id }
    locked.current = true
    setBusy(true)
    setError('')
    try {
      await send(id, command)
      previous.current = undefined
      setSubmitted({id,action,ticket:card.ticket})
      if(action !== 'refresh') setFeedback('')
    } finally { locked.current = false; setBusy(false) }
  }
  const report = (e: unknown) => setError(e instanceof Error ? e.message : String(e))
  return <article className={styles.card}>
    <header><Icon size={16} aria-hidden="true" /><strong>{card.title || card.session}</strong>
      <small>{card.kind === 'plan' ? 'Plan' : card.kind === 'final' ? (zh ? '最终回复' : 'Final response') : card.kind === 'progress' ? (zh ? '进行中' : 'In progress') : (zh ? '确认' : 'Decision')}</small></header>
    {card.text && <div className={timeline.markdown}><ReactMarkdown remarkPlugins={[remarkGfm]}
      components={{ img: ({ alt }) => <span>{alt}</span>, a: ({ children }) => <span>{children}</span> }}>{card.text}</ReactMarkdown></div>}
    {error && <Alert type="warning" title={error} />}
    {rejected && <small role="status">{operation.code || operation.state}</small>}
    {pending && waiting && <p role="status">{operation?.state === 'uncertain' ? (zh ? '结果待核对' : 'Outcome unknown') : (zh ? '已提交，等待主机确认' : 'Submitted · awaiting host')}</p>}
    {pending && !waiting && needsRefresh && <Button size="small" loading={busy} onClick={() => void respond('refresh').catch(report)}>{zh ? '刷新待办' : 'Refresh decision'}</Button>}
    {pending && <div hidden={waiting || needsRefresh}>
      {card.kind === 'plan' ? editing ? <CodingAgentPlanDecision disabled={busy || waiting || needsRefresh} canImplement={card.decisions!.includes('implement')} text={feedback}
          onTextChange={setFeedback} implement={() => void respond('implement').catch(report)} refine={() => void respond('refine', feedback.trim()).catch(report)} dismiss={() => setEditing(false)} />
          : <Button size="small" onClick={() => setEditing(true)}>{zh ? '审阅方案' : 'Review plan'}</Button>
          : card.kind === 'questions' && interaction.questions.length && card.decisions!.includes('submit')
            ? <CodingAgentQuestions key={rejected ? operation.operation_id : ''} value={interaction} disabled={busy || waiting || needsRefresh} answer={fields => respond('submit', undefined, fields)} onError={setError} />
            : <CodingAgentInteraction value={interaction} disabled={busy || waiting || needsRefresh} answer={(decision, fields) => respond(decision, undefined, fields)} onError={setError} />}
    </div>}
  </article>
}
