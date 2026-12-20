import { Button, Skeleton } from 'antd'
import { ArrowRight, Crosshair, FileInput, Layers2, ListChecks, Play, Workflow } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Run } from '#entities/desktop-workflow'
import { isRunActive } from '../../model/messages'
import type { WorkflowCatalogStatus } from '../../model/workspace/types'
import { WorkflowRunStatus } from '../shared/WorkflowRunStatus'
import styles from './WorkflowOverview.module.scss'

interface Props {
  scriptCount: number
  runs: Run[]
  status?: WorkflowCatalogStatus
  busy?: boolean
  onCreate: () => void
  onImport?: () => void
  onRun: (id: string) => void
}

export function WorkflowOverview({ scriptCount, runs, status, busy, onCreate, onImport, onRun }: Props) {
  const { t } = useTranslation()
  const loading = status?.scripts === 'loading' || status?.runs === 'loading'
  const runsReady = !status || status.runs === 'ready'
  const active = runs.filter((run) => isRunActive(run.state))
  const recent = [...runs].sort((a, b) => b.started_at.localeCompare(a.started_at)).slice(0, 4)
  return <div className={styles.overview}>
    <div className={styles.intro}>
      <div className={styles.mark}><Workflow size={28} strokeWidth={1.4} /></div>
      <h2>{t('desktopWorkflow.overviewTitle')}</h2>
      <p>{t('desktopWorkflow.overviewDescription')}</p>
      <div className={styles.actions}>
        <Button type="primary" disabled={busy} icon={<ArrowRight size={16} />} iconPlacement="end" onClick={onCreate}>{t('desktopWorkflow.create')}</Button>
        {onImport && <Button type="text" data-tour="automation-import" disabled={busy} icon={<FileInput size={16} />} onClick={onImport}>{t('desktopWorkflow.exchange.import')}</Button>}
      </div>
    </div>
    <div className={styles.summary} aria-busy={loading}>
      <div><strong>{!status || status.scripts === 'ready' ? scriptCount : '—'}</strong><span>{t('desktopWorkflow.library')}</span></div>
      <div><strong>{runsReady ? active.length : '—'}</strong><span>{t('desktopWorkflow.runningNow')}</span></div>
      <div><strong>{runsReady ? runs.length : '—'}</strong><span>{t('desktopWorkflow.executionHistory')}</span></div>
    </div>
    {status?.runs === 'loading' && <div className={styles.recent} aria-hidden="true">
      <Skeleton title={false} paragraph={{ rows: 3, width: ['56%', '72%', '46%'] }} />
    </div>}
    {status?.runs === 'failed' && <div className={styles.recent}>{t('desktopWorkflow.remote.runsFailed')}</div>}
    {runsReady && (recent.length > 0 ? <section className={styles.recent}>
      <h3>{t('desktopWorkflow.recentRuns')}</h3>
      {recent.map((run) => <button type="button" key={run.id} className={styles.run} onClick={() => onRun(run.id)}><Play size={14} /><span className={styles['run-name']}>{run.name}</span><WorkflowRunStatus state={run.state} /><ArrowRight size={14} /></button>)}
    </section> : <div className={styles.guide}>
      {([{ Icon: Layers2, key: 'compose' }, { Icon: Crosshair, key: 'locate' }, { Icon: ListChecks, key: 'review' }] as const).map(({ Icon, key }) => <div key={key}><Icon size={18} /><strong>{t(`desktopWorkflow.guide.${key}`)}</strong><p>{t(`desktopWorkflow.guide.${key}Hint`)}</p></div>)}
    </div>)}
  </div>
}
