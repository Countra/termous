import { Alert, Button, Spin } from 'antd'
import { BookOpen, Plug } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentCatalogEntry } from '#common/coding-agent'
import styles from './CodingAgentSessionDetails.module.scss'

export type CodingAgentCatalogKind = 'skills' | 'mcp'

const mcpStatuses = new Map([
  ['unsupported', 'mcpAuthUnsupported'],
  ['notLoggedIn', 'mcpAuthSignedOut'],
  ['bearerToken', 'mcpAuthToken'],
  ['oAuth', 'mcpAuthOAuth'],
])

export function CodingAgentSessionCatalog({ kind, entries, loading, error, unavailable, refresh }: {
  kind: CodingAgentCatalogKind
  entries: CodingAgentCatalogEntry[]
  loading: boolean
  error?: string
  unavailable?: string
  refresh: () => void
}) {
  const { t } = useTranslation()
  const Icon = kind === 'skills' ? BookOpen : Plug
  if (loading) return <div className={styles.notice} role="status"><Spin size="small" />{t('codingAgent.loading')}</div>
  if (error) return <Alert type="error" showIcon title={error}
    action={<Button size="small" onClick={refresh}>{t('codingAgent.retry')}</Button>} />
  if (!entries.length) return <div className={styles.notice} role="status"><Icon size={17} aria-hidden="true" />
    {unavailable ?? t(kind === 'skills' ? 'codingAgent.noSessionSkills' : 'codingAgent.noSessionMcp')}
  </div>

  return <ul className={styles.catalog} aria-label={t(`codingAgent.${kind}`)}>
    {entries.map(entry => {
      const statusKey = kind === 'skills' ? (entry.enabled ? 'skillEnabled' : 'skillDisabled') : mcpStatuses.get(entry.status ?? '')
      const status = statusKey ? t(`codingAgent.${statusKey}`) : entry.status
      return <li className={styles['catalog-row']} key={entry.id}>
        <span className={styles['entry-icon']}><Icon size={16} aria-hidden="true" /></span>
        <div className={styles['entry-copy']}><strong>{entry.name}</strong>
          {entry.description && <p>{entry.description}</p>}
        </div>
        {status && <span className={styles['entry-status']}><i data-enabled={kind === 'skills' && entry.enabled || undefined} aria-hidden="true" />{status}</span>}
      </li>
    })}
  </ul>
}
