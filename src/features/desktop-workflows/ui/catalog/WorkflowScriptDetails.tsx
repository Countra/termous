import type { PointerEventHandler } from 'react'
import { useTranslation } from 'react-i18next'
import type { Author, Script } from '#entities/desktop-workflow'
import { workflowAuthor } from '../../model/author'
import styles from './WorkflowScriptList.module.scss'

interface Props {
  script: Script
  version: string
  onPointerEnter: PointerEventHandler<HTMLDivElement>
  onPointerLeave: PointerEventHandler<HTMLDivElement>
}

export function WorkflowScriptDetails({ script, version, onPointerEnter, onPointerLeave }: Props) {
  const { t, i18n } = useTranslation()
  const timestamp = new Date(script.updated_at)
  const updated = Number.isFinite(timestamp.getTime())
    ? new Intl.DateTimeFormat(i18n?.resolvedLanguage ?? i18n?.language, { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp)
    : undefined
  const author: Author | undefined = script.creator ?? (script.origin ? { origin: script.origin } : undefined)
  const source = author?.origin === 'mcp' && author.client_source !== 'builtin_agent' && !author.client_name && !author.client_id
    ? 'MCP' : author && workflowAuthor(author, t)
  const description = script.description.trim()
  const tags = [...new Set(script.tags)]

  return <div className={styles.details} onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>
    <div className={styles['details-heading']}>
      <strong>{script.name}</strong>
      <span className={styles.version}>{version}</span>
    </div>
    {description && <p className={styles.description}>{description}</p>}
    {tags.length > 0 && <ul className={styles.tags} role="list" aria-label={t('desktopWorkflow.tags')}>
      {tags.map(tag => <li key={tag}>{tag}</li>)}
    </ul>}
    {(updated || source) && <dl className={styles['details-meta']}>
      {updated && <><dt>{t('desktopWorkflow.libraryDetails.updated')}</dt><dd><time dateTime={script.updated_at}>{updated}</time></dd></>}
      {source && <><dt>{t('desktopWorkflow.libraryDetails.source')}</dt><dd>{source}</dd></>}
    </dl>}
  </div>
}
