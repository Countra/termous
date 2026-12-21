import { Alert, Button, ConfigProvider, Modal, Spin } from 'antd'
import { Upload, X } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { RemoteFileTransferBridge, RemoteResult, RemoteTransferDirectory, RemoteTransferParent, RemoteTransferSnapshot, RemoteTransferTask } from '#common/contracts'
import { ConfirmDialog, modalSurfaceStyles } from '#shared/ui'
import { shareError, shareTaskInHistory } from '#features/device-sharing'
import { FileDeliveryDirectories } from './FileDeliveryDirectories'
import { FileDeliveryIcon } from './FileDeliveryIcon'
import { FileDeliveryList } from './FileDeliveryList'
import styles from './RemoteFileTransferPanel.module.scss'

interface Props {
  bridge: RemoteFileTransferBridge
  parent: RemoteTransferParent
  peer: string
  onClose(): void
}

function overlayContainer() {
  return document.fullscreenElement instanceof HTMLElement ? document.fullscreenElement : document.body
}

export function RemoteFileTransferPanel({ bridge, parent, peer, onClose }: Props) {
  const { t } = useTranslation()
  const [view, setView] = useState<RemoteTransferSnapshot>()
  const [directory, setDirectory] = useState<RemoteTransferDirectory | null>()
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [readError, setReadError] = useState<string>()
  const [removal, setRemoval] = useState<string>()
  const [section, setSection] = useState<'current' | 'history'>('current')
  const action = useRef(false)
  const revision = useRef(0)
  const workspace = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const { generation, connection_id, connection_generation } = parent

  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout>
    const bound = { generation, connection_id, connection_generation }
    const poll = async () => {
      let delay = 1_000
      const started = revision.current
      try {
        const response = await bridge.view(bound)
        if (!live || started !== revision.current) return
        if (response.ok) {
          if (response.value.available && response.value.tasks.some(task => task.state === 'running' && !task.phase)) delay = 500
          setView(response.value)
          setReadError(undefined)
        } else {
          setReadError(response.code)
        }
      } catch {
        if (live && started === revision.current) setReadError('remote_request_failed')
      } finally {
        if (live) timer = setTimeout(() => void poll(), delay)
      }
    }
    void poll()
    void bridge.directory(generation).then(response => {
      if (live) setDirectory(response.ok ? response.value : null)
    }).catch(() => { if (live) setDirectory(null) })
    return () => { live = false; clearTimeout(timer) }
  }, [bridge, generation, connection_id, connection_generation])

  async function run<T>(key: string, operation: () => Promise<RemoteResult<T>>, applied?: (value: T) => void) {
    if (action.current) return
    action.current = true
    setBusy(key)
    setError(undefined)
    try {
      const result = await operation()
      if (result.ok) applied?.(result.value)
      else setError(result.uncertain ? 'remote_result_uncertain' : result.code)
    } catch {
      setError('remote_request_failed')
    } finally {
      action.current = false
      setBusy(undefined)
    }
  }

  const errorText = (code: string) => {
    switch (code) {
      case 'local_path_invalid':
      case 'share_file_selection_invalid': return t('remoteFileTransfer.invalidFiles')
      case 'remote_connection_unavailable':
      case 'remote_disconnected':
      case 'remote_file_transfer_disconnected': return t('remoteFileTransfer.disconnected')
      case 'remote_recovering':
      case 'remote_lease_expired': return t('remoteFileTransfer.reconnecting')
      case 'remote_file_transfer_unsupported': return t('remoteFileTransfer.unsupported')
      case 'membership_conflict':
      case 'remote_identity_invalid': return t('remoteFileTransfer.trustChanged')
      case 'remote_file_transfer_directory_unavailable':
      case 'share_target_unavailable': return t('remoteFileTransfer.directoryUnavailable')
      case 'conflict':
      case 'remote_operation_conflict':
      case 'share_request_conflict': return t('remoteFileTransfer.requestConflict')
      case 'share_source_changed':
      case 'share_version_changed': return t('remoteFileTransfer.sourceChanged')
      case 'share_unavailable': return t('remoteFileTransfer.taskUnavailable')
      case 'remote_file_transfer_waiting': return t('deviceSharing.errors.share_waiting_resources')
      case 'remote_result_uncertain': return t('deviceSharing.resultUnknown')
      default: return shareError(t, code, t('remoteFileTransfer.failed'))
    }
  }
  const canSend = view?.available === true && !readError
  const accepting = canSend && !busy && !removal

  // 已确认的操作立即反映到列表，避免更早发起的轮询覆盖新状态。
  function updateTask(id: string, task?: RemoteTransferTask) {
    revision.current++
    setView(previous => {
      if (!previous) return previous
      const tasks = previous.tasks.slice()
      const index = tasks.findIndex(item => item.id === id)
      if (index < 0) {
        if (task) tasks.unshift(task)
      } else if (task) tasks[index] = task
      else tasks.splice(index, 1)
      return { ...previous, tasks }
    })
  }

  function send(source?: 'drop' | 'clipboard') {
    if (!accepting) return
    void run('send', () => source ? bridge.send(parent, source) : bridge.send(parent), task => {
      if (!task) return
      updateTask(task.id, task)
      if (!shareTaskInHistory(task)) setSection('current')
    })
  }
  function inPanel(target: EventTarget | null) {
    return target instanceof Element && target.closest('[role="dialog"]') === workspace.current?.closest('[role="dialog"]') &&
      !target.closest('textarea, input:not([type="radio"]), [contenteditable="true"]')
  }
  function dragOver(event: DragEvent) {
    if (!inPanel(event.target) || !Array.from(event.dataTransfer.types).includes('Files')) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = accepting ? 'copy' : 'none'
    setDragging(accepting)
  }
  const recovering = readError === 'remote_recovering' || readError === 'remote_lease_expired'
  const notice = error ?? readError
  const folder = (mode: 'choose' | 'default') => void run(mode, () => bridge.changeDirectory(generation, mode), value => {
    if (value) setDirectory(value)
  })

  const modal = <Modal open centered footer={null} width={740} getContainer={overlayContainer} onCancel={onClose}
    closable={{ 'aria-label': t('app.close'), closeIcon: <X size={16} aria-hidden="true" /> }} rootClassName={modalSurfaceStyles.root}
    className={styles.modal} classNames={{ container: styles.surface, body: styles.body }}
    title={<div className={styles.heading}>
      <span className={styles['heading-icon']}><FileDeliveryIcon size={20} /></span>
      <div><div>{t('remoteFileTransfer.title')}</div><span title={peer}>{peer}</span></div>
    </div>}>
    <ConfigProvider getPopupContainer={overlayContainer}>
      <div ref={workspace} className={styles.workspace} data-termous-shortcut-exclusive="true"
        data-termous-direct-transfer={accepting ? JSON.stringify([generation, connection_id, connection_generation]) : ''}>
        {dragging && accepting && <div className={styles.drop}>
          <Upload size={24} aria-hidden="true" /><span>{t('remoteFileTransfer.drop', { peer })}</span>
        </div>}
        <FileDeliveryDirectories bridge={bridge} parent={parent} peerReachable={!readError} local={directory}
          busy={!!busy} onChange={folder} onOpen={() => void run('open', () => bridge.openDirectory(generation))} />
        {notice && <Alert showIcon type={!error && recovering ? 'info' : 'warning'} title={errorText(notice)}
          closable={!!error} onClose={() => setError(undefined)} />}
        {view ? <FileDeliveryList tasks={view.tasks} section={section} onSection={setSection}
          send={<Button type="primary" className={styles.send} icon={<Upload size={16} />} disabled={!canSend || !!busy && busy !== 'send'}
            loading={busy === 'send'} onClick={() => send()}>{t('remoteFileTransfer.send')}</Button>}
          ready={canSend} busy={!!busy} recovering={recovering} errorText={errorText}
          onAction={(id, command) => void run(id, () => bridge.action(parent, id, command), value => {
            updateTask(id, value)
            if (command === 'resume' && !shareTaskInHistory(value)) setSection('current')
          })}
          onReveal={(id, file) => void run(id, () => bridge.reveal(parent, id, file))}
          onDelete={setRemoval} />
          : !readError && <div className={styles.loading}><Spin /></div>}
      </div>
      <ConfirmDialog open={!!removal} danger title={t('deviceSharing.deleteTaskTitle')} description={t('deviceSharing.deleteTaskHint')}
        getContainer={overlayContainer} confirmLabel={t('deviceSharing.deleteRecord')} confirmLoading={busy === 'delete'}
        onCancel={() => setRemoval(undefined)} onConfirm={() => {
          if (removal) void run('delete', () => bridge.delete(parent, removal), () => {
            updateTask(removal)
            setRemoval(undefined)
          })
        }} />
    </ConfigProvider>
  </Modal>

  return <div className={styles.events} onDragOver={dragOver} onDragLeave={event => {
    if (!inPanel(event.relatedTarget)) setDragging(false)
  }} onDrop={event => {
    setDragging(false)
    if (!inPanel(event.target) || !event.dataTransfer.files.length) return
    event.preventDefault()
    event.stopPropagation()
    send('drop')
  }} onKeyDown={event => {
    if (event.repeat && (event.ctrlKey || event.metaKey) && event.code === 'KeyV' && inPanel(event.target)) event.preventDefault()
  }} onPaste={event => {
    if (!inPanel(event.target) || !event.clipboardData?.files.length) return
    event.preventDefault()
    event.stopPropagation()
    send('clipboard')
  }}>{modal}</div>
}
