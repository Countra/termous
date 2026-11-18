import { useEffect, useState } from 'react'
import { Button } from 'antd'
import { FolderOpen, LoaderCircle, Pin, PinOff, SquarePen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentProject, CodingAgentProjectSummary } from '#common/coding-workspace'
import type { CodingAgentDirectoryState } from '../../model/useCodingAgentDirectory'
import styles from './CodingAgentProject.module.scss'
import listStyles from './CodingAgentSessions.module.scss'

export function CodingAgentProjectPreview({ project, read, busy, pin, edit }: {
  project: CodingAgentProject; read: CodingAgentDirectoryState['summary']; busy: boolean
  pin: () => void; edit: () => void
}) {
  const { t } = useTranslation()
  const [result, setResult] = useState<{ read: typeof read; value?: CodingAgentProjectSummary; error?: string }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void read(project.id, controller.signal, attempt > 0).then(value => {
      if (!controller.signal.aborted) setResult({ read, value })
    }).catch(error => {
      if (!controller.signal.aborted) setResult(previous => ({ read, value: previous?.read === read ? previous.value : undefined, error: error instanceof Error ? error.message : String(error) }))
    })
    return () => controller.abort()
  }, [read, project.id, attempt])
  const value = result?.read === read ? result : undefined
  return <div className={styles.preview} role="dialog" aria-label={t('codingAgent.projectDetails', { name: project.name })}>
    <div className={styles['preview-heading']}><strong>{project.name}</strong><Button type="text" size="small" disabled={busy} aria-label={t(project.pinned_at ? 'codingAgent.unpinProject' : 'codingAgent.pinProject')} icon={project.pinned_at ? <PinOff size={15} /> : <Pin size={15} />} onClick={pin} /></div>
    <div className={styles.summary}>
      {value?.value ? <><span>{t('codingAgent.projectSessionCount', { count: value.value.sessions })}</span>{value.value.active_sessions !== undefined && value.value.active_sessions > 0 && <span className={styles.running}><i aria-hidden="true" />{t('codingAgent.projectActiveCount', { count: value.value.active_sessions })}</span>}</>
        : !value?.error && <span role="status" className={listStyles['inline-loading']}><LoaderCircle size={12} className={listStyles.active} aria-hidden="true" />{t('codingAgent.loading')}</span>}
      {value?.error && <Button type="text" size="small" title={value.error} onClick={() => { setResult(undefined); setAttempt(n => n + 1) }}>{t('codingAgent.retry')}</Button>}
    </div>
    {project.directories.length > 0 && <ul className={styles.directories}>{project.directories.map(directory => <li key={directory.id}><FolderOpen size={14} aria-hidden="true" /><span title={directory.path}>{directory.path}</span></li>)}</ul>}
    <button type="button" className={styles.edit} onClick={edit}><SquarePen size={14} aria-hidden="true" />{t('codingAgent.editProject')}</button>
  </div>
}
