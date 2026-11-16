import { useEffect, useRef, useState } from 'react'
import { Button, Input, Alert } from 'antd'
import { FolderOpen, PlugZap, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { SelectControl } from '#shared/ui'
import { getTermousBridge } from '#shared/bridge'
import type { CodingAgentInstallation, CodingAgentSettings, CodingAgentSnapshot } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import styles from './CodingAgent.module.scss'

export function CodingAgentConnection({ api, settings, onConnected, onSave, onError }: { api: CodingAgentGateway; settings?: CodingAgentSettings; onConnected: (snapshot: CodingAgentSnapshot) => void; onSave: (value: CodingAgentSettings) => Promise<void>; onError: (error: string) => void }) {
  const { t } = useTranslation()
  const [customPath, setPath] = useState<string>()
  const path = customPath ?? settings?.executable ?? ''
  const [installations, setInstallations] = useState<CodingAgentInstallation[]>([])
  const [selected, setSelected] = useState(settings?.installation_id ?? '')
  const [busy, setBusy] = useState(false)
  const [detected, setDetected] = useState(false)
  const [detectedPath, setDetectedPath] = useState('')
  const request = useRef({ revision: 0 })
  useEffect(() => {
    if (!settings) return
    const tracker = request.current
    const revision = ++tracker.revision
    void api.discover(settings.executable).then((items) => {
      if (revision !== tracker.revision) return
      setInstallations(items)
      setDetected(true)
      setDetectedPath(settings.executable)
      setSelected(settings.installation_id || items.find((i) => i.available)?.id || '')
    }).catch((e: Error) => { if (revision === tracker.revision) onError(e.message) })
    return () => { tracker.revision++ }
  }, [api, settings, onError])
  async function detect() {
    const revision = ++request.current.revision
    setBusy(true)
    setDetected(false)
    try {
      const items = await api.discover(path)
      if (revision !== request.current.revision) return
      setInstallations(items)
      setDetected(true)
      setDetectedPath(path)
      // 已选择的来源失效时保留身份，让用户明确选择替代来源。
      if (!selected) setSelected(items.find((i) => i.available)?.id ?? '')
    } catch (e) {
      if (revision === request.current.revision) onError(e instanceof Error ? e.message : String(e))
    } finally {
      if (revision === request.current.revision) setBusy(false)
    }
  }
  const selectedAvailable = installations.some((i) => i.id === selected && i.available)
  const canConnect = detected && path === detectedPath && selectedAvailable
  async function connect() {
    if (!canConnect || busy) return
    setBusy(true)
    try {
      const value = await api.connect(selected, path)
      onConnected(value)
      await onSave({ installation_id: selected, executable: path, recent_directories: settings?.recent_directories ?? [] })
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return <div className={styles.connection}>
    <div className={styles.mark}><PlugZap size={28} aria-hidden="true" /></div>
    <h2>Coding Agent</h2><p>{t('codingAgent.subtitle')}</p>
    <label>{t('codingAgent.executable')}<Input disabled={busy} value={path} onChange={(e) => setPath(e.target.value)} suffix={<Button disabled={busy} type="text" size="small" aria-label={t('codingAgent.selectExecutable')} icon={<FolderOpen size={15} />} onClick={() => { void getTermousBridge()?.files?.pickFiles().then((paths) => { if (paths[0]) setPath(paths[0]) }).catch((e: Error) => onError(e.message)) }} />} /></label>
    <label>{t('codingAgent.installation')}<SelectControl disabled={busy} value={selected || undefined} onChange={setSelected} options={installations.map((i) => ({ value: i.id, label: `${i.kind} · ${i.version || i.path}${i.error ? ` · ${i.error}` : ''}`, disabled: !i.available }))} /></label>
    {detected && !installations.some((i) => i.available) && <Alert type="info" title={t('codingAgent.notFound')} />}
    {detected && selected && !selectedAvailable && <Alert type="warning" title={t('codingAgent.installationUnavailable')} />}
    <div className={styles.actions}><Button icon={<RefreshCw size={15} />} loading={busy} onClick={() => void detect()}>{t('codingAgent.detect')}</Button><Button type="primary" disabled={!canConnect} loading={busy} onClick={() => void connect()}>{t('codingAgent.connect')}</Button></div>
  </div>
}
