import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button } from 'antd'
import { FolderOpen, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { InboxGateway, InboxProject, InboxTaskDraft } from '#common/coding-workbench'
import { SelectControl } from '#shared/ui'
import { codingAgentEnginePresentation } from '../ui/engines/enginePresentation'
import { inboxGrantKey } from './inboxCatalog'
import type { ProjectGroup } from './projectGroups'
import { WorkbenchCompose } from './WorkbenchCompose'
import styles from './CodingWorkbenchInbox.module.scss'

export function InboxTaskComposer({ groups, generation, gateway, drafts, deviceName, onClose, onSubmit, onError }: {
  groups: ProjectGroup<InboxProject>[]
  generation: string
  gateway: InboxGateway
  drafts?: Map<string, InboxTaskDraft>
  deviceName: (host: string) => string
  onClose: () => void
  onSubmit: () => void
  onError: (error: string) => void
}) {
  const { t } = useTranslation()
  const [groupChoice, setGroupChoice] = useState('')
  const [directoryChoice, setDirectoryChoice] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const id = useId()
  const group = groupChoice ? groups.find(group => group.id === groupChoice) : groups.length === 1 ? groups[0] : undefined
  const directories = group?.entries ?? []
  const project = directoryChoice ? directories.find(entry => entry.grant_id === directoryChoice) : directories.length === 1 ? directories[0] : undefined
  const key = project && inboxGrantKey(project.host, project.grant_id)
  const draft = useMemo<InboxTaskDraft | undefined>(() => key && drafts
    ? drafts.get(key) ?? { text: '', plan: false } : undefined, [key, drafts])
  useEffect(() => {
    if (key && draft && drafts && !drafts.has(key)) drafts.set(key, draft)
  }, [key, draft, drafts])
  useEffect(() => { heading.current?.focus() }, [])

  if (!groups.length) return null
  return <section className={styles['task-editor']} aria-labelledby={id}>
    <header className={styles['task-header']}>
      <div>
        <h2 id={id} ref={heading} tabIndex={-1}>{t('codingAgent.workbench.newTask')}</h2>
        {group && <span>{group.name} · {deviceName(group.entries[0].host)}</span>}
      </div>
      <Button type="text" size="small" aria-label={t('codingAgent.close')} icon={<X size={16} aria-hidden="true" />} onClick={onClose} />
    </header>
    <div className={styles['task-fields']}>
      {(groups.length > 1 || !group) && <label><span>{t('codingAgent.workbench.projects')}</span>
        <SelectControl aria-label={t('codingAgent.workbench.projects')} placeholder={t('codingAgent.workbench.projectPicker')} disabled={submitting}
          value={group?.id} onChange={value => { setGroupChoice(value); setDirectoryChoice('') }}
          options={groups.map(group => ({
            value: group.id,
            label: [group.name, deviceName(group.entries[0].host), codingAgentEnginePresentation(group.entries[0].engine_id).name].join(' · '),
          }))} />
      </label>}
      {directories.length > 0 && (directories.length > 1 || !project) && <label><span>{t('codingAgent.workbench.directory')}</span>
        <SelectControl aria-label={t('codingAgent.workbench.directory')} placeholder={t('codingAgent.workbench.pickDirectory')} disabled={submitting}
          value={project?.grant_id} onChange={setDirectoryChoice}
          options={directories.map(entry => ({ value: entry.grant_id, label: entry.directory }))} />
      </label>}
      {directories.length === 1 && project && <div className={styles.directory}>
        <FolderOpen size={15} aria-hidden="true" /><span title={project.directory}>{project.directory}</span>
      </div>}
    </div>
    {project && <WorkbenchCompose key={key} draftMemory={draft} allowPlan={project.supports_plan === true}
      optionsKey={JSON.stringify([key, project.source_id, project.engine_id, project.generation])}
      placeholder={t('codingAgent.workbench.taskPrompt')} onError={onError}
      onSubmit={async (text, plan, operation) => {
        setSubmitting(true)
        try {
          await gateway.submit(generation, project.host, operation, 'task', {
            grant: project.grant_id, engine: project.engine_id, source: project.source_id,
            generation: project.generation, action: plan ? 'plan' : 'start', text,
          })
          onSubmit()
        } finally {
          setSubmitting(false)
        }
      }} />}
  </section>
}
