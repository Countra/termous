import { useId, useRef, useState } from 'react'
import { Button } from 'antd'
import { ArrowRight, LoaderCircle, RefreshCw, Settings2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentConnection, CodingAgentSettings, CodingAgentSnapshot } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { FeedbackMessage } from '#shared/ui'
import { codingAgentEnginePresentation } from './enginePresentation'
import { resolveInstallation, useCodingAgentInstallations } from '../../model/useCodingAgentInstallations'
import { codingAgentFeedback, type CodingAgentFeedback } from '../../model/feedback'
import { CodingAgentFeedbackNotice } from '../primitives/CodingAgentFeedbackNotice'
import styles from './CodingAgentEngines.module.scss'

export function CodingAgentEngines({ api, settings, settingsError, retrySettings, connection, closing, onConnected, onOpenSettings, retryDisconnect, disconnecting }: {
  api: CodingAgentGateway
  settings?: CodingAgentSettings
  settingsError?: string
  retrySettings?: () => void
  connection: CodingAgentConnection
  closing?: boolean
  onConnected: (value: CodingAgentSnapshot) => void
  onOpenSettings?: () => void
  retryDisconnect?: () => Promise<void>
  disconnecting?: boolean
}) {
  const { t } = useTranslation()
  const statusId = useId()
  const engine = codingAgentEnginePresentation('codex')
  const executable = settings?.executable ?? ''
  const preferredId = settings?.installation_id ?? ''
  const stopping = closing || connection.state === 'disconnecting'
  const discovery = useCodingAgentInstallations(api, executable, !!settings && !stopping && connection.state === 'disconnected')
  const installation = discovery.installations && resolveInstallation(discovery.installations, executable, preferredId)
  const selection = JSON.stringify([executable, preferredId])
  const [failure, setFailure] = useState<{ selection: string; feedback: CodingAgentFeedback }>()
  const [dismissedGeneration, setDismissedGeneration] = useState<string>()
  const [starting, setStarting] = useState(false)
  const connecting = useRef(false)
  const busy = starting || connection.state === 'connecting' || stopping
  const checking = (!settings && settingsError === undefined) || discovery.loading
  const showProgress = busy || checking
  const available = !!installation?.available
  const state = stopping ? 'disconnecting' : busy ? 'connecting' : checking ? 'checkingEngine' : available ? 'engineAvailable' : 'engineUnavailable'
  const unavailableReason = installation?.error || t(preferredId || executable ? 'codingAgent.installationUnavailable' : 'codingAgent.notFound')
  const connectionFailure = failure?.selection === selection ? failure.feedback
    : !starting && connection.error && dismissedGeneration !== connection.generation
      ? { operation: connection.diagnostic?.operation ?? 'connect', message: connection.error, diagnostic: connection.diagnostic } : undefined
  const reason = connectionFailure?.diagnostic?.reason

  async function connect() {
    if (!installation?.available || connecting.current || busy || checking) return
    connecting.current = true
    setStarting(true)
    setFailure(undefined)
    try {
      onConnected(await api.connect(preferredId || installation.id, executable))
    } catch (cause) {
      setFailure({ selection, feedback: codingAgentFeedback(cause, 'connect') })
      discovery.refresh()
    } finally {
      connecting.current = false
      setStarting(false)
    }
  }

  return <main className={styles.page}>
    <div className={styles.catalog}>
      <header className={styles.heading}>
        <h2>{t('codingAgent.launcherTitle')}</h2>
        <p>{t('codingAgent.launcherDescription')}</p>
      </header>
      <section className={styles.launcher} aria-label={t('codingAgent.engines')}>
        <button type="button" className={styles.engine} disabled={!available || busy || checking}
          aria-label={engine.name} aria-describedby={statusId} aria-busy={showProgress || undefined}
          onClick={() => void connect()}>
          <span className={styles.mark}><engine.Icon size={27} /></span>
          <span className={styles.label}>
            <strong>{engine.name}</strong>
            <span id={statusId} className={styles.status} aria-live="polite">
              {!showProgress && <span className={styles.dot} data-state={state} aria-hidden="true" />}{t(`codingAgent.${state}`)}
              {available && !showProgress && installation?.version && <span className={styles.version}>{installation.version.replace(/^codex-cli\s+/i, '')}</span>}
            </span>
          </span>
          {showProgress && <LoaderCircle size={14} className={styles.spinner} aria-hidden="true" />}
          {available && !showProgress && <span className={styles.enter} aria-hidden="true">
            <span>{t('codingAgent.connect')}</span><ArrowRight size={16} className={styles.arrow} />
          </span>}
        </button>
        {settingsError && <FeedbackMessage type="error" title={t('codingAgent.diagnostic.operations.settings_read')} description={settingsError}
          action={retrySettings && <Button size="small" onClick={retrySettings}>{t('codingAgent.diagnostic.retryRead')}</Button>} />}
        {!settingsError && connectionFailure && <CodingAgentFeedbackNotice feedback={connectionFailure}
          action={reason === 'cleanup_failed' && retryDisconnect
            ? <Button size="small" loading={disconnecting} onClick={() => { setFailure(undefined); void retryDisconnect() }}>{t('codingAgent.diagnostic.retryDisconnect')}</Button>
            : reason === 'installation_unavailable' && onOpenSettings
              ? <Button size="small" onClick={onOpenSettings}>{t('codingAgent.diagnostic.selectInstallation')}</Button>
              : available && !showProgress && !stopping && reason !== 'cleanup_failed'
                ? <Button size="small" onClick={() => void connect()}>{t('codingAgent.diagnostic.reconnect')}</Button> : undefined} />}
        {!settingsError && !connectionFailure && discovery.error && <CodingAgentFeedbackNotice feedback={codingAgentFeedback(discovery.error, 'discover')}
          action={<Button size="small" disabled={busy || checking} onClick={discovery.refresh}>{t('codingAgent.detect')}</Button>} />}
        {!available && !busy && !checking && settingsError === undefined && !discovery.error && <p className={styles.hint}>{unavailableReason}</p>}
        <div className={styles.actions}>
          <Button type="text" size="small" icon={<RefreshCw size={14} aria-hidden="true" />}
            disabled={busy || checking} onClick={() => {
              setFailure(undefined)
              setDismissedGeneration(connection.generation)
              if (settingsError !== undefined) retrySettings?.()
              else discovery.refresh()
            }}>{t(settingsError === undefined ? 'codingAgent.detect' : 'codingAgent.retry')}</Button>
          {onOpenSettings && <Button type="text" size="small" icon={<Settings2 size={15} aria-hidden="true" />}
            onClick={onOpenSettings}>{t('codingAgent.engineSettings')}</Button>}
        </div>
      </section>
    </div>
  </main>
}
