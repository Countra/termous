import { Button } from 'antd'
import { ArrowUpRight, Play, Route, Square } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ContextType } from 'react'
import { useTranslation } from 'react-i18next'
import { canStopForward, isForwardMode } from '#entities/forward'
import { ConfirmDialog } from '#shared/ui'
import { forwardBlockDigest, type NoteForwardBlock } from '../model/forwardBlocks'
import { noteForwardError, noteForwardKey, type NoteForwardContext, type NoteForwardPreview, type NoteForwardSource, type NoteForwardTask } from '../model/forwardRuntime'
import styles from './NoteForwardCard.module.scss'
import { NoteForwardRoute } from './NoteForwardRoute'
import { NoteForwardStartDialog } from './NoteForwardStartDialog'

type Binding = NonNullable<ContextType<typeof NoteForwardContext>>

export function NoteForwardCard({ block, note, binding, searchPositions }: {
  block: NoteForwardBlock
  note: {id: string; revision: number}
  binding: Binding
  searchPositions?: boolean
}) {
  const { t } = useTranslation()
  const { runtime, canWrite, device } = binding
  const { payload, spec } = block
  const { id, revision } = note
  const [source, setSource] = useState<NoteForwardSource>()
  const [digestFailed, setDigestFailed] = useState(false)
  const access = useSyncExternalStore(runtime.subscribe, runtime.accessVersion)
  const operation = useSyncExternalStore(runtime.subscribe, () => source && runtime.get(noteForwardKey(source)))
  const pending = useSyncExternalStore(runtime.subscribe, runtime.pending)
  const view = useMemo(() => ({ runtime, access, canWrite, source, operation }), [runtime, access, canWrite, source, operation])
  const currentView = useRef<typeof view>(undefined)
  const preparing = useRef<typeof view>(undefined)
  const [loading, setLoading] = useState<typeof view>()
  const [previewState, setPreview] = useState<{view: typeof view; value: NoteForwardPreview}>()
  const [stopConfirmation, confirmStop] = useState<typeof view>()
  const [taskState, setTask] = useState<{view: typeof view; snapshot: NoteForwardTask} | {view: typeof view; error: string}>()
  const [failure, setFailure] = useState<{view: typeof view; code: string}>()
  const instance = operation?.instance
  const preview = previewState?.view === view ? previewState.value : undefined
  const currentTask = taskState?.view === view ? taskState : undefined
  const task = currentTask && 'snapshot' in currentTask ? currentTask.snapshot : undefined

  useLayoutEffect(() => {
    currentView.current = view
    return () => { currentView.current = undefined }
  }, [view])

  function isCurrent() {
    return currentView.current === view && runtime.accessVersion() === access &&
      !!source && runtime.get(noteForwardKey(source)) === operation
  }

  useEffect(() => {
    let active = true
    void forwardBlockDigest(payload).then(block_digest => {
      if (active) setSource({note_id: id, revision, block_digest})
    }).catch(() => { if (active) setDigestFailed(true) })
    return () => { active = false }
  }, [payload, id, revision])

  useEffect(() => {
    if (!instance || !view.canWrite) return
    let active = true
    let reading = false
    let finished = false
    function publish(result: {snapshot: NoteForwardTask} | {error: string}) {
      if (!active || currentView.current !== view || view.runtime.accessVersion() !== view.access) return
      setTask({ view, ...result })
      const status = 'snapshot' in result ? result.snapshot.status : undefined
      if (!canStopForward(status)) confirmStop(open => open === view ? undefined : open)
      if (status === 'failed' || status === 'stopped') {
        finished = true
        window.clearInterval(timer)
      }
    }
    const read = () => {
      if (document.hidden || reading || finished) return
      reading = true
      void view.runtime.gateway.task(instance).then(snapshot => publish({snapshot}))
        .catch(reason => {
          const error = noteForwardError(reason)
          publish(error === 'forward_not_found' ? {snapshot: {status: 'stopped'}} : {error: error || 'unavailable'})
        })
        .finally(() => { reading = false })
    }
    const timer = window.setInterval(read, 3500)
    document.addEventListener('visibilitychange', read)
    window.addEventListener('focus', read)
    read()
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', read)
      window.removeEventListener('focus', read)
    }
  }, [instance, view])

  async function prepare() {
    if (!source || !canWrite || runtime.pending() || preparing.current === view || !isCurrent()) return
    preparing.current = view
    setLoading(view)
    setFailure(undefined)
    try {
      const value = await runtime.gateway.preview(source)
      if (!isCurrent()) return
      if (!isForwardMode(value.mode)) {
        setFailure({view, code: 'unavailable'})
        return
      }
      setPreview({view, value})
    } catch (reason) {
      if (isCurrent()) setFailure({view, code: noteForwardError(reason) || 'unavailable'})
    } finally {
      if (preparing.current === view) preparing.current = undefined
      if (isCurrent()) setLoading(undefined)
    }
  }

  const title = spec.name || t('notes.forward.title')
  const mode = task?.mode ?? spec.mode
  const submitting = operation?.status === 'submitting'
  const awaitingResult = operation?.status === 'pending'
  const stopRequested = operation?.action === 'stop'
  const canStop = canStopForward(task?.status)
  const canEnable = !instance || task?.status === 'stopped' || task?.status === 'failed'
  const unconfirmed = operation?.status === 'unconfirmed' && (!stopRequested || !task || canStop)
  const showStop = canStop || (stopRequested && (submitting || awaitingResult))
  const firstStatus = instance ? 'syncing' : 'inactive'
  let status = task?.status ?? firstStatus
  if (submitting) status = stopRequested ? 'stopping' : 'starting'
  else if (!task && stopRequested && operation.status === 'accepted' && canWrite) status = 'stopping'
  const statusLabel = awaitingResult ? t(stopRequested ? 'notes.forward.stopPending' : 'notes.forward.pending')
    : status === 'inactive' || status === 'syncing' ? t(`notes.forward.${status}`)
      : t(`forwards.status.${status}`, {defaultValue: t('notes.forward.syncing')})
  const statusTone = awaitingResult ? 'warning' : statusTones[status]
  const taskError = currentTask && 'error' in currentTask ? currentTask.error : undefined
  const previewError = digestFailed ? 'unavailable' : failure?.view === view ? failure.code : undefined
  const errorCode = previewError ?? operation?.error ?? taskError
  let feedback = errorCode && t('notes.forward.unavailable')
  if (errorCode === 'service_operation_conflict' || errorCode === 'remote_policy_changed' || errorCode === 'forward_state_changed' || errorCode === 'remote_profile_changed') {
    feedback = t('notes.forward.changed')
  } else if (errorCode === 'remote_resource_forbidden') {
    feedback = t('notes.forward.forbidden')
  } else if (operation?.error && !previewError) {
    feedback = t(stopRequested ? 'notes.forward.stopFailed' : 'notes.forward.startFailed')
  }

  return <section className={styles.card} aria-label={title}>
    <header className={styles.header}>
      <div className={styles.heading}>
        <span className={styles.emblem}><Route size={17} aria-hidden="true" /></span>
        <div className={styles.identity}>
          <strong title={title} data-note-search-part={(searchPositions && Boolean(spec.name)) || undefined}>{title}</strong>
          <div className={styles.metadata}><span>{t(`notes.forward.${mode}`)}</span><span title={device}>{device}</span></div>
        </div>
      </div>
      <span className={styles.status} data-tone={statusTone} role="status">{statusLabel}</span>
    </header>
    <NoteForwardRoute spec={{...spec, mode}} actual={task?.status === 'running' ? task.bound_address : undefined}
      searchPositions={searchPositions} />
    <footer className={styles.actions}>
      {canEnable && <Button type="primary" size="small" icon={<Play size={14} aria-hidden="true" />} loading={loading === view || submitting}
        disabled={!canWrite || !source || !!pending} onClick={() => void prepare()}>{t('notes.forward.enable')}</Button>}
      {showStop && <Button danger size="small" icon={<Square size={12} aria-hidden="true" />}
        loading={stopRequested && submitting} disabled={!canWrite || !canStop || !!pending}
        onClick={() => { if (isCurrent() && !runtime.pending()) confirmStop(view) }}>{t('forwards.stopForward')}</Button>}
      <Button className={styles['task-link']} size="small" type="text" icon={<ArrowUpRight size={14} aria-hidden="true" />}
        iconPlacement="end" onClick={() => binding.openTask(instance)}>{t(instance ? 'notes.forward.task' : 'notes.forward.tasks')}</Button>
    </footer>
    {feedback && <div role="status" className={styles.feedback}>{feedback}</div>}
    {unconfirmed && <div role="status" className={styles.feedback}>{t(stopRequested ? 'notes.forward.stopUnconfirmed' : 'notes.forward.unconfirmed')}</div>}
    {preview && <NoteForwardStartDialog task={preview} device={device} disabled={!source || !canWrite || !!pending}
      onClose={() => setPreview(undefined)} onConfirm={() => {
        if (!source || !canWrite || runtime.pending() || !isCurrent()) return
        setPreview(undefined)
        void runtime.start(source, preview.version)
      }} />}
    {stopConfirmation === view && canWrite && canStop && !pending && <ConfirmDialog open danger
      title={t('notes.forward.confirmStop')} description={t('notes.forward.stopDescription', {name: title, device})}
      cancelLabel={t('notes.cancel')} confirmLabel={t('forwards.stopForward')} onCancel={() => confirmStop(undefined)}
      onConfirm={() => {
        confirmStop(undefined)
        if (source && instance && canStop && canWrite && isCurrent()) void runtime.stop(source, instance)
      }} />}
  </section>
}

const statusTones: Readonly<Record<string, string>> = {
  starting: 'active', reconnecting: 'active', stopping: 'active', running: 'success',
  waiting_host_trust: 'warning', cleanup_pending: 'warning', failed: 'danger',
}
