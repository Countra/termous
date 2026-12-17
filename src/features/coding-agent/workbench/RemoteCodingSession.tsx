import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Spin } from 'antd'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import {
  decodeCodingAgentHistory, decodeCodingAgentImage, decodeCodingAgentInteractions, decodeCodingAgentOperation, decodeCodingAgentPlanReview, decodeCodingAgentSession,
  type CodingAgentInteraction as Interaction
} from '#common/coding-agent'
import { cachedHistoryPage, latestHistory, prependHistory, refreshHistory, type CodingAgentGateway, type CodingAgentHistoryWindow } from '#entities/coding-agent'
import { isTransientRemoteReadError, type RemoteClient } from '#entities/remote-control'
import { CodingAgentQuestions } from '../ui/interactions/CodingAgentQuestions'
import { CodingAgentInteraction } from '../ui/CodingAgentInteraction'
import { CodingAgentPlanDecision } from '../ui/composer/CodingAgentPlanDecision'
import { CodingAgentTimeline } from '../ui/timeline/CodingAgentTimeline'
import { CodingAgentLocalFiles } from '../ui/timeline/messageContext'
import { asRecord, type SharedProject } from '#common/coding-workbench'
import { useWorkbenchRead } from './useWorkbenchRead'
import { useRemoteCodingWatch } from './useRemoteCodingWatch'
import { RemoteSessionComposer } from './RemoteSessionComposer'
import { RemoteFilePreview } from './RemoteFilePreview'
import styles from './Workbench.module.scss'

export function RemoteCodingSession({ client, project, id, zh }: { client: RemoteClient; project: SharedProject; id: string; zh: boolean }) {
  const { grant_id: grantId, generation, source_id } = project
  const binding = useMemo(() => ({ grantId, generation, sessionId: id }), [grantId, generation, id])
  const scope = useMemo(() => ({ source_id, generation }), [source_id, generation])
  const readPage = useCallback(async (cursor?: string, signal?: AbortSignal) => decodeCodingAgentHistory(await client.coding({ ...binding, action: Action.HISTORY, cursor }, signal)), [client, binding])
  const load = useCallback(async (signal: AbortSignal) => {
    const snapshot = asRecord(await client.coding({ ...binding, action: Action.SESSION }, signal))
    const session = decodeCodingAgentSession(snapshot.session)
    if (session.id !== id) throw new Error('coding_state_changed')
    const interactions = decodeCodingAgentInteractions(snapshot.interactions)
    const canExecute = snapshot.can_execute === true
    const reviewable = canExecute && snapshot.plan_review === true && session.execution_settings?.mode === 'plan' && !['inProgress', 'active'].includes(session.status)
    const [page, plan] = await Promise.all([
      readPage(undefined, signal),
      reviewable ? client.coding({ ...binding, action: Action.PLAN }, signal).then(value => decodeCodingAgentPlanReview({ plan: value })) : null
    ])
    const caps = asRecord(snapshot.capabilities ?? {})
    const has = (key: string) => !!caps[key] && asRecord(caps[key]).available === true
    return {
      session, interactions, canExecute, canApprove: snapshot.can_approve === true, canQueue: snapshot.can_queue === true,
      models: has('models'), planMode: has('plan'), page, plan
    }
  }, [client, binding, id, readPage])
  const wake = useRef<() => void>(() => { })
  const watch = useRemoteCodingWatch(client, binding, () => wake.current())
  const { value, error, refresh } = useWorkbenchRead(load, 60000, watch.ready, isTransientRemoteReadError)
  wake.current = refresh
  const [history, setHistory] = useState<CodingAgentHistoryWindow>(), [reading, setReading] = useState(false), [failure, setFailure] = useState('')
  const [feedback, setFeedback] = useState(''), [busy, setBusy] = useState(false), [dismissed, setDismissed] = useState('')
  const fetching = useRef(false), submitting = useRef(false)
  const lifetime = useRef<AbortController>(null)
  useEffect(() => {
    const control = new AbortController()
    lifetime.current = control
    return () => control.abort()
  }, [binding])
  useEffect(() => {
    if (!value) { setHistory(undefined); return }
    const { page } = value
    setHistory(h => h?.latestEvicted ? h : refreshHistory(h, page, h?.revision ?? 0, (h?.revision ?? 0) + 1))
  }, [value])
  const media = useMemo<Pick<CodingAgentGateway, 'image'>>(() => ({
    image: async (_scope, sessionId, turnId, itemId, imageIndex, signal) => decodeCodingAgentImage(await client.coding({ ...binding, sessionId, turnId, itemId, imageIndex, action: Action.IMAGE }, signal))
  }), [client, binding])
  async function more(direction: 'older' | 'newer') {
    const life = lifetime.current
    if (!life || !history || fetching.current) return
    const local = cachedHistoryPage(history, direction)
    if (local) {
      setHistory(!local.latestEvicted && value ? refreshHistory(local, value.page, local.revision, local.revision) : local)
      return
    }
    if (direction === 'newer' || !history.next_cursor) return
    fetching.current = true; setReading(true)
    try {
      const page = await readPage(history.next_cursor, life.signal)
      if (!life.signal.aborted) setHistory(current => current && prependHistory(current, page))
    } catch (e) { if (!life.signal.aborted) setFailure(String(e)) }
    finally { fetching.current = false; if (!life.signal.aborted) setReading(false) }
  }
  async function answer(i: Interaction, decision: string, answers: Record<string, string[]>) {
    const receipt = asRecord(await client.coding({
      ...binding, action: Action.ANSWER, operationId: crypto.randomUUID(), itemId: i.id, turnId: i.turn_id, decision,
      answers: Object.fromEntries(Object.entries(answers).map(([key, values]) => [key, { values }]))
    }))
    if (receipt.state !== 'completed') throw new Error(typeof receipt.error === 'string' ? receipt.error : 'coding_state_changed')
    refresh()
  }
  async function decide(action: Action.IMPLEMENT | Action.REFINE) {
    const plan = value?.plan
    if (!plan || submitting.current) return
    submitting.current = true; setBusy(true)
    try {
      const op = decodeCodingAgentOperation(await client.coding({ ...binding, action, operationId: crypto.randomUUID(), itemId: plan.item_id, turnId: plan.turn_id, digest: plan.digest, text: feedback }))
      if (op.state !== 'completed') throw new Error(op.error || op.state)
      setFeedback(''); setDismissed(JSON.stringify([plan.turn_id, plan.item_id, plan.digest])); refresh()
    } catch (e) { setFailure(String(e)) } finally { submitting.current = false; setBusy(false) }
  }
  const notice = (error || watch.error) && <Alert type="warning" title={error || watch.error} action={<Button size="small" onClick={watch.error ? watch.retry : refresh}>{zh ? '刷新' : 'Refresh'}</Button>} />
  if (!value) return notice || <div className={styles.empty}><Spin /></div>
  const { session, interactions, plan } = value
  const canExecute = project.execute && value.canExecute
  const canApprove = project.approve && value.canApprove
  const canQueue = project.execute && value.canQueue
  let visibleHistory = history
  if (plan && history && !history.latestEvicted) {
    const items = history.items.map(item => item.turn_id === plan.turn_id && item.id === plan.item_id
      ? { ...item, text: plan.text, truncated: false } : item)
    if (!items.some(item => item.turn_id === plan.turn_id && item.id === plan.item_id)) items.push({ kind: 'plan', id: plan.item_id, turn_id: plan.turn_id, text: plan.text, status: 'completed' })
    visibleHistory = { ...history, items }
  }
  const question = interactions.find(i => i.kind === 'questions' && i.questions.length && i.supported)
  const active = ['active', 'inProgress'].includes(session.status)
  const review = canExecute && plan && JSON.stringify([plan.turn_id, plan.item_id, plan.digest]) !== dismissed && !active && !interactions.some(i => i.blocking)
  return <CodingAgentLocalFiles.Provider value={false}><RemoteFilePreview client={client} binding={binding}>
    {notice}
    {failure && <Alert type="warning" title={failure} closable onClose={() => setFailure('')} />}
    <CodingAgentTimeline api={media} scope={scope} session={id} directory={session.directory} reading={reading} history={visibleHistory}
      canCompose={canExecute && !active && !question && !review && !interactions.some(i => i.blocking)}
      activeTurnId={active && !interactions.some(i => i.blocking && (!i.turn_id || !session.turn_id || i.turn_id === session.turn_id))
        ? session.turn_id : undefined} failure={session.failure} failed={session.status === 'failed'}
      older={() => more('older')} newer={() => more('newer')} latest={() => setHistory(current => current && refreshHistory(latestHistory(current), value.page, current.revision, current.revision))} />
    {interactions.filter(i => i !== question).map(i => <CodingAgentInteraction key={i.id} value={i} disabled={i.kind === 'questions' ? !canExecute : !canApprove}
      answer={(decision, fields) => answer(i, decision, fields)} onError={setFailure} />)}
    {question ? <CodingAgentQuestions key={question.id} value={question} disabled={!canExecute}
      answer={fields => answer(question, 'submit', fields)} onError={setFailure} /> :
      review ? <CodingAgentPlanDecision disabled={busy} canImplement text={feedback} onTextChange={setFeedback} dismiss={() => setDismissed(JSON.stringify([plan.turn_id, plan.item_id, plan.digest]))}
        implement={() => void decide(Action.IMPLEMENT)} refine={() => void decide(Action.REFINE)} /> :
        !interactions.some(i => i.blocking) && (canExecute || canQueue ? <RemoteSessionComposer client={client} binding={binding} session={session} zh={zh}
          canSend={canExecute} canQueue={canQueue} active={active} showModels={value.models} allowPlan={value.planMode}
          revision={value} refresh={refresh} onError={setFailure} /> : <div className={styles.status}>{zh ? '只读会话' : 'Read-only session'}</div>)}
  </RemoteFilePreview></CodingAgentLocalFiles.Provider>
}
