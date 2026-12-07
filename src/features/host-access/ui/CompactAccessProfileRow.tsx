import { Button, type MenuProps } from 'antd'
import { CircleCheck, Ellipsis, Folder, Monitor, Pencil, Terminal, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { RelatedNotesButton, type NoteReference } from '#entities/note'
import { ActionDropdown } from '#shared/ui'
import styles from './CompactAccessProfileRow.module.scss'

interface Props {
  noteTarget: NoteReference
  name: string
  protocol: string
  detail: string
  isDefault: boolean
  busy: boolean
  editDisabled: boolean
  deleteDisabled: boolean
  onEdit(): void
  onDelete?: () => void
  onSetDefault(): void
}

export function CompactAccessProfileRow({
  noteTarget, name, protocol, detail, isDefault, busy, editDisabled, deleteDisabled, onEdit, onDelete, onSetDefault,
}: Props) {
  const { t } = useTranslation()
  const Icon = noteTarget.kind === 'ssh_profile' ? Terminal : noteTarget.kind === 'file_profile' ? Folder : Monitor
  const protocolPrefix = `${protocol} · `
  const detailText = detail.startsWith(protocolPrefix) ? detail.slice(protocolPrefix.length) : detail
  const items: NonNullable<MenuProps['items']> = []
  if (!isDefault) {
    items.push({ key: 'default', label: t('hosts.access.setDefault'), icon: <CircleCheck size={14} />, onClick: onSetDefault })
  }
  if (onDelete) {
    items.push({
      key: 'delete',
      label: t(deleteDisabled ? 'hosts.access.switchDefaultBeforeDelete' : 'app.delete'),
      icon: <Trash2 size={14} />,
      danger: true,
      disabled: deleteDisabled,
      onClick: onDelete,
    })
  }

  return <li className={styles.row}>
    <span className={styles.icon}><Icon size={17} aria-hidden="true" /></span>
    <div className={styles.copy}>
      <div className={styles.title}>
        <strong title={name}>{name}</strong>
        {isDefault && <span className={styles.default}><CircleCheck size={11} aria-hidden="true" />{t('hosts.access.default')}</span>}
      </div>
      <div className={styles.meta}>
        <span className={styles.protocol} title={protocol}>{protocol}</span>
        <small title={detailText}>{detailText}</small>
      </div>
    </div>
    <div className={styles.actions}>
      <RelatedNotesButton target={noteTarget} disabled={busy} />
      <Button size="small" icon={<Pencil size={13} aria-hidden="true" />} disabled={busy || editDisabled}
        data-profile-edit={noteTarget.id} aria-label={`${t('app.edit')} ${name}`} onClick={onEdit}>{t('app.edit')}</Button>
      {items.length > 0 && <ProfileActions label={t('localConnections.profileActions', { name })} items={items} disabled={busy} />}
    </div>
  </li>
}

function ProfileActions({ label, items, disabled }: { label: string; items: MenuProps['items']; disabled: boolean }) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const visible = open && !disabled

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  function dismissOnEscape(event: KeyboardEvent<HTMLElement>) {
    if (!visible || event.key !== 'Escape' || event.nativeEvent.isComposing) return
    event.stopPropagation()
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  return <ActionDropdown placement="bottomRight" open={visible} onOpenChange={setOpen} disabled={disabled}
    menu={{ items, onKeyDown: dismissOnEscape }}>
    <Button ref={trigger} type="text" size="small" disabled={disabled} icon={<Ellipsis size={16} aria-hidden="true" />}
      aria-label={label} aria-haspopup="menu" aria-expanded={visible} onKeyDown={dismissOnEscape} />
  </ActionDropdown>
}
