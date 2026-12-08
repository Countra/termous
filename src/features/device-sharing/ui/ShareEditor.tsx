import { Alert, Button, Modal, Spin } from 'antd'
import { RefreshCw, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  deviceShareTextBytes, type DeviceShareAudience, type DeviceShareFileKind, type DeviceShareItem, type DeviceSharePeer,
  type DeviceSharePublish, type DeviceShareSelection, type DeviceShareText, type DeviceSharingBridge, type RemoteResult,
} from '#common/contracts'
import { CustomSelect, modalSurfaceStyles } from '#shared/ui'
import { shareError } from '../model/presentation'
import { useSharePeerRoster } from '../model/useSharePeerRoster'
import { shareResult } from '../model/useDeviceShares'
import { ShareAudienceFields } from './ShareAudienceFields'
import { ShareDraftContent, type ShareDraftKind } from './ShareDraftContent'
import styles from './ShareEditor.module.scss'

interface Props {
  bridge: DeviceSharingBridge
  generation: string
  peers: DeviceSharePeer[]
  item?: DeviceShareItem
  close(): void
  saved(item: DeviceShareItem): void
}

const defaultAudience: DeviceShareAudience = { all: true, device_ids: [] }

function sameAudience(left: DeviceShareAudience, right: DeviceShareAudience) {
  if (left.all || right.all) return left.all === right.all
  const devices = new Set(left.device_ids)
  const other = right.device_ids ?? []
  return devices.size === other.length && other.every(id => devices.has(id))
}

export function ShareEditor({ bridge, generation, peers, item, close, saved }: Props) {
  const { t } = useTranslation()
  const roster = useSharePeerRoster(bridge, generation, peers)
  const [kind, setKind] = useState<ShareDraftKind>('text')
  const [audience, setAudience] = useState(item?.audience ?? defaultAudience)
  const [hours, setHours] = useState<DeviceSharePublish['ttl_hours']>(24)
  const [draft, setDraft] = useState<string>()
  const [selection, setSelection] = useState<DeviceShareSelection>()
  const [busy, setBusy] = useState<'pick' | 'submit'>()
  const [failure, setFailure] = useState<Extract<RemoteResult<never>, { ok: false }>>()
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ attempt: number; result: RemoteResult<DeviceShareText> }>()
  const active = useRef(false)
  const grant = useRef<string>(undefined)
  const pending = useRef(false)
  const requestID = useRef<string>(undefined)
  const itemID = item?.id
  const sourceID = item?.source_id
  const version = item?.version
  const editable = item?.kind === 'text' && item.state === 'ready' && !!version && Number(item.size) <= deviceShareTextBytes

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      const id = grant.current
      if (id) void shareResult(() => bridge.release(generation, id))
    }
  }, [bridge, generation])

  useEffect(() => {
    if (!editable || !itemID || !sourceID) return
    let current = true
    void shareResult(() => bridge.readText(generation, { source_id: sourceID, share_id: itemID, version: attempt === 0 ? version : undefined }))
      .then(result => { if (current) setLoaded({ attempt, result }) })
    return () => { current = false }
  }, [bridge, generation, editable, itemID, sourceID, version, attempt])

  const response = loaded?.attempt === attempt ? loaded.result : undefined
  const base = response?.ok ? response.value : undefined
  const text = draft ?? base?.text ?? ''
  const size = new TextEncoder().encode(text).byteLength
  const issue = failure ?? (response && !response.ok ? response : undefined)
  const conflict = issue?.code === 'share_version_changed'
  const changedText = !!base && draft !== undefined && draft !== base.text
  const changedAudience = !sameAudience(audience, item?.audience ?? defaultAudience)
  const trustedIDs = new Set(roster.map(peer => peer.id))
  const deviceIDs = (audience.device_ids ?? []).filter(id => trustedIDs.has(id))
  const validAudience = audience.all || deviceIDs.length > 0
  const validText = size > 0 && size <= deviceShareTextBytes
  const expectedVersion = base?.version || (attempt === 0 ? version : undefined)
  const canSubmit = !busy && (item
    ? (changedText || changedAudience) && (!changedAudience || validAudience)
      && (!changedText || validText && !!expectedVersion && !conflict && !base?.truncated)
      && (!editable || !!response) && (!conflict || draft === undefined)
    : validAudience && (!!selection || kind === 'text' && validText))

  function edited() {
    requestID.current = undefined
    if (!conflict) setFailure(undefined)
  }

  function setFileSelection(next?: DeviceShareSelection) {
    const previous = grant.current
    grant.current = next?.id
    setSelection(next)
    if (previous && previous !== next?.id) void shareResult(() => bridge.release(generation, previous))
  }

  async function pick(mode: DeviceShareFileKind) {
    if (pending.current) return
    pending.current = true
    setBusy('pick')
    setFailure(undefined)
    const result = await shareResult(() => bridge.pick(generation, mode))
    pending.current = false
    if (!active.current) {
      if (result.ok && result.value) {
        const { id } = result.value
        void shareResult(() => bridge.release(generation, id))
      }
      return
    }
    setBusy(undefined)
    if (!result.ok) {
      setFailure(result)
      return
    }
    if (!result.value) return
    const picked = result.value
    if (mode === 'files') {
      edited()
      setFileSelection(picked)
    } else if (picked.text && !picked.text.truncated) {
      edited()
      setFileSelection()
      setDraft(picked.text.text)
      void shareResult(() => bridge.release(generation, picked.id))
    } else if (picked.text && !item) {
      edited()
      setFileSelection(picked)
    } else {
      void shareResult(() => bridge.release(generation, picked.id))
      setFailure({ ok: false, code: picked.text ? 'share_text_limit' : 'share_file_selection_invalid' })
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!canSubmit || pending.current) return
    pending.current = true
    setBusy('submit')
    setFailure(undefined)
    const confirmedAudience = { all: audience.all, device_ids: audience.all ? [] : deviceIDs }
    const result = await shareResult(() => {
      if (item && changedText && expectedVersion) {
        return bridge.editText(generation, item.id, {
          expected_version: expectedVersion, text, request_id: requestID.current ??= crypto.randomUUID(),
          ...(changedAudience ? { audience: confirmedAudience } : {}),
        })
      }
      if (item) return bridge.visibility(generation, item.id, confirmedAudience)
      const request = { request_id: requestID.current ??= crypto.randomUUID(), audience: confirmedAudience, ttl_hours: hours }
      return bridge.publish(generation, selection
        ? { ...request, kind: kind === 'text' ? 'text_file' : 'files', selection_id: selection.id }
        : { ...request, kind: 'text', text })
    }, { uncertainOnDisconnect: true })
    pending.current = false
    if (!active.current) return
    setBusy(undefined)
    if (result.ok) saved(result.value)
    else setFailure(result)
  }

  const title = t(item ? 'deviceSharing.editShare' : 'deviceSharing.newShare')
  return <Modal open centered width={560} title={title}
    rootClassName={modalSurfaceStyles.root} className={styles.dialog}
    closeIcon={<X size={16} aria-hidden="true" />} closable={busy !== 'submit'} keyboard={busy !== 'submit'}
    mask={{ closable: false }} footer={null} onCancel={close}>
    <form className={styles.editor} aria-label={title} data-termous-shortcut-exclusive="true"
      onSubmit={event => void submit(event)}>
      <div className={styles.fields}>
        {issue && <Alert type={conflict ? 'warning' : 'error'} showIcon
          title={issue.uncertain ? t('deviceSharing.resultUnknown') : shareError(t, issue.code)}
          action={(conflict || response?.ok === false) && <Button size="small" icon={<RefreshCw size={14} />} onClick={() => {
            setFailure(undefined)
            requestID.current = undefined
            setAttempt(current => current + 1)
          }}>{t('deviceSharing.loadLatestText')}</Button>} />}
        {editable && !response && <div className={styles.loading} role="status"><Spin size="small" />{t('deviceSharing.loadingDetails')}</div>}
        {(!item || base && !base.truncated) && <ShareDraftContent kind={kind} editing={!!item} text={text} size={size}
          busy={busy} selection={selection} onKindChange={next => { edited(); setFileSelection(); setKind(next) }}
          onTextChange={value => { edited(); setDraft(value) }} onPick={next => void pick(next)}
          onClear={() => { edited(); setFileSelection() }} />}
        {item && (!editable || base?.truncated) && <div className={styles.item} title={item.title}>{item.title}</div>}
        {item?.kind === 'text' && item.state === 'ready' && (!editable || base?.truncated) &&
          <p className={styles.hint}>{t('deviceSharing.textEditLimit')}</p>}
        {attempt > 0 && draft !== undefined && base && !base.truncated && <details>
          <summary>{t('deviceSharing.latestText')}</summary>
          <textarea className={styles.preview} readOnly rows={4} aria-label={t('deviceSharing.latestText')} value={base.text} />
        </details>}
        <div className={styles.settings}>
          {!item && <CustomSelect className={styles.expiry} label={t('deviceSharing.expiry')} value={String(hours)} disabled={!!busy}
            options={[{ value: '1', label: t('deviceSharing.hour') }, { value: '24', label: t('deviceSharing.day') }, { value: '168', label: t('deviceSharing.week') }]}
            onChange={value => { edited(); setHours(Number(value) as DeviceSharePublish['ttl_hours']) }} />}
          <ShareAudienceFields peers={roster} value={audience} disabled={!!busy}
            onChange={value => { edited(); setAudience(value) }} />
        </div>
      </div>
      <div className={styles.footer}>
        <Button disabled={busy === 'submit'} onClick={close}>{t('app.cancel')}</Button>
        <Button type="primary" htmlType="submit" disabled={!canSubmit} loading={busy === 'submit'}>
          {t(item ? 'deviceSharing.saveTextChanges' : 'deviceSharing.publish')}
        </Button>
      </div>
    </form>
  </Modal>
}
