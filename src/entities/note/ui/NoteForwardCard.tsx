import {Alert, Button, Modal, Space, Tag} from 'antd'
import {ArrowRight, Copy, Route} from 'lucide-react'
import {useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react'
import {useTranslation} from 'react-i18next'
import {writeClipboardText} from '#shared/clipboard'
import {getTermousBridge} from '#shared/bridge'
import {forwardBlockDigest, type NoteForwardBlock} from '../model/forwardBlocks'
import {NoteForwardContext, noteForwardKey, type NoteForwardPreview, type NoteForwardSource, type NoteForwardTask} from '../model/forwardRuntime'
import {runningForwardUrl} from '../model/noteActions'
import styles from './NoteMarkdown.module.scss'

type Binding = NonNullable<React.ContextType<typeof NoteForwardContext>>
const endpoint = (address: string, port: number) => (address.includes(':') ? '[' + address + ']' : address) + ':' + port

export function NoteForwardCard({block, note, binding}: {
  block: NoteForwardBlock; note: {id: string; revision: number}; binding: Binding
}) {
  const {t} = useTranslation()
  const [source, setSource] = useState<NoteForwardSource>()
  const {id, revision} = note
  const {payload, spec} = block
  const {runtime, canStart} = binding
  const access = useSyncExternalStore(runtime.subscribe, runtime.accessVersion)
  const view = useMemo(() => ({runtime, access, canStart, source}), [runtime, access, canStart, source])
  const currentView = useRef<typeof view>(undefined)
  const preparing = useRef<typeof view>(undefined)
  const [loading, setLoading] = useState<typeof view>()
  const [confirmation, setConfirmation] = useState<{view: typeof view; value: NoteForwardPreview}>()
  const [taskSnapshot, setTask] = useState<{view: typeof view; instance: string; value?: NoteForwardTask}>()
  const [failure, setFailure] = useState<{view: typeof view; code: string}>()
  const [digestFailed, setDigestFailed] = useState(false)
  const operation = useSyncExternalStore(runtime.subscribe, () => source && runtime.get(noteForwardKey(source)))
  const pending = useSyncExternalStore(runtime.subscribe, runtime.pending)
  const instance = operation?.instance
  const preview = confirmation?.view === view ? confirmation.value : undefined
  const task = taskSnapshot?.view === view && taskSnapshot.instance === instance ? taskSnapshot.value : undefined

  useLayoutEffect(() => {
    currentView.current = view
    return () => {currentView.current = undefined}
  }, [view])

  function isCurrent() {
    return currentView.current === view && runtime.accessVersion() === access
  }

  useEffect(() => {
    let active = true
    void forwardBlockDigest(payload).then(block_digest => {
      if (active) setSource({note_id: id, revision, block_digest})
    }).catch(() => {if (active) setDigestFailed(true)})
    return () => {active = false}
  }, [payload, id, revision])
  useEffect(() => {
    if (!instance || !view.canStart) return
    let active = true
    let reading = false
    const read = () => {
      if (document.hidden || reading) return
      reading = true
      const publish = (value?: NoteForwardTask) => {
        if (active && view.runtime.accessVersion() === view.access) setTask({view, instance, value})
      }
      void view.runtime.gateway.task(instance).then(publish)
        .catch(reason => {
          const code = reason && typeof reason === 'object' && 'code' in reason ? String(reason.code).toLowerCase() : ''
          publish(code === 'forward_not_found' ? {status: 'stopped'} : undefined)
        })
        .finally(() => {reading = false})
    }
    read()
    const timer = window.setInterval(read, 3500)
    return () => {active = false; clearInterval(timer)}
  }, [instance, view])
  async function prepare() {
    if (!source || !canStart || runtime.pending() || preparing.current === view || !isCurrent()) return
    preparing.current = view
    setLoading(view)
    setFailure(undefined)
    try {
      const result = await runtime.gateway.preview(source)
      if (isCurrent()) setConfirmation({view, value: result})
    } catch (reason) {
      if (isCurrent()) {
        const code = reason && typeof reason === 'object' && 'code' in reason ? String(reason.code).toLowerCase() : 'unavailable'
        setFailure({view, code})
      }
    } finally {
      if (preparing.current === view) preparing.current = undefined
      if (isCurrent()) setLoading(undefined)
    }
  }
  const address = task?.status === 'running' && spec.mode === 'local'
    ? runningForwardUrl(spec.scheme, spec.path, task.bound_address) : undefined
  const errorCode = (digestFailed ? 'unavailable' : failure?.view === view ? failure.code : undefined) ?? operation?.error
  const caption = errorCode && t(errorCode === 'service_operation_conflict' || errorCode === 'remote_policy_changed'
    ? 'notes.forward.changed' : errorCode === 'remote_resource_forbidden' ? 'notes.forward.forbidden' : 'notes.forward.unavailable')
  return <section className={styles['forward-card']}>
    <div className={styles['forward-title']}><Route size={16} /><strong>{spec.name || t('notes.forward.title')}</strong>
      <Tag>{t('notes.forward.' + spec.mode)}</Tag></div>
    <div className={styles['forward-route']}>
      <code>{endpoint(spec.bind_host, spec.bind_port)}</code>
      {spec.target_host && spec.target_port && <><ArrowRight size={14} /><code>{endpoint(spec.target_host, spec.target_port)}</code></>}
    </div>
    <Space wrap>
      {task?.status && <Tag color={task.status === 'running' ? 'success' : task.status === 'failed' ? 'error' : 'default'}>
        {t('forwards.status.' + task.status)}</Tag>}
      {instance && <Button size="small" onClick={() => binding.openTask(instance)}>{t('notes.forward.task')}</Button>}
      {operation?.status === 'unconfirmed' && <Button size="small" onClick={() => binding.openTask()}>{t('notes.forward.task')}</Button>}
      {(!instance || task && ['stopped', 'failed'].includes(task.status)) && <Button type="primary" size="small" loading={loading === view}
        disabled={!canStart || !source || !!pending} onClick={() => void prepare()}>{t('notes.forward.enable')}</Button>}
      {address && <Button size="small" type="text" icon={binding.remote ? <Copy size={14} /> : undefined}
        onClick={() => {
          const opened = binding.remote ? writeClipboardText(address) : getTermousBridge()?.external?.openUrl(address)
          void opened?.catch(() => {if (isCurrent()) setFailure({view, code: 'unavailable'})})
        }}>{binding.remote ? t('notes.forward.copyAddress') : t('notes.forward.openAddress')}</Button>}
    </Space>
    {address && <small>{binding.remote ? binding.device + ' · ' : ''}{address}</small>}
    {caption && <div role="status" className={styles['forward-warning']}>{caption}</div>}
    {operation?.status === 'unconfirmed' && <div role="status" className={styles['forward-warning']}>{t('notes.forward.unconfirmed')}</div>}
    {preview && <Modal open title={t('notes.forward.confirm')} okText={t('notes.forward.enable')} cancelText={t('notes.cancel')}
      okButtonProps={{disabled: !source || !canStart || !!pending}} onCancel={() => setConfirmation(undefined)} onOk={() => {
        if (!source || !canStart || runtime.pending() || !isCurrent()) return
        void runtime.start(source, preview.version)
        setConfirmation(undefined)
      }}>
      <dl className={styles['forward-preview']}>
        <dt>{t('notes.forward.device')}</dt><dd>{binding.device}</dd>
        <dt>{t('notes.ssh_profile')}</dt><dd>{preview.ssh_profile_name || preview.ssh_profile_id} · <code>{preview.ssh_host}</code></dd>
        <dt>{t(preview.mode === 'remote' ? 'notes.forward.requestBind' : 'notes.forward.listener')}</dt><dd><code>{endpoint(preview.bind_host, preview.bind_port)}</code></dd>
        {preview.target_host && preview.target_port && <><dt>{t('notes.forward.target')}</dt><dd><code>{endpoint(preview.target_host, preview.target_port)}</code></dd></>}
      </dl>
      {preview.mode === 'remote' && <Alert type="info" title={t('notes.forward.reverseScope')} />}
    </Modal>}
  </section>
}

export function NoteForwardMonitor({showPending = false}: {showPending?: boolean}) {
  const binding = useContext(NoteForwardContext)
  const pending = useSyncExternalStore(binding?.runtime.subscribe ?? emptySubscription, binding?.runtime.pending ?? noPending)
  const reconcile = useEffectEvent(() => {if (binding?.canStart && !document.hidden) void binding.runtime.reconcile()})
  useEffect(() => {
    if (!binding?.canStart || pending?.status !== 'pending') return
    const check = () => reconcile()
    check()
    const timer = window.setInterval(check, 4000)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [binding?.canStart, binding?.runtime, pending?.operation, pending?.status])
  return showPending ? <NoteForwardPendingActions /> : null
}

export function NoteForwardPendingActions() {
  const {t} = useTranslation()
  const binding = useContext(NoteForwardContext)
  const pending = useSyncExternalStore(binding?.runtime.subscribe ?? emptySubscription, binding?.runtime.pending ?? noPending)
  if (!binding || pending?.status !== 'pending') return null
  return <Space wrap>
    <Button size="small" type="text" onClick={() => binding.openTask()}>{t('notes.forward.pending')}</Button>
    <Button size="small" type="text" onClick={() => binding.runtime.dismissPending(pending.operation)}>{t('notes.forward.endCheck')}</Button>
  </Space>
}

const emptySubscription = () => () => undefined
const noPending = () => undefined
