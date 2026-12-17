import { useRef, useState } from 'react'
import type { DragEventHandler } from 'react'
import { Dropdown } from 'antd'
import { Archive, Info, Infinity as InfinityIcon, LoaderCircle, MessageSquare, SquarePen, Pin, PinOff, FolderInput, CircleHelp, GripVertical, Trash2 } from 'lucide-react'
import type { MenuProps } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentSession } from '#common/coding-agent'
import type { CodingAgentOrganization } from '#common/coding-workspace'
import { contextActionMenuPopupClassName } from '#shared/ui'
import styles from './CodingAgentSessions.module.scss'

export function CodingAgentSessionRow({ session, selected, formatter, select, rename, properties, organization, pin, move, archive, deleteSession, pending, unavailable, projectName, renameDisabled, drag }: {
  session: CodingAgentSession; selected: boolean; formatter: Intl.DateTimeFormat
  select: () => void; rename: () => void; properties: () => void
  organization?: CodingAgentOrganization; pin?: () => void; move?: () => void; archive?: () => void; pending?: boolean; unavailable?: string; projectName?: string
  renameDisabled?: boolean
  deleteSession?: () => void
  drag?: { active: boolean; disabled: boolean; descriptionId: string; start: DragEventHandler<HTMLSpanElement>; end: () => void }
}) {
  const { t } = useTranslation()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false), [keyboard, setKeyboard] = useState(false)
  const title = session.title || session.preview || t('codingAgent.untitled')
  const updated = new Date(session.updated_at * 1000), validDate = session.updated_at > 0 && Number.isFinite(updated.getTime())
  const updatedLabel = validDate ? formatter.format(updated) : t('codingAgent.unknown')
  const activity = pending ? 'pending' : ['inProgress', 'active'].includes(session.status) ? 'running' : undefined
  const canDrag = Boolean(drag && !drag.disabled)
  const startDrag: DragEventHandler<HTMLSpanElement> = event => {
    if (!drag || !canDrag) { event.preventDefault(); return }
    setOpen(false)
    setKeyboard(false)
    drag.start(event)
    const button = trigger.current
    if (event.defaultPrevented || !button) return
    const bounds = button.getBoundingClientRect()
    event.dataTransfer.setDragImage(button, event.clientX - bounds.left, event.clientY - bounds.top)
  }
  const items: MenuProps['items'] = [
    ...(pin ? [{ key: 'pin', icon: organization?.pinned_at ? <PinOff size={15} /> : <Pin size={15} />, label: t(organization?.pinned_at ? 'codingAgent.unpin' : 'codingAgent.pin') }] : []),
    ...(move ? [{ key: 'move', icon: <FolderInput size={15} />, label: t('codingAgent.moveToProject') }] : []),
    { key: 'rename', icon: <SquarePen size={15} aria-hidden="true" />, label: t('codingAgent.rename'), disabled: renameDisabled },
    { key: 'properties', icon: <Info size={15} aria-hidden="true" />, label: t('codingAgent.details') },
  ]
  if (deleteSession) items.push({ type: 'divider' },
    { key: 'delete', icon: <Trash2 size={15} aria-hidden="true" />, label: t('codingAgent.delete'), danger: true })
  return <Dropdown open={open} trigger={keyboard ? ['click'] : ['contextMenu']} autoFocus destroyOnHidden
    classNames={{ root: contextActionMenuPopupClassName }}
    onOpenChange={value => { setOpen(value); if (!value) setKeyboard(false) }}
    menu={{ rootClassName: contextActionMenuPopupClassName, onKeyDown: event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); setKeyboard(false); trigger.current?.focus() }
    }, items, onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation(); setOpen(false); setKeyboard(false)
      trigger.current?.focus()
      if (key === 'rename') rename()
      else if (key === 'properties') properties()
      else if (key === 'pin') pin?.()
      else if (key === 'move') move?.()
      else if (key === 'delete') deleteSession?.()
    } }}>
    <div className={styles.row} data-selected={selected} data-dragging={drag?.active || undefined}
      title={[title, session.directory, updatedLabel, unavailable].filter(Boolean).join('\n')}>
      <button ref={trigger} type="button" className={open ? `${styles.session} ${styles['row-menu-open']}` : styles.session}
        aria-current={selected ? 'true' : undefined} aria-describedby={canDrag ? drag?.descriptionId : undefined}
        aria-haspopup="menu" aria-expanded={open} onClick={select}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
          if (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey) {
            event.preventDefault(); event.stopPropagation(); setKeyboard(true); setOpen(true)
          }
        }}>
        <span className={styles['session-icon']} aria-hidden="true" draggable={drag ? canDrag : undefined}
          title={canDrag ? t('codingAgent.dragSessionHandle') : undefined} onDragStart={drag && startDrag} onDragEnd={drag?.end}>
          {organization?.origin === 'termous'
            ? <span title={t('codingAgent.createdInTermous')} className={styles.origin}><InfinityIcon size={14} /></span>
            : <MessageSquare size={14} />}
          {canDrag && <GripVertical size={15} className={styles['session-grip']} />}
        </span>
        <strong className={styles.title}>{title}</strong>
        {projectName && <span className={styles['project-label']} title={projectName}>{projectName}</span>}
        {activity && <span className={styles['session-status']} data-kind={activity} title={t(`codingAgent.${activity}`)}>
          {activity === 'pending' ? <CircleHelp size={13} aria-label={t('codingAgent.pending')} /> : <LoaderCircle size={13} strokeWidth={1.8} className={styles.active} aria-label={t('codingAgent.running')} />}
        </span>}
        <time className={styles['visually-hidden']} dateTime={validDate ? updated.toISOString() : undefined}>{updatedLabel}</time>
      </button>
      {pin && <button type="button" className={styles['row-action']}
        title={t(organization?.pinned_at ? 'codingAgent.unpin' : 'codingAgent.pin')}
        aria-label={t(organization?.pinned_at ? 'codingAgent.unpin' : 'codingAgent.pin')} onClick={pin}>
        {organization?.pinned_at ? <PinOff size={13} /> : <Pin size={13} />}
      </button>}
      {archive && <button type="button" className={styles['row-action']}
        title={t('codingAgent.archive')} aria-label={t('codingAgent.archive')} onClick={archive}><Archive size={13} /></button>}
    </div>
  </Dropdown>
}
