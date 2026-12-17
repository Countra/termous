import type { ReactNode } from 'react'
import { Modal, Spin } from 'antd'
import { Check, CircleAlert, PlugZap, Terminal, Unplug } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { FeedbackMessage, modalSurfaceStyles } from '#shared/ui'
import type { AgentIntegrationSource } from '#entities/agent-integrations'
import { httpMCPAuth } from '../model/mcpAuthentication'
import styles from './MCPProvisionDialog.module.scss'

export function MCPProvisionSurface({ source, title, status, busy, done, error, note, actions, onClose, closeDisabled, children }: {
  source: AgentIntegrationSource
  title: string
  status: string
  busy: boolean
  done: boolean
  error: string
  note?: string
  actions: ReactNode
  onClose(): void
  closeDisabled?: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  const auth = httpMCPAuth(source.mcp)
  return <Modal open centered width={720} rootClassName={modalSurfaceStyles.root} className={styles.modal}
    title={<div className={styles.title}><PlugZap size={18} /><span>{title}</span></div>}
    onCancel={onClose} closable={!closeDisabled} keyboard={!closeDisabled} mask={{ closable: !closeDisabled }}
    footer={<div className={styles.footer}>
      <span className={styles['footer-note']}>{note}</span>
      <div className={styles.actions}>{actions}</div>
    </div>}>
    <div className={styles.body}>
      <div className={styles.identity}>
        <span className={styles['source-icon']}>{auth ? <Unplug size={23} strokeWidth={1.5} /> : <Terminal size={23} strokeWidth={1.5} />}</span>
        <div className={styles['source-name']}><strong>{source.name}</strong>
          <span>{t(auth ? 'mcpPreparation.http' : source.mcp?.mode === 'managed_npm' ? 'mcpPreparation.managed' : 'mcpPreparation.external')}</span>
        </div>
        <span className={styles.status} data-tone={done ? 'success' : error ? 'error' : undefined} role="status" aria-live="polite">
          {busy ? <Spin size="small" /> : done ? <Check size={14} /> : error ? <CircleAlert size={14} /> : undefined}
          {status}
        </span>
      </div>
      <section className={styles.section} aria-label={t('mcpPreparation.connectionDetails')}>
        <h4>{t('mcpPreparation.connectionDetails')}</h4>
        <dl className={styles.facts}>
          {auth ? <>
            <div><dt>{t('extensions.url')}</dt><dd><code>{source.mcp?.url}</code></dd></div>
            <div><dt>{t('extensions.auth')}</dt><dd>{auth === 'oauth' ? 'OAuth' : t(auth === 'headers' ? 'extensions.headerAuth' : 'extensions.noAuth')}</dd></div>
          </> : <>
            <div><dt>{t('extensions.command')}</dt><dd><code>{source.mcp?.command}</code></dd></div>
            <div><dt>{t('mcpPreparation.arguments')}</dt><dd><code>{JSON.stringify(source.mcp?.args ?? [])}</code></dd></div>
            {source.mcp?.cwd && <div><dt>{t('extensions.cwd')}</dt><dd><code>{source.mcp.cwd}</code></dd></div>}
          </>}
        </dl>
      </section>
      {children}
    </div>
    {error && <FeedbackMessage type="error" title={error} />}
  </Modal>
}
