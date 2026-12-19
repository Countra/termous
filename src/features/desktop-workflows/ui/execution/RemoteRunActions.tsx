import { Alert, Button, Input } from 'antd'
import { Camera, ShieldCheck, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Run } from '#entities/desktop-workflow'
import type { RemoteWorkflow } from '../../api/remoteWorkflow'
import { workflowError } from '../../model/messages'
import styles from './RemoteRunActions.module.scss'

export function RemoteRunActions({ remote, run, refresh }: { remote: RemoteWorkflow; run: Run; refresh: () => Promise<void> }) {
  const { t } = useTranslation()
  const pending = run.pending
  const request = useRef<AbortController | undefined>(undefined)
  const [capture, setCapture] = useState<{ src: string; frame: string; loaded?: boolean }>()
  const [credentials, setCredentials] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<'preview' | 'answer'>()
  const [error, setError] = useState<unknown>()
  const [expired, setExpired] = useState(false)
  const needsCredentials = pending?.kind === 'credentials' || pending?.kind === 'vnc_credentials'
  const needsIdentity = pending?.kind === 'certificate' || pending?.kind === 'ssh_certificate' || pending?.kind === 'vnc_verification'
  const fields = needsCredentials && Array.isArray(pending.fields) ? pending.fields : []
  const supported = !pending || pending.kind === 'unlock' || pending.kind === 'handoff' && remote.access.access === 'manage' ||
    needsIdentity && !!pending.fingerprint || needsCredentials && fields.length > 0 && fields.length <= 3 &&
    fields.every(key => ['username', 'password', 'target'].includes(key)) && new Set(fields).size === fields.length
  const unlock = pending?.kind === 'unlock'
  const canPreview = unlock || !pending && run.state !== 'preparing'
  useEffect(() => {
    if (!pending?.expires_at) return
    const remaining = Date.parse(pending.expires_at) - Date.now()
    const timer = window.setTimeout(() => {
      request.current?.abort()
      setExpired(true); setCredentials({}); setCapture(undefined)
    }, Math.max(0, remaining))
    return () => window.clearTimeout(timer)
  }, [pending?.expires_at])
  useEffect(() => () => { request.current?.abort() }, [])
  useEffect(() => {
    const src = capture?.src
    return () => { if (src) URL.revokeObjectURL(src) }
  }, [capture?.src])
  const show = async () => {
    if (busy || expired) return
    const abort = new AbortController()
    request.current = abort
    setBusy('preview'); setError(undefined); setCapture(undefined)
    try {
      const { blob, frame } = await remote.preview(run.id, abort.signal)
      if (!abort.signal.aborted) setCapture({ src: URL.createObjectURL(blob), frame })
    } catch (failure) {
      if (!abort.signal.aborted) setError(failure)
    } finally {
      if (!abort.signal.aborted) setBusy(undefined)
    }
  }
  const decide = async (accept: boolean) => {
    if (!pending || !supported || busy || expired || accept && unlock && (!capture?.loaded || !capture.frame)) return
    setBusy('answer'); setError(undefined); setCredentials({})
    try {
      await remote.answer(run.id, {
        id: pending.id, revision: pending.revision, accept,
        ...(accept ? credentials : {}), frame_id: accept && unlock ? capture?.frame : undefined,
      })
    } catch (failure) {
      setError(failure)
    } finally {
      setCapture(undefined)
      await refresh()
      setBusy(undefined)
    }
  }
  if (!pending && !canPreview) return null
  if (!supported) return <Alert type="warning" title={t('desktopWorkflow.remote.unknown')} />
  return <section className={styles.actions}>
    {pending && <><strong><ShieldCheck size={16} />{t('desktopWorkflow.remote.' + pending.kind)}</strong>
      {pending.target && <span>{pending.target}</span>}
      {pending.fingerprint && <code>{pending.fingerprint}</code>}
      {!expired && fields.map(field => <label key={field}>{t('desktopWorkflow.remote.' + field)}
        <Input type={field === 'password' ? 'password' : 'text'} autoComplete="off" spellCheck={false}
          disabled={!!busy} value={credentials[field] ?? ''} onChange={event => setCredentials({ ...credentials, [field]: event.target.value })} />
      </label>)}
    </>}
    {capture && <img src={capture.src} alt={t('desktopWorkflow.remote.preview')} onLoad={() => setCapture({ ...capture, loaded: true })}
      onError={() => { setCapture(undefined); setError(new Error(t('desktopWorkflow.remote.previewFailed'))) }} />}
    {!!error && <Alert type="error" title={workflowError(error, t)} />}
    {expired ? <Alert type="warning" title={t('desktopWorkflow.remote.expired')} /> : <div className={styles.controls}>
      {canPreview && <Button icon={<Camera size={15} />} loading={busy === 'preview'} disabled={!!busy} onClick={() => void show()}>
        {t(capture ? 'desktopWorkflow.refresh' : 'desktopWorkflow.remote.preview')}</Button>}
      {capture && <Button icon={<X size={14} />} aria-label={t('app.close')} onClick={() => setCapture(undefined)} />}
      {pending && <>
        <Button disabled={!!busy} onClick={() => void decide(false)}>{t('desktopWorkflow.remote.reject')}</Button>
        <Button type="primary" danger={pending.kind === 'handoff'} loading={busy === 'answer'} onClick={() => void decide(true)}
          disabled={!!busy || fields.some(field => !credentials[field]) || unlock && (!capture?.loaded || !capture.frame)}>
          {t(unlock ? 'desktopWorkflow.remote.confirmFrame' : pending.kind === 'handoff' ? 'desktopWorkflow.remote.takeover' : 'desktopWorkflow.remote.confirm')}</Button>
      </>}
    </div>}
  </section>
}
