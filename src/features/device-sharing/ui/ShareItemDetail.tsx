import { Button, Checkbox, Spin } from 'antd'
import { ChevronLeft, ChevronRight, Copy, Download, File, Pencil } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DeviceShareFile, DeviceShareItem, DeviceShareText, DeviceSharingBridge, RemoteResult } from '#common/contracts'
import { writeClipboardText } from '#shared/clipboard'
import { formatBytes } from '#shared/format'
import { FeedbackMessage } from '#shared/ui'
import { shareError } from '../model/presentation'
import { shareResult } from '../model/useDeviceShares'
import styles from './DeviceSharing.module.scss'
import catalog from './ShareCatalog.module.scss'

const previewPageChars = 32_768

function segmentBoundary(text: string, page: number) {
  const offset = Math.min(page * previewPageChars, text.length)
  const next = text.charCodeAt(offset)
  return next >= 0xdc00 && next <= 0xdfff ? offset - 1 : offset
}

interface Props {
  bridge: DeviceSharingBridge
  generation: string
  item: DeviceShareItem
  onDownload(started: boolean): void
  onEdit?(): void
  onRefreshCatalog(): void
  published?: boolean
}

type Details = { kind: 'file'; files: DeviceShareFile[] } | { kind: 'text'; value: DeviceShareText }

export function ShareItemDetail({ bridge, generation, item, onDownload, onEdit, onRefreshCatalog, published = false }: Props) {
  const { t } = useTranslation()
  const { id, source_id: sourceID, kind, version } = item
  const [attempt, setAttempt] = useState(0)
  const [offsets, setOffsets] = useState<string[]>([])
  const [localPage, setLocalPage] = useState(0)
  const [loaded, setLoaded] = useState<{ key: string; result: RemoteResult<Details> }>()
  const [selected, setSelected] = useState<string[]>()
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; description: string }>()
  const active = useRef(false)
  const requestID = useRef<string>(undefined)
  const actionPending = useRef(false)
  const offset = offsets[offsets.length - 1]
  const key = `${version}:${attempt}:${offset ?? ''}`

  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  useEffect(() => {
    let current = true
    const reference = { share_id: id, source_id: sourceID, version }
    const pendingID = bridge.stopDetailRead ? crypto.randomUUID() : undefined
    async function read() {
      if (kind === 'file') {
        const response = await shareResult(() => pendingID
          ? bridge.inspect(generation, reference, pendingID)
          : bridge.inspect(generation, reference))
        if (current) setLoaded({ key, result: response.ok ? { ok: true, value: { kind, files: response.value.files } } : response })
      } else {
        const response = await shareResult(() => pendingID
          ? bridge.readText(generation, reference, offset, pendingID)
          : bridge.readText(generation, reference, offset))
        if (current) setLoaded({ key, result: response.ok ? { ok: true, value: { kind, value: response.value } } : response })
      }
    }
    void read()
    return () => {
      current = false
      if (pendingID) void bridge.stopDetailRead?.(generation, pendingID).catch(() => undefined)
    }
  }, [bridge, generation, id, sourceID, kind, version, key, offset])

  const result = loaded?.key === key ? loaded.result : undefined
  const value = result?.ok ? result.value : undefined
  const files = value?.kind === 'file' ? value.files : []
  const fileIDs = selected ?? files.map(file => file.id)
  const text = value?.kind === 'text' ? value.value : undefined

  async function download() {
    if (actionPending.current) return
    actionPending.current = true
    setSaving(true)
    setFeedback(undefined)
    const response = await shareResult(() => bridge.download(generation, { source_id: sourceID, share_id: id, version }, requestID.current ??= crypto.randomUUID(), kind === 'file' ? fileIDs : undefined),
      { uncertainOnDisconnect: true })
    actionPending.current = false
    if (!active.current) return
    setSaving(false)
    if (response.ok) {
      requestID.current = undefined
      if (response.value) onDownload(true)
    } else {
      if (!response.uncertain) requestID.current = undefined
      else onDownload(false)
      setFeedback({ type: 'error', description: response.uncertain ? t('deviceSharing.resultUnknown') : shareError(t, response.code) })
    }
  }

  async function copy() {
    if (!text || text.truncated || offset) return
    try {
      await writeClipboardText(text.text)
      if (active.current) setFeedback({ type: 'success', description: t('deviceSharing.copied') })
    } catch {
      if (active.current) setFeedback({ type: 'error', description: t('deviceSharing.copyFailed') })
    }
  }

  function selectFiles(next: string[]) {
    requestID.current = undefined
    setSelected(next)
  }

  const hasLocalNext = !!text && (localPage + 1) * previewPageChars < text.text.length

  function retry() {
    if (result && !result.ok && result.code === 'share_version_changed') {
      onRefreshCatalog()
    } else {
      setAttempt(current => current + 1)
    }
  }

  return (
    <div className={catalog.content}>
      {!result && <div className={styles['inline-state']} role="status"><Spin size="small" />{t('deviceSharing.loadingDetails')}</div>}
      {result && !result.ok && <div className={styles['inline-state']} role="alert">
        <span>{shareError(t, result.code)}</span><Button size="small" onClick={retry}>{t('deviceSharing.retry')}</Button>
      </div>}
      {!!files.length && <>
        <div className={catalog['content-heading']}>
          {published ? <strong>{t('deviceSharing.fileCount', { count: files.length })}</strong>
            : <Checkbox checked={fileIDs.length === files.length} indeterminate={fileIDs.length > 0 && fileIDs.length < files.length}
              disabled={saving} onChange={event => selectFiles(event.target.checked ? files.map(file => file.id) : [])}>
              {t('deviceSharing.selectAllFiles', { count: files.length })}
            </Checkbox>}
        </div>
        <ul className={catalog['document-list']}>
          {files.map(file => <li key={file.id}>
            {published
              ? <ShareDocument file={file} />
              : <Checkbox checked={fileIDs.includes(file.id)} disabled={saving}
                onChange={event => selectFiles(event.target.checked ? [...fileIDs, file.id] : fileIDs.filter(fileID => fileID !== file.id))}>
                <ShareDocument file={file} />
              </Checkbox>}
          </li>)}
        </ul>
        <div className={catalog['content-actions']}>
          {published ? <Button icon={<Pencil size={15} />} onClick={onEdit}>{t('deviceSharing.editShare')}</Button> : <>
            <span>{t('deviceSharing.selectionCount', { count: fileIDs.length })}</span>
            <Button type="primary" icon={<Download size={15} />} loading={saving} disabled={!fileIDs.length} onClick={() => void download()}>{t('deviceSharing.download')}</Button>
          </>}
        </div>
      </>}
      {text && <>
        <div className={catalog['content-heading']}><strong>{t('deviceSharing.previewText')}</strong><span>{formatBytes(Number(text.total_bytes))}</span></div>
        <textarea className={catalog.preview} readOnly aria-label={t('deviceSharing.previewText')}
          value={text.text.slice(segmentBoundary(text.text, localPage), segmentBoundary(text.text, localPage + 1))} />
        {(offset || localPage > 0 || hasLocalNext || text.next_offset) && <div className={styles.actions}>
          <Button size="small" icon={<ChevronLeft size={15} />} disabled={!offset && !localPage}
            onClick={() => localPage ? setLocalPage(localPage - 1) : setOffsets(offsets.slice(0, -1))}>{t('deviceSharing.previousSegment')}</Button>
          <Button size="small" icon={<ChevronRight size={15} />} iconPlacement="end" disabled={!hasLocalNext && !text.next_offset}
            onClick={() => {
              if (hasLocalNext) setLocalPage(localPage + 1)
              else if (text.next_offset) { setOffsets([...offsets, text.next_offset]); setLocalPage(0) }
            }}>{t('deviceSharing.nextSegment')}</Button>
        </div>}
        {!published && (text.truncated || offset) && <span className={styles.muted}>
          {t('deviceSharing.longTextHint', { size: formatBytes(Number(text.total_bytes)) })}
        </span>}
        <div className={catalog['content-actions']}>
          {!text.truncated && !offset && <Button icon={<Copy size={15} />} onClick={() => void copy()}>{t('deviceSharing.copy')}</Button>}
          {published
            ? onEdit && <Button type="primary" icon={<Pencil size={15} />} onClick={onEdit}>
              {t('deviceSharing.editShare')}
            </Button>
            : <Button icon={<Download size={15} />} type={text.truncated || offset ? 'primary' : 'default'} loading={saving}
              onClick={() => void download()}>{t('deviceSharing.saveText')}</Button>}
        </div>
      </>}
      {feedback && <FeedbackMessage type={feedback.type} title={feedback.type === 'success' ? feedback.description : t('deviceSharing.operationFailed')}
        description={feedback.type === 'error' ? feedback.description : undefined} duration={5} onClose={() => setFeedback(undefined)} />}
    </div>
  )
}

function ShareDocument({ file }: { file: DeviceShareFile }) {
  return <span className={catalog.document}>
    <File size={16} aria-hidden="true" />
    <span title={file.name}>{file.name}</span>
    <small>{formatBytes(Number(file.size))}</small>
  </span>
}
