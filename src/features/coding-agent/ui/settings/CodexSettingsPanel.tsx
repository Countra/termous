import { useEffect, useState, type ReactNode } from 'react'
import { Button, Spin } from 'antd'
import { useTranslation } from 'react-i18next'
import { codingAgentEngineId, type CodingAgentConnection, type CodingAgentSettingsPatch } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { FeedbackMessage } from '#shared/ui'
import { useCodingAgentSettingsContext } from '../../model/useSettingsContext'
import { CodexSettingsForm } from './CodexSettingsForm'
import { resolveInstallation, useCodingAgentInstallations } from '../../model/useCodingAgentInstallations'
import styles from './CodingAgentSettings.module.scss'

const disconnected: CodingAgentConnection = { source_id: '', generation: '', state: 'disconnected', capabilities: {} }

export function CodexSettingsPanel({ api, selector, onSaved }: { api: CodingAgentGateway; selector: ReactNode; onSaved?: () => void }) {
  const { t } = useTranslation()
  const [revision, setRevision] = useState(0)
  const [saved, setSaved] = useState<Awaited<ReturnType<CodingAgentGateway['settings']>>>()
  const [connection, setConnection] = useState<CodingAgentConnection>(disconnected)
  const [error, setError] = useState('')
  const configuration = useCodingAgentSettingsContext(api, connection, '', connection.state === 'connected')
  const executable = saved?.value.executable ?? ''
  const detection = useCodingAgentInstallations(api, executable, !!saved)
  const installation = detection.installations && resolveInstallation(detection.installations, executable, saved?.value.installation_id ?? '')
  const availability = error || detection.error !== undefined ? 'failed' : !saved || detection.loading ? 'checking' : installation?.available ? 'available' : 'unavailable'
  const availabilityLabel = { checking: 'checkingEngine', failed: 'engineDetectionFailed', available: 'installationAvailable', unavailable: 'installationUnavailableStatus' } as const

  useEffect(() => {
    let current = true
    setError('')
    void api.settings().then(value => { if (current) setSaved(value) }).catch((cause: unknown) => {
      if (current) setError(cause instanceof Error ? cause.message : String(cause))
    })
    const accept = (value: CodingAgentConnection) => {
      if (current) setConnection(codingAgentEngineId(value) === 'codex' ? value : disconnected)
    }
    const abort = new AbortController()
    let streamed = false
    void api.snapshot(abort.signal).then(snapshot => { if (!streamed) accept(snapshot.connection) }).catch(() => {
      // 原生状态读取失败不影响本机设置编辑。
      if (!streamed) accept(disconnected)
    })
    const unsubscribe = api.subscribe(event => {
      if ((event.type === 'snapshot' || event.type === 'connection') && event.snapshot) {
        streamed = true
        accept(event.snapshot.connection)
      }
    }, () => { /* 原生状态流断开不阻止本机设置编辑。 */ })
    return () => { current = false; abort.abort(); unsubscribe() }
  }, [api, revision])

  async function save(patch: CodingAgentSettingsPatch) {
    if (!saved) throw new Error('CODING_AGENT_SETTINGS_UNAVAILABLE')
    try {
      const next = await api.saveSettings(saved.revision, patch)
      setSaved(next)
      onSaved?.()
      return next.value
    } catch (cause) {
      try { setSaved(await api.settings()) } catch { /* 保留保存失败的原始原因。 */ }
      throw cause
    }
  }

  return <div className={styles.layout}>
    <div className={styles['engine-bar']}>
      {selector}
      <span className={styles.availability} data-state={availability} aria-live="polite">
        <span aria-hidden="true" />{t(`codingAgent.${availabilityLabel[availability]}`)}
      </span>
    </div>
    {error ? <FeedbackMessage type="error" title={t('codingAgent.diagnostic.operations.settings_read')} description={error}
      action={<Button size="small" onClick={() => setRevision(value => value + 1)}>{t('codingAgent.diagnostic.retryRead')}</Button>} />
      : saved ? <CodexSettingsForm api={api} saved={saved.value} connection={connection} detection={detection} context={configuration.data}
        contextError={configuration.error} loading={configuration.loading} retry={configuration.refresh} save={save} />
        : <div className={styles.feedback}><Spin size="small" aria-label={t('codingAgent.loading')} /></div>}
  </div>
}
