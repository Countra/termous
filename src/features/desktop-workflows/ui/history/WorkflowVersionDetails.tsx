import { LockKeyhole } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Version } from '#entities/desktop-workflow'
import { workflowAuthor } from '../../model/author'
import { workflowSummary } from '../../model/exchange/summary'
import styles from './WorkflowVersionDetails.module.scss'

export function WorkflowVersionDetails({ value, current, protectedVersion }: { value: Version; current: boolean; protectedVersion: boolean }) {
  const { t, i18n } = useTranslation()
  const summary = workflowSummary(value.definition)
  const locale = i18n?.resolvedLanguage || i18n?.language || undefined
  return <>
    <div className={styles.identity}>
      <span className={styles['revision-mark']}>v{value.number}</span>
      {current && <span className={styles.current}>{t('desktopWorkflow.versionHistory.current')}</span>}
    </div>
    <h3 className={styles.name}>{value.name || t('desktopWorkflow.versionHistory.untitled')}</h3>
    {!current && protectedVersion && <p className={styles.protected}>
      <LockKeyhole size={13} aria-hidden />{t('desktopWorkflow.versionHistory.protectedHint')}
    </p>}
    <dl className={styles.metadata}>
      <div><dt>{t('desktopWorkflow.versionHistory.savedBy')}</dt><dd>{workflowAuthor(value.author, t)}</dd></div>
      <div><dt>{t('desktopWorkflow.versionHistory.savedAt')}</dt><dd><time dateTime={value.created_at}>
        {new Date(value.created_at).toLocaleString(locale, { dateStyle: 'long', timeStyle: 'short' })}
      </time></dd></div>
    </dl>
    <dl className={styles.metrics}>
      <div><dt>{t('desktopWorkflow.versionHistory.steps')}</dt><dd>{summary.count}</dd></div>
      <div><dt>{t('desktopWorkflow.versionHistory.parameters')}</dt><dd>{value.definition.parameters?.length ?? 0}</dd></div>
      <div><dt>{t('desktopWorkflow.versionHistory.templates')}</dt><dd>{summary.assetCount}</dd></div>
    </dl>
    {value.description && <p className={styles.description}>{value.description}</p>}
    {value.tags?.length ? <ul className={styles.tags} aria-label={t('desktopWorkflow.tags')}>
      {value.tags.map(tag => <li key={tag}>{tag}</li>)}
    </ul> : null}
  </>
}
