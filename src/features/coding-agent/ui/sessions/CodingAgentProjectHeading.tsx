import { useContext, useEffect, useRef, useState } from 'react'
import { Button, Dropdown } from 'antd'
import { ArrowDown, ArrowUp, Folder, LoaderCircle, MoreHorizontal, Pin, PinOff, Plus, SquarePen, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentProject } from '#common/coding-workspace'
import { contextActionMenuPopupClassName, DisclosureIcon } from '#shared/ui'
import type { CodingAgentDirectoryState } from '../../model/useCodingAgentDirectory'
import type { useCodingAgentProjectDrag } from '../../model/useCodingAgentProjectDrag'
import { CodingAgentPopover } from '../primitives/CodingAgentPopover'
import { CodingAgentHost } from '../hostControls'
import { CodingAgentProjectPreview } from './CodingAgentProjectPreview'
import styles from './CodingAgentProject.module.scss'
import listStyles from './CodingAgentSessions.module.scss'

export function CodingAgentProjectHeading({ project, directory, expanded, toggle, create, edit, remove, sort, draggingSession, movingSession, hintId, dropOnly }: {
  project: CodingAgentProject; directory: CodingAgentDirectoryState; expanded: boolean; toggle: () => void
  create: () => void; edit: () => void; remove: () => void; sort: ReturnType<typeof useCodingAgentProjectDrag>
  draggingSession: boolean; movingSession?: boolean; hintId: string; dropOnly: boolean
}) {
  const host = useContext(CodingAgentHost)
  const manage = !host || host.manageProject(project.id)
  const { t } = useTranslation(), trigger = useRef<HTMLButtonElement>(null)
  const [preview, setPreview] = useState(false), [menu, setMenu] = useState(false)
  const suppressed = draggingSession || !!sort.dragging || dropOnly || menu
  const popupOpen = preview || menu
  const dismissed = useRef(false)
  useEffect(() => { if (suppressed) setPreview(false) }, [suppressed])
  useEffect(() => {
    const element = trigger.current
    if (!popupOpen || !element || typeof IntersectionObserver === 'undefined') return
    // 弹层位于 Portal 中，侧栏隐藏或项目滚出可视区域时需要单独收口。
    let watching = true
    const observer = new IntersectionObserver(entries => {
      if (watching && entries.some(entry => entry.target === element && !entry.isIntersecting)) { setPreview(false); setMenu(false) }
    })
    observer.observe(element)
    return () => { watching = false; observer.disconnect() }
  }, [popupOpen])
  useEffect(() => {
    if (!preview) return
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { dismissed.current = true; setPreview(false) } }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [preview])
  const lane = directory.state.projects.filter(p => !!p.pinned_at === !!project.pinned_at)
  const index = lane.findIndex(p => p.id === project.id)
  const place = (value: Parameters<CodingAgentDirectoryState['placeProject']>[1]) => { void directory.placeProject(project, value).catch(() => undefined) }
  const pin = () => place({ pinned: !project.pinned_at })
  const editProject = () => { setPreview(false); edit() }
  return <CodingAgentPopover trigger={['hover', 'focus']} placement="right" align={{ offset: [0, 0] }} mouseEnterDelay={0.45} mouseLeaveDelay={0.15} autoAdjustOverflow destroyOnHidden
    open={preview && !suppressed} onOpenChange={open => { if (!open) dismissed.current = false; setPreview(open && !suppressed && !dismissed.current) }}
    content={<div onKeyDown={event => { if (event.key === 'Escape') trigger.current?.focus() }}>{preview && !suppressed && <CodingAgentProjectPreview project={project} read={directory.summary} busy={directory.busy} manage={manage} pin={pin} edit={editProject} />}</div>}>
    <div className={styles.heading} data-dragging={sort.dragging === project.id || undefined} data-sort-edge={sort.target?.id === project.id ? sort.target.edge : undefined}
      onDragOver={event => sort.over(event, project)} onDragLeave={sort.leave} onDrop={event => void sort.drop(event, project)}>
      <button ref={trigger} type="button" className={styles.project} aria-expanded={dropOnly ? undefined : expanded} onClick={() => { setPreview(false); if (!dropOnly) toggle() }}
        draggable={manage && !directory.busy && !draggingSession && !dropOnly} aria-describedby={dropOnly ? undefined : hintId}
        onDragStart={event => { setPreview(false); sort.start(event, project) }} onDragEnd={sort.end}
        onFocus={() => { if (!suppressed && !dismissed.current) setPreview(true) }}>
        {!dropOnly && <DisclosureIcon expanded={expanded} />}
        <span className={styles.icon}><Folder size={15} aria-hidden="true" /></span>
        <span className={styles.name}>{project.name}</span>{!!project.pinned_at && <Pin size={11} className={styles.pinned} aria-hidden="true" />}
      </button>
      {movingSession && <span className={styles.feedback} role="status"><LoaderCircle size={12} className={listStyles.active} aria-hidden="true" />{t('codingAgent.movingSession')}</span>}
      {!draggingSession && !sort.dragging && !dropOnly && <div className={styles.actions} data-open={menu || undefined}>
        <Button type="text" size="small" disabled={directory.busy || !!host && !host.createInProject(project.id)} aria-label={t('codingAgent.newProjectSession', { name: project.name })} icon={<Plus size={14} />} onClick={() => { dismissed.current = true; setPreview(false); create() }} />
        {manage && <Dropdown trigger={['click']} open={menu} onOpenChange={open => { setMenu(open); setPreview(false) }} classNames={{ root: contextActionMenuPopupClassName }}
          menu={{ items: [
            { key: 'pin', icon: project.pinned_at ? <PinOff size={14} /> : <Pin size={14} />, label: t(project.pinned_at ? 'codingAgent.unpinProject' : 'codingAgent.pinProject'), disabled: directory.busy },
            { key: 'up', icon: <ArrowUp size={14} />, label: t('codingAgent.moveUp'), disabled: directory.busy || index <= 0 },
            { key: 'down', icon: <ArrowDown size={14} />, label: t('codingAgent.moveDown'), disabled: directory.busy || index >= lane.length - 1 },
            { type: 'divider' },
            { key: 'edit', icon: <SquarePen size={14} />, label: t('codingAgent.editProject'), disabled: directory.busy },
            { key: 'delete', icon: <Trash2 size={14} />, label: t('codingAgent.deleteProject'), danger: true, disabled: directory.busy || !!host && !host.full },
          ], onClick: ({ key }) => {
            setMenu(false); setPreview(false); dismissed.current = true
            if (key === 'pin') pin()
            else if (key === 'up') place({ before_project_id: lane[index - 1].id })
            else if (key === 'down') place({ before_project_id: lane[index + 2]?.id ?? '' })
            else if (key === 'edit') editProject()
            else if (key === 'delete') remove()
          } }}>
          <Button type="text" size="small" aria-label={t('codingAgent.projectActions', { name: project.name })} icon={<MoreHorizontal size={15} />} />
        </Dropdown>}
      </div>}
    </div>
  </CodingAgentPopover>
}
