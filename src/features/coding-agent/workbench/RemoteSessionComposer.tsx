import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from 'antd'
import { ListEnd, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import type { RemoteClient } from '#entities/remote-control'
import { decodeCodingAgentModels, decodeCodingAgentOperation, decodeCodingAgentQueue, type CodingAgentOptions, type CodingAgentSession } from '#common/coding-agent'
import { CodingAgentModelPicker } from '../ui/model-picker/CodingAgentModelPicker'
import queueStyles from '../ui/composer/queue/CodingAgentQueue.module.scss'
import { WorkbenchCompose } from './WorkbenchCompose'
import { useWorkbenchRead } from './useWorkbenchRead'
import { projectUserMessage } from '../model/userMessage'
import { InlineTextFile } from '../ui/attachments/InlineTextFile'
import styles from './Workbench.module.scss'

type Binding = { grantId: string; sessionId: string; generation: string }

export function RemoteSessionComposer({ client, binding, session, canSend, canQueue, active, showModels, allowPlan, zh, revision, refresh, onError }: {
  client: RemoteClient; binding: Binding; session: CodingAgentSession; canSend: boolean; canQueue: boolean
  active: boolean; showModels: boolean; allowPlan: boolean; zh: boolean; revision: object; refresh: () => void; onError: (error: string) => void
}) {
  const { t } = useTranslation()
  const [picked, setPicked] = useState<CodingAgentOptions>()
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState<string>()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const modelsRead = useCallback(async (signal: AbortSignal) => decodeCodingAgentModels(await client.coding({ ...binding, action: Action.MODELS }, signal)), [client, binding])
  const queueRead = useCallback(async (signal: AbortSignal) => decodeCodingAgentQueue(await client.coding({ ...binding, action: Action.QUEUE, cursor }, signal)), [client, binding, cursor])
  const models = useWorkbenchRead(modelsRead, 60000, showModels)
  const queue = useWorkbenchRead(queueRead, 60000, canQueue)
  useEffect(() => { if (!showModels) { setPicked(undefined); setOpen(false) } }, [showModels])
  const refreshQueue = queue.refresh
  const previous = useRef(revision)
  useEffect(() => {
    if (previous.current !== revision) { previous.current = revision; refreshQueue() }
  }, [revision, refreshQueue])
  const overrides = showModels ? picked : undefined
  const current = overrides ?? { model: session.model || session.execution_settings?.model, effort: session.execution_settings?.effort }
  const queuing = active && canQueue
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
    {canQueue && (!!queue.value?.items.length || cursor || queue.error) && <section className={styles.queue} aria-label={t('codingAgent.queueTitle')}>
      {queue.error && <Button size="small" onClick={refreshQueue}>{queue.error}</Button>}
      <ul className={queueStyles.list}>{queue.value?.items.map(item => {
        const content = projectUserMessage(item.text, item.image_count ?? 0)
        return <li key={item.id}><div className={queueStyles.row}>
          <span className={queueStyles.handle}><ListEnd size={14} /></span><span className={queueStyles.preview}>{content.text || item.attachments?.map(a => a.name).join(', ') || (item.image_count ? t('codingAgent.image') : '')}</span>
          <Button size="small" type="text" aria-label={t('codingAgent.queueDelete')} disabled={busy} icon={<Trash2 size={14} />} onClick={() => void remove(item.id)} />
        </div>{!!(content.files?.length || content.inlineFiles?.length) && <div className={queueStyles.references}>
          {content.files?.map((file, index) => <span key={index} className={queueStyles['attachment-label']}>{file.name}</span>)}
          {content.inlineFiles?.map((file, index) => <InlineTextFile key={index} file={file} />)}
        </div>}</li>
      })}</ul>
      {cursor && <Button size="small" type="text" onClick={() => setCursor(undefined)}>{zh ? '首页' : 'First page'}</Button>}
      {queue.value?.next_cursor && <Button size="small" type="text" onClick={() => setCursor(queue.value?.next_cursor)}>{zh ? '下一页' : 'Next page'}</Button>}
    </section>}
    {models.error && <Button size="small" onClick={models.refresh}>{models.error}</Button>}
    <WorkbenchCompose disabled={busy || (active ? !canQueue : !canSend)} allowPlan={allowPlan && !active} optionsKey={JSON.stringify([queuing, current])}
      placeholder={queuing ? (zh ? '添加到待发送队列…' : 'Add to the queue…') : (zh ? '发送消息…' : 'Message…')} onError={onError}
      tools={!!models.value?.length && !active && <CodingAgentModelPicker models={models.value} value={current} open={open} disabled={busy}
        onOpenChange={setOpen} apply={async options => setPicked({ ...current, ...options })} />}
      attachments={client.connection.capabilities?.includes('coding_attachments_v1') ? { client, ...binding } : undefined}
      onSubmit={async (text, planMode, operationId, attachmentIds) => {
        const op = decodeCodingAgentOperation(await client.coding({
          ...binding, action: queuing ? Action.QUEUE_ADD : Action.SEND,
          operationId, text, attachmentIds, planMode: !queuing && planMode, model: !queuing ? overrides?.model : undefined, effort: !queuing ? overrides?.effort : undefined
        }))
        if (op.state !== 'completed') throw new Error(op.error || op.state)
        if (!queuing) setPicked(undefined)
        refreshQueue(); refresh()
      }} />
  </>
}
