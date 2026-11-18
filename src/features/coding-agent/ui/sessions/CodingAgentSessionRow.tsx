import { useRef, useState } from 'react'
import type { DragEventHandler } from 'react'
import { Dropdown } from 'antd'
import { Archive, Info, Infinity as InfinityIcon, LoaderCircle, MessageSquare, SquarePen, Pin, PinOff, FolderInput, CircleHelp, GripVertical } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentSession } from '#common/coding-agent'
import type { CodingAgentOrganization } from '#common/coding-workspace'
import { contextActionMenuPopupClassName } from '#shared/ui'
import styles from './CodingAgentSessions.module.scss'

export function CodingAgentSessionRow({ session, selected, formatter, select, rename, properties, organization, pin, move, archive, pending, unavailable, projectName, renameDisabled, drag }: {
  session: CodingAgentSession; selected: boolean; formatter: Intl.DateTimeFormat
  select: () => void; rename: () => void; properties: () => void
  organization?: CodingAgentOrganization; pin?: () => void; move?: () => void; archive?: () => void; pending?: boolean; unavailable?: string; projectName?: string
  renameDisabled?: boolean
  drag?: { active: boolean; disabled: boolean; descriptionId: string; start: DragEventHandler<HTMLButtonElement>; end: () => void }
}) {
  const { t } = useTranslation()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false), [keyboard, setKeyboard] = useState(false)
  const updated = new Date(session.updated_at * 1000), validDate = session.updated_at > 0 && Number.isFinite(updated.getTime())
  const activity = pending ? 'pending' : ['inProgress', 'active'].includes(session.status) ? 'running' : undefined
  const quickActions = Number(!!pin) + Number(!!archive)
  return <Dropdown open={open} trigger={keyboard ? ['click'] : ['contextMenu']} autoFocus destroyOnHidden
    classNames={{ root: contextActionMenuPopupClassName }}
    onOpenChange={value => { setOpen(value); if (!value) setKeyboard(false) }}
    menu={{ rootClassName: contextActionMenuPopupClassName, onKeyDown: event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); setKeyboard(false); trigger.current?.focus() }
    }, items: [
      ...(pin ? [{ key: 'pin', icon: organization?.pinned_at ? <PinOff size={15} /> : <Pin size={15} />, label: t(organization?.pinned_at ? 'codingAgent.unpin' : 'codingAgent.pin') }] : []),
      ...(move ? [{ key: 'move', icon: <FolderInput size={15} />, label: t('codingAgent.moveToProject') }] : []),
      { key: 'rename', icon: <SquarePen size={15} aria-hidden="true" />, label: t('codingAgent.rename'), disabled: renameDisabled },
      { key: 'properties', icon: <Info size={15} aria-hidden="true" />, label: t('codingAgent.properties') },
    ], onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation(); setOpen(false); setKeyboard(false)
      trigger.current?.focus()
      if (key === 'rename') rename()
      else if (key === 'properties') properties()
      else if (key === 'pin') pin?.()
      else if (key === 'move') move?.()
    } }}>
    <div className={styles.row} data-selected={selected || undefined} data-dragging={drag?.active || undefined} data-activity={activity} data-menu-open={open || undefined} data-quick-actions={quickActions || undefined} title={[session.directory, validDate ? formatter.format(updated) : t('codingAgent.unknown'), unavailable].filter(Boolean).join('\n')}>
    <button ref={trigger} type="button" className={styles.session} aria-current={selected ? 'true' : undefined}
      draggable={drag ? !drag.disabled : undefined} aria-describedby={drag && !drag.disabled ? drag.descriptionId : undefined}
      onDragStart={event => { setOpen(false); setKeyboard(false); drag?.start(event) }} onDragEnd={drag?.end}
      aria-haspopup="menu" aria-expanded={open} onClick={select}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
        if (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey) {
          event.preventDefault(); event.stopPropagation(); setKeyboard(true); setOpen(true)
        }
      }}>
      <span className={styles.title}><span className={styles['session-icon']}>{organization?.origin === 'termous'
        ? <span title={t('codingAgent.createdInTermous')} className={styles.origin}><InfinityIcon size={14} aria-hidden="true" /></span> : <MessageSquare size={14} aria-hidden="true" />}
        {drag && <GripVertical size={14} aria-hidden="true" className={styles['drag-indicator']} />}</span>
        <strong>{session.title || session.preview || t('codingAgent.untitled')}</strong></span>
      {projectName && <span className={styles['project-label']}>{projectName}</span>}
      <time className={styles['visually-hidden']} dateTime={validDate ? updated.toISOString() : undefined}>{validDate ? formatter.format(updated) : t('codingAgent.unknown')}</time>
    </button>
    <span className={styles['row-end']}>
      {quickActions > 0 && <span className={styles['quick-actions']}>
        {pin && <button type="button" title={t(organization?.pinned_at ? 'codingAgent.unpin' : 'codingAgent.pin')} aria-label={t(organization?.pinned_at ? 'codingAgent.unpin' : 'codingAgent.pin')} onClick={pin}>{organization?.pinned_at ? <PinOff size={13} /> : <Pin size={13} />}</button>}
        {archive && <button type="button" title={t('codingAgent.archive')} aria-label={t('codingAgent.archive')} onClick={archive}><Archive size={13} /></button>}
      </span>}
      {activity && <span className={styles['session-status']} data-kind={activity} title={t(`codingAgent.${activity}`)}>
        {activity === 'pending' ? <CircleHelp size={13} aria-label={t('codingAgent.pending')} /> : <LoaderCircle size={13} strokeWidth={1.8} className={styles.active} aria-label={t('codingAgent.running')} />}
      </span>}
    </span>
    </div>
  </Dropdown>
}
