import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from 'antd'
import { ListEnd, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import { asRecord } from '#common/coding-workbench'
import { decodeCodingAgentModels, decodeCodingAgentOperation, decodeCodingAgentQueue, decodeCodingAgentSession, type CodingAgentOptions, type CodingAgentSession } from '#common/coding-agent'
import { CodingAgentModelPicker } from '../ui/model-picker/CodingAgentModelPicker'
import { useReasoningConfirmation } from '../ui/model-picker/useReasoningConfirmation'
import { pickReasoning, type ReasoningDraft } from '../model/reasoning'
import queueStyles from '../ui/composer/queue/CodingAgentQueue.module.scss'
import { WorkbenchCompose } from './WorkbenchCompose'
import { useWorkbenchRead } from './useWorkbenchRead'
import { projectUserMessage } from '../model/userMessage'
import { InlineTextFile } from '../ui/attachments/InlineTextFile'
import styles from './Workbench.module.scss'

type Binding = { grantId: string; sessionId: string; generation: string }
type Submission = { request: Parameters<RemoteClient['coding']>[0]; model?: string; effort?: string; persistent: boolean }

export function RemoteSessionComposer({ client, binding, session, canSend, canQueue, active, showModels, allowPlan, zh, revision, refresh, onError }: {
  client: RemoteClient; binding: Binding; session: CodingAgentSession; canSend: boolean; canQueue: boolean
  active: boolean; showModels: boolean; allowPlan: boolean; zh: boolean; revision: object; refresh: () => void; onError: (error: string) => void
}) {
  const { t } = useTranslation()
  const [picked, setPicked] = useState<{ options: CodingAgentOptions; reasoning: ReasoningDraft }>()
  const submitted = useRef<Submission | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState<string>()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const modelsRead = useCallback(async (signal: AbortSignal) => decodeCodingAgentModels(await client.coding({ ...binding, action: Action.MODELS }, signal)), [client, binding])
  const queueRead = useCallback(async (signal: AbortSignal) => decodeCodingAgentQueue(await client.coding({ ...binding, action: Action.QUEUE, cursor }, signal)), [client, binding, cursor])
  const models = useWorkbenchRead(modelsRead, 60000, showModels)
  const queue = useWorkbenchRead(queueRead, 60000, canQueue)
  useEffect(() => { if (!showModels) setOpen(false) }, [showModels])
  const refreshQueue = queue.refresh
  const previous = useRef(revision)
  useEffect(() => {
    if (previous.current !== revision) { previous.current = revision; refreshQueue() }
  }, [revision, refreshQueue])
  // 目录暂不可读时保留用户选择，发送前仍需明确确认是否改用当前设置。
  const overrides = picked?.options
  const settings = { model: session.model, ...session.execution_settings }
  const current = overrides ?? { model: settings.model, effort: settings.effort }
  const check = useReasoningConfirmation(settings, models.value ?? [], canSend && !active)
  function pick(options: CodingAgentOptions) {
    setPicked({ options: { ...current, ...options }, reasoning: pickReasoning(settings, current, options, picked?.reasoning) })
  }
  const queuing = active && canQueue
  const optionsKey = JSON.stringify([binding.generation, queuing, overrides])
  async function remove(itemId: string) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      const op = decodeCodingAgentOperation(await client.coding({ ...binding, action: Action.QUEUE_DELETE, itemId, operationId: crypto.randomUUID() }))
      if (op.state !== 'completed') throw new Error(op.error || op.state)
      setCursor(undefined); refreshQueue()
    } catch (error) { onError(error instanceof Error ? error.message : String(error)) }
    finally { lock.current = false; setBusy(false) }
  }
  return <>
    {check.dialog}
    {canQueue && (!!queue.value?.items.length || cursor || queue.error) && <section className={styles.queue} aria-label={t('codingAgent.queueTitle')}>
      {queue.error && <Button size="small" onClick={refreshQueue}>{queue.error}</Button>}
      <ul className={queueStyles.list}>{queue.value?.items.map(item => {
        const content = projectUserMessage(item.text, item.image_count ?? 0)
        return <li key={item.id}><div className={queueStyles.row}>
          <span className={queueStyles.handle}><ListEnd size={14} /></span><span className={queueStyles.preview}>{content.text || item.attachments?.map(a => a.name).join(', ') || (item.image_count ? t('codingAgent.image') : '')}</span>
          <Button size="small" type="text" aria-label={t('codingAgent.remove')} disabled={busy} icon={<Trash2 size={14} />} onClick={() => void remove(item.id)} />
        </div>{!!(content.files?.length || content.inlineFiles?.length) && <div className={queueStyles.references}>
          {content.files?.map((file, index) => <span key={index} className={queueStyles['attachment-label']}>{file.name}</span>)}
          {content.inlineFiles?.map((file, index) => <InlineTextFile key={index} file={file} />)}
        </div>}</li>
      })}</ul>
      {cursor && <Button size="small" type="text" onClick={() => setCursor(undefined)}>{zh ? '首页' : 'First page'}</Button>}
      {queue.value?.next_cursor && <Button size="small" type="text" onClick={() => setCursor(queue.value?.next_cursor)}>{zh ? '下一页' : 'Next page'}</Button>}
    </section>}
    {models.error && <Button size="small" onClick={models.refresh}>{models.error}</Button>}
    <WorkbenchCompose disabled={busy || (active ? !canQueue : !canSend)} queuing={queuing} allowPlan={allowPlan && !active} optionsKey={optionsKey}
      placeholder={queuing ? (zh ? '添加到待发送队列…' : 'Add to the queue…') : (zh ? '发送消息…' : 'Message…')} onError={onError}
      tools={!!models.value?.length && !active && <CodingAgentModelPicker models={models.value} value={current} open={open} disabled={!canSend || busy}
        previousEffort={picked ? picked.reasoning.previous : settings.previous_effort}
        onOpenChange={setOpen} apply={async options => pick(options)} />}
      attachments={client.connection.capabilities?.includes('coding_attachments_v1') ? { client, ...binding } : undefined}
      onPersistent={hasTask => {
        if (queuing || !canSend || !models.value?.some(m => m.id === current.model && m.supports_persistent)) {
          throw new Error(t('codingAgent.persistentUnavailable'))
        }
        if (!hasTask && current.effort !== 'persistent') pick({ effort: 'persistent' })
      }}
      onSubmit={async (text, planMode, operationId, attachmentIds, persistent) => {
        // 旧项目协议不能单独查回执。改档位或转为排队后，不能用新操作号重发同一条消息。
        const previous = submitted.current
        const action = queuing ? Action.QUEUE_ADD : Action.SEND
        const effort = persistent ? 'persistent' : current.effort
        let request: Submission['request']
        if (previous && previous.request.text === text && previous.request.attachmentIds?.length === attachmentIds.length &&
          attachmentIds.every((id, index) => id === previous.request.attachmentIds?.[index])) {
          // 只比较用户显式改选的档位。被动更新不妨碍对账，恢复原档位后仍使用原操作号。
          const changed = overrides && (previous.model !== current.model || previous.effort !== effort)
          if (changed || previous.persistent !== persistent || previous.request.generation !== binding.generation ||
            previous.request.action !== action || previous.request.planMode !== planMode) {
            onError(t('codingAgent.retryOriginalSubmission'))
            return 'cancel'
          }
          request = previous.request
        } else {
          const choice = persistent ? { model: current.model, effort: 'persistent' } : overrides
          request = { ...binding, action, operationId,
            text, attachmentIds, planMode: !queuing && planMode }
          if (!queuing && choice) {
            const result = await check.confirm(choice, picked?.reasoning, async () => {
              const value = asRecord(await client.coding({ ...binding, action: Action.SESSION }))
              const fresh = decodeCodingAgentSession(value.session)
              if (fresh.id !== session.id || value.can_execute !== true || value.read_only === true || fresh.archived || fresh.input_allowed === false) throw new Error('coding_access_denied')
              if (['active', 'inProgress'].includes(fresh.status)) throw new Error('coding_busy')
              return { model: fresh.model, ...fresh.execution_settings }
            })
            if (!result) return 'cancel'
            if (result.options.model || result.options.effort) {
              request.model = result.options.model
              request.effort = result.options.effort
              request.expectedSettingsDigest = result.settings.settings_digest || undefined
            }
          }
          submitted.current = { request, model: current.model, effort, persistent }
        }
        try {
          const op = decodeCodingAgentOperation(await client.coding(request))
          if (op.state === 'failed') {
            submitted.current = undefined
            onError(op.error || op.state)
            return 'rejected'
          }
          if (op.state !== 'completed') throw new Error(op.error || op.state)
        } catch (error) {
          if (error instanceof RemoteError && !error.uncertain && previous?.request !== request &&
            ['coding_settings_conflict', 'coding_invalid_params', 'coding_busy', 'coding_session_in_use'].includes(error.code)) {
            submitted.current = undefined
            if (error.code === 'coding_settings_conflict' || error.code === 'coding_invalid_params') {
              if (persistent && error.code === 'coding_settings_conflict') check.markCommandConflict()
              models.refresh()
              onError(t('codingAgent.reasoningChanged'))
            } else onError(error.message)
            refresh()
            return 'rejected'
          }
          throw error
        }
        submitted.current = undefined
        if (!queuing) setPicked(value => value === picked ? undefined : value)
        refreshQueue(); refresh()
      }} />
  </>
}
