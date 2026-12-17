import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { Button, Dropdown, type MenuProps } from 'antd'
import { GripVertical, ListEnd, MoreHorizontal, Pause, Pencil, Play, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentAction, CodingAgentCommand } from '#common/coding-agent'
import { TermousApiError } from '#shared/api'
import { ConfirmDialog, contextActionMenuPopupClassName } from '#shared/ui'
import { codingAgentFeedback, type CodingAgentFeedback } from '../../../model/feedback'
import { CodingAgentPendingOperation } from '../../../model/operation'
import type { useCodingAgentQueue } from '../../../model/useCodingAgentQueue'
import { projectUserMessage } from '../../../model/userMessage'
import { CodingAgentAttachmentImage } from '../../attachments/CodingAgentAttachmentImage'
import { CodingAgentPathAttachment } from '../../attachments/CodingAgentPathAttachment'
import { InlineTextFile } from '../../attachments/InlineTextFile'
import { CodingAgentFeedbackNotice } from '../../primitives/CodingAgentFeedbackNotice'
import styles from './CodingAgentQueue.module.scss'

type Target = { id: string; edge: 'before' | 'after' }
type QueueAction = Extract<CodingAgentAction, 'queue-reorder' | 'queue-delete' | 'queue-start'>
const dragType = 'application/x-termous-coding-queue'

type LoadQueueImage = (id: string, cursor: string, signal?: AbortSignal) => Promise<Blob>

export function CodingAgentQueue({ queue, disabled, pending, running, editingId, onEdit, send, loadImage, imageVersion, permits = () => true }: {
  queue: ReturnType<typeof useCodingAgentQueue>
  disabled: boolean
  permits?: (action: QueueAction | 'queue-update') => boolean
  pending: boolean
  running: boolean
  editingId?: string
  onEdit?: (item: { id: string; text: string }) => void
  send?: (action: QueueAction, body: Partial<CodingAgentCommand>) => Promise<unknown>
  loadImage: LoadQueueImage
  imageVersion: number
}) {
  const { t } = useTranslation()
  const [confirmStart, setConfirmStart] = useState(false)
  const [failure, setFailure] = useState<CodingAgentFeedback>()
  const [operation, setOperation] = useState<QueueAction>()
  const submitting = useRef(false)
  const dragId = useRef<string | undefined>(undefined)
  const [dragging, setDragging] = useState<string>()
  const [drop, setDrop] = useState<Target>()
  const items = queue.page?.items ?? []
  const locked = disabled || queue.loading || !!operation || !!queue.error || !!editingId
  const sortable = permits('queue-reorder') && !locked && !queue.page?.next_cursor && items.length > 1 && items.length <= 1000
  const canStart = permits('queue-start') && !running && items.length > 0 && !pending
  useEffect(() => {
    if (!canStart) setConfirmStart(false)
  }, [canStart])

  async function mutate(action: QueueAction, body: Partial<CodingAgentCommand>) {
    if (!send || !permits(action) || locked || submitting.current) return
    submitting.current = true
    setOperation(action)
    setFailure(undefined)
    try {
      await send(action, body)
    } catch (cause) {
      // 待确认操作统一从工作区对账。
      if (!(cause instanceof CodingAgentPendingOperation)) setFailure(codingAgentFeedback(cause, action))
      if (action === 'queue-delete' && cause instanceof TermousApiError && cause.code === 'CODING_AGENT_CONFLICT') {
        queue.retry()
      }
    } finally {
      submitting.current = false
      setOperation(undefined)
    }
  }

  function reorder(id: string, target: Target) {
    if (!sortable || id === target.id || !items.some(item => item.id === id)) return
    const order = items.map(item => item.id).filter(value => value !== id)
    const index = order.indexOf(target.id)
    if (index < 0) return
    order.splice(index + Number(target.edge === 'after'), 0, id)
    if (!order.every((value, position) => value === items[position].id)) void mutate('queue-reorder', { queue_ids: order })
  }

  function finishDrag() {
    dragId.current = undefined
    setDragging(undefined)
    setDrop(undefined)
  }

  function dropTarget(event: DragEvent<HTMLLIElement>, id: string): Target | undefined {
    if (!sortable || !dragId.current || !event.dataTransfer.types.includes(dragType)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    if (id === dragId.current) return
    const rect = event.currentTarget.getBoundingClientRect()
    return { id, edge: event.clientY < rect.top + rect.height / 2 ? 'before' : 'after' }
  }

  const notices = <>
    {failure && <CodingAgentFeedbackNotice feedback={failure} dismiss={() => setFailure(undefined)} />}
    {queue.error && <CodingAgentFeedbackNotice type="warning" feedback={{ operation: 'queue_read', message: queue.error }}
      action={<Button size="small" disabled={queue.loading} onClick={queue.retry}>{t('codingAgent.diagnostic.retryRead')}</Button>} />}
  </>
  if (!items.length && !queue.page?.next_cursor) return notices

  return <section className={styles.queue} aria-label={t('codingAgent.queueTitle')} aria-busy={!!operation || undefined}>
    {notices}
    {canStart && <header className={styles['resume-bar']}>
      <span className={styles['resume-status']}><Pause size={13} aria-hidden="true" />{t('codingAgent.queueWaiting')}</span>
      <Button className={styles['resume-action']} size="small" type="text" icon={<Play size={12} aria-hidden="true" />}
        loading={operation === 'queue-start'} disabled={locked} onClick={() => setConfirmStart(true)}>
        {t('codingAgent.queueContinue')}
      </Button>
    </header>}
    <ol className={styles.list}>
      {items.map(item => {
        const content = projectUserMessage(item.text, item.image_count ?? 0)
        const editable = permits('queue-update') && item.editable && !content.files?.length && !content.inlineFiles?.length
        const menu: MenuProps['items'] = [
          { key: 'edit', icon: <Pencil size={14} />, label: t('codingAgent.queueEdit'), disabled: !editable, title: !editable ? t('codingAgent.mixedQueue') : undefined },
        ]
        return <li key={item.id} className={styles.item} data-dragging={dragging === item.id || undefined}
          data-drop={drop?.id === item.id ? drop.edge : undefined}
          onDragOver={event => {
            const next = dropTarget(event, item.id)
            setDrop(current => current?.id === next?.id && current?.edge === next?.edge ? current : next)
          }}
          onDragLeave={event => {
            if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
            setDrop(current => current?.id === item.id ? undefined : current)
          }}
          onDrop={event => {
            const target = dropTarget(event, item.id)
            const id = event.dataTransfer.getData(dragType)
            if (target && id === dragId.current) reorder(id, target)
            finishDrag()
          }}>
          <div className={styles.row} data-editing={editingId === item.id || undefined}>
            <span className={styles.handle} aria-hidden="true" draggable={sortable}
              onDragStart={event => {
                if (!sortable) { event.preventDefault(); return }
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData(dragType, item.id)
                dragId.current = item.id
                setDragging(item.id)
              }} onDragEnd={finishDrag}>
              <ListEnd className={styles['queue-icon']} size={15} />
              <GripVertical className={styles['grip-icon']} size={15} />
            </span>
            {item.image_cursor !== undefined && <QueueThumbnail key={`${item.id}:${item.image_cursor}`} id={item.id}
              cursor={item.image_cursor} load={loadImage} version={imageVersion} label={t('codingAgent.viewImage')} />}
            <span className={styles.preview}>{content.text}</span>
            <div className={styles.actions}>
              {permits('queue-delete') && <Button type="text" size="small" icon={<Trash2 size={14} />} aria-label={t('codingAgent.remove')}
                disabled={locked} onClick={() => void mutate('queue-delete', { queue_id: item.id })} />}
              {permits('queue-update') && <Dropdown trigger={['click']} placement="bottomRight" classNames={{ root: contextActionMenuPopupClassName }}
                menu={{ items: menu, onClick: () => {
                  if (locked || !editable) return
                  setFailure(undefined)
                  onEdit?.(item)
                } }}>
                <Button type="text" size="small" disabled={locked} aria-label={t('codingAgent.queueActions')}
                  aria-haspopup="menu" icon={<MoreHorizontal size={16} />} />
              </Dropdown>}
            </div>
          </div>
          {!!(content.files?.length || content.inlineFiles?.length || item.attachments?.length) && <div className={styles.references}>
            {content.files?.map((file, index) => <CodingAgentPathAttachment key={`${file.path}:${index}`} {...file} />)}
            {content.inlineFiles?.map((file,index) => <InlineTextFile key={index} file={file}/>)}
            {item.attachments?.map((file, index) => <span key={index} className={styles['attachment-label']}>{file.name || t('codingAgent.attachment')}</span>)}
          </div>}
        </li>
      })}
    </ol>
    {queue.page?.next_cursor && <div className={styles.footer}>
      <Button size="small" type="text" loading={queue.loading} disabled={!!queue.error}
        onClick={() => void queue.more()}>{t('codingAgent.more')}</Button>
    </div>}
    <ConfirmDialog open={confirmStart && canStart} title={t('codingAgent.queueContinue')}
      description={t('codingAgent.queueContinueHint')} confirmLabel={t('codingAgent.queueContinue')}
      onCancel={() => setConfirmStart(false)} onConfirm={() => {
        if (locked || running || !items.length) return
        setConfirmStart(false)
        void mutate('queue-start', { confirmed: true })
      }} />
  </section>
}

function QueueThumbnail({ id, cursor, label, load, version }: {
  id: string; cursor: string; label: string; load: LoadQueueImage; version: number
}) {
  const loadImage = useCallback((signal?: AbortSignal) => load(id, cursor, signal), [load, id, cursor])
  const identity = JSON.stringify([id, cursor, version])
  return <CodingAgentAttachmentImage id={identity} compact label={label} source={{ kind: 'remote', key: identity, load: loadImage }} />
}
