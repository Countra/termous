import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, App as AntdApp, Button, Modal, Tabs } from 'antd'
import { Check, Clipboard, FileCode2, FileJson2, KeyRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CodexMark, type CodexMcpGateway } from '#entities/coding-agent'
import type { McpClientToken } from '#entities/mcp-access'
import { getTermousBridge } from '#shared/bridge'
import { termousNotificationClassName } from '#shared/ui'
import { buildCodexMcpConfig } from '../model/codexMcpConfig'
import { McpCodexImport } from './McpCodexImport'
import styles from './McpTokenDialog.module.scss'

type ConfigTab = 'config' | 'codexConfig' | 'codexImport'
type CopyTarget = 'token' | Exclude<ConfigTab, 'codexImport'>

const initialCopyState: Record<CopyTarget, boolean> = {
  token: false,
  config: false,
  codexConfig: false,
}

export function McpTokenDialog({
  result,
  endpoint,
  codexMcp,
  onClose,
}: {
  result: McpClientToken | null
  endpoint: string
  codexMcp?: CodexMcpGateway
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { notification } = AntdApp.useApp()
  const [closing, setClosing] = useState(false)
  const [importing, setImporting] = useState(false)
  const [activeConfigTab, setActiveConfigTab] = useState<ConfigTab>('config')
  const [copying, setCopying] = useState<CopyTarget | null>(null)
  const [copied, setCopied] = useState(initialCopyState)
  const [copyAnnouncement, setCopyAnnouncement] = useState('')
  const closeFrameRef = useRef(0)
  const operationRef = useRef(0)
  const feedbackTimersRef = useRef<Partial<Record<CopyTarget, number>>>({})
  const visibleResult = closing ? null : result
  const artifacts = useMemo(() => {
    if (!visibleResult) return { config: '', codexConfig: '' }
    return {
      config: JSON.stringify({
        mcpServers: {
          termous: {
            type: 'http',
            url: endpoint,
            headers: { Authorization: `Bearer ${visibleResult.token}` },
          },
        },
      }, null, 2),
      codexConfig: buildCodexMcpConfig(endpoint, visibleResult.token),
    }
  }, [endpoint, visibleResult])

  useEffect(() => {
    if (result) setActiveConfigTab('config')
  }, [result])

  useEffect(() => () => {
    operationRef.current += 1
    window.cancelAnimationFrame(closeFrameRef.current)
    for (const timer of Object.values(feedbackTimersRef.current)) {
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [])

  const resetCopyFeedback = () => {
    for (const timer of Object.values(feedbackTimersRef.current)) {
      if (timer !== undefined) window.clearTimeout(timer)
    }
    feedbackTimersRef.current = {}
    setCopied(initialCopyState)
    setCopyAnnouncement('')
  }

  const close = () => {
    operationRef.current += 1
    resetCopyFeedback()
    setCopying(null)
    setClosing(true)
    window.cancelAnimationFrame(closeFrameRef.current)
    closeFrameRef.current = window.requestAnimationFrame(() => {
      onClose()
      setClosing(false)
    })
  }

  const copy = async (target: CopyTarget, value: string) => {
    const operation = operationRef.current
    setCopying(target)
    try {
      await copyText(value)
      if (operation !== operationRef.current) return
      const announcement = target === 'token'
        ? t('settings.mcp.tokenCopied')
        : target === 'config'
          ? t('settings.mcp.configCopied')
          : t('settings.mcp.codexConfigCopied')
      setCopied((current) => ({ ...current, [target]: true }))
      setCopyAnnouncement(announcement)
      const previousTimer = feedbackTimersRef.current[target]
      if (previousTimer !== undefined) window.clearTimeout(previousTimer)
      feedbackTimersRef.current[target] = window.setTimeout(() => {
        setCopied((current) => ({ ...current, [target]: false }))
        setCopyAnnouncement((current) => current === announcement ? '' : current)
        delete feedbackTimersRef.current[target]
      }, 1800)
    } catch {
      if (operation !== operationRef.current) return
      notification.error({
        title: t('settings.mcp.operationFailed'),
        duration: 4,
        className: termousNotificationClassName,
      })
    } finally {
      if (operation === operationRef.current) setCopying(null)
    }
  }

  const configurationTabs = [
    {
      key: 'config', icon: FileJson2, label: t('settings.mcp.configFileTab'),
      format: 'JSON', copyLabel: t('settings.mcp.copyConfigLabel'),
    },
    {
      key: 'codexConfig', icon: FileCode2, label: t('settings.mcp.codexTab'),
      format: 'TOML', path: '~/.codex/config.toml', hint: t('settings.mcp.codexManualHint'),
      copyLabel: t('settings.mcp.copyCodexConfigLabel'),
    },
  ] as const

  return (
    <Modal
      open={Boolean(result)}
      centered
      width={680}
      rootClassName={styles['token-modal-root']}
      title={(
        <div className={styles['token-title']}>
          <span aria-hidden="true"><KeyRound size={17} /></span>
          <div>
            <strong>{t('settings.mcp.tokenTitle')}</strong>
            {result?.client.name ? <small>{result.client.name}</small> : null}
          </div>
        </div>
      )}
      footer={(
        <Button type="default" disabled={closing || importing} onClick={close}>
          {t('settings.mcp.tokenSaved')}
        </Button>
      )}
      closable={false}
      keyboard={false}
      mask={{ closable: false }}
      destroyOnHidden
    >
      {visibleResult ? (
        <div className={styles['token-dialog']}>
          <Alert
            className={styles['token-notice']}
            type="warning"
            showIcon
            title={t('settings.mcp.tokenOnce')}
          />

          <section className={styles['credential-section']} aria-labelledby="mcp-token-value-title">
            <h3 id="mcp-token-value-title">{t('settings.mcp.tokenValue')}</h3>
            <div className={styles['secret-control']}>
              <code>{visibleResult.token}</code>
              <Button
                type="text"
                className={copied.token ? styles['is-copied'] : ''}
                icon={copied.token ? <Check size={15} /> : <Clipboard size={15} />}
                loading={copying === 'token'}
                disabled={copying !== null && copying !== 'token'}
                aria-label={t('settings.mcp.copyTokenLabel')}
                onClick={() => void copy('token', visibleResult.token)}
              >
                {copied.token ? t('settings.mcp.copied') : t('app.copy')}
              </Button>
            </div>
          </section>

          <section className={styles['credential-section']} aria-labelledby="mcp-client-config-title">
            <h3 id="mcp-client-config-title">{t('settings.mcp.clientConfig')}</h3>
            <Tabs
              className={styles['config-tabs']}
              activeKey={activeConfigTab}
              onChange={(key) => setActiveConfigTab(key as ConfigTab)}
              tabBarGutter={0}
              animated={false}
              items={[...configurationTabs.map(({ key, icon: Icon, label, format, copyLabel, ...detail }) => ({
                key,
                label: <span className={styles['tab-label']}><Icon size={14} aria-hidden="true" />{label}</span>,
                children: (
                  <div className={styles['artifact-panel']}>
                    <header className={styles['artifact-toolbar']}>
                      <div className={styles['artifact-label']}>
                        <span>{format}</span>
                        {'path' in detail && <code>{detail.path}</code>}
                      </div>
                      <Button
                        type="text"
                        className={`${styles['config-copy']} ${copied[key] ? styles['is-copied'] : ''}`}
                        icon={copied[key] ? <Check size={15} /> : <Clipboard size={15} />}
                        loading={copying === key}
                        disabled={copying !== null && copying !== key}
                        aria-label={copyLabel}
                        onClick={() => void copy(key, artifacts[key])}
                      >
                        {copied[key] ? t('settings.mcp.copied') : t('app.copy')}
                      </Button>
                    </header>
                    {'hint' in detail && <p className={styles['artifact-note']}>{detail.hint}</p>}
                    <pre tabIndex={0} aria-label={label}>{artifacts[key]}</pre>
                  </div>
                ),
              })), {
                key: 'codexImport',
                label: <span className={styles['tab-label']}><CodexMark size={14} />{t('settings.mcp.codexImportTab')}</span>,
                children: <McpCodexImport key={`${visibleResult.client.id}:${visibleResult.client.revision}`}
                  gateway={codexMcp} credential={visibleResult} busy={importing} onBusy={setImporting} />,
              }]}
            />
          </section>

          <span className={styles['copy-status']} aria-live="polite" aria-atomic="true">
            {copyAnnouncement}
          </span>
        </div>
      ) : null}
    </Modal>
  )
}

async function copyText(value: string) {
  const bridge = getTermousBridge()
  if (bridge?.clipboard) {
    await bridge.clipboard.writeText(value)
    return
  }
  await navigator.clipboard.writeText(value)
}
