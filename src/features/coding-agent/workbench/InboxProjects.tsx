import { useId } from 'react'
import { Folder, Layers3, Monitor } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { InboxProject } from '#common/coding-workbench'
import { SelectControl } from '#shared/ui'
import type { ProjectGroup } from './projectGroups'
import { codingAgentEnginePresentation } from '../ui/engines/enginePresentation'
import styles from './CodingWorkbenchInbox.module.scss'

interface ProjectSelection {
  projects: ProjectGroup<InboxProject>[]
  selected: string
  deviceName: (host: string) => string
  onChange: (key: string) => void
}

export function InboxProjects({ projects, selected, pending, deviceName, onChange }: ProjectSelection & {
  pending: ReadonlyMap<string, number>
}) {
  const { t } = useTranslation()
  const labelId = useId()
  const devices = new Map<string, ProjectGroup<InboxProject>[]>()
  for (const project of projects) {
    const host = project.entries[0].host
    const rows = devices.get(host)
    if (rows) rows.push(project)
    else devices.set(host, [project])
  }

  return <nav className={styles.projects} aria-labelledby={labelId}>
    <h2 id={labelId}>{t('codingAgent.workbench.projects')}</h2>
    <button className={styles['project-row']} type="button" aria-pressed={selected === ''} onClick={() => onChange('')}>
      <Layers3 size={16} aria-hidden="true" />
      <span className={styles['project-copy']}><strong>{t('codingAgent.workbench.allProjects')}</strong></span>
    </button>
    {[...devices].map(([host, entries]) => <div key={host} className={styles.device}>
      <div className={styles['device-label']} title={deviceName(host)}>
        <Monitor size={13} aria-hidden="true" /><span>{deviceName(host)}</span>
      </div>
      {entries.map(project => {
        const count = pending.get(project.id) ?? 0
        const engine = codingAgentEnginePresentation(project.entries[0].engine_id).name
        return <button key={project.id} className={styles['project-row']} type="button"
          aria-pressed={selected === project.id} aria-label={[project.name, engine, deviceName(host)].join(' · ')}
          title={project.name} onClick={() => onChange(project.id)}>
          <Folder size={16} aria-hidden="true" />
          <span className={styles['project-copy']}><strong>{project.name}</strong><small>{engine}</small></span>
          {count > 0 && <span className={styles.count} aria-hidden="true">{count}</span>}
        </button>
      })}
    </div>)}
  </nav>
}

export function InboxProjectPicker({ projects, selected, deviceName, onChange }: ProjectSelection) {
  const { t } = useTranslation()
  return <SelectControl className={styles['project-picker']} aria-label={t('codingAgent.workbench.projects')} prefix={<Folder size={14} aria-hidden="true" />}
    value={selected} onChange={onChange} popupMatchSelectWidth={280} showSearch={{ optionFilterProp: 'label' }} options={[
      { value: '', label: t('codingAgent.workbench.allProjects') },
      ...projects.map(project => ({
        value: project.id,
        label: [project.name, deviceName(project.entries[0].host), codingAgentEnginePresentation(project.entries[0].engine_id).name].join(' · '),
      })),
    ]} />
}
