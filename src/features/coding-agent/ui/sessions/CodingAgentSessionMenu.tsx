import { useRef, useState } from 'react'
import { Dropdown } from 'antd'
import { Archive, ArchiveRestore, Folder, GitFork, Info, Settings2, SquarePen, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { contextActionMenuPopupClassName, DisclosureIcon } from '#shared/ui'
import type { CodingAgentAction } from '#common/coding-agent'
import styles from './CodingAgentSessionMenu.module.scss'

type SessionAction = Extract<CodingAgentAction, 'rename' | 'fork' | 'unarchive' | 'archive' | 'delete'> | 'settings' | 'properties'

const actionIcons = { settings: Settings2, rename: SquarePen, properties: Info, fork: GitFork, archive: Archive, unarchive: ArchiveRestore, delete: Trash2 }

export function CodingAgentSessionMenu({ title, archived, onAction, permitted }: { title: string; archived: boolean; onAction: (action: SessionAction) => void; permitted?: (action: SessionAction) => boolean }) {
  const { t } = useTranslation()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  function actionItem(key: SessionAction) {
    const Icon = actionIcons[key]
    return {
      key,
      icon: <Icon size={15} aria-hidden="true" />,
      label: t(key === 'settings' ? 'codingAgent.sessionSettings' : key === 'properties' ? 'codingAgent.details' : `codingAgent.${key}`),
      danger: key === 'delete',
      onClick: () => {
        trigger.current?.focus()
        onAction(key)
      },
    }
  }
  return <Dropdown open={open} onOpenChange={setOpen} trigger={['click']} placement="bottomLeft" autoFocus destroyOnHidden
    classNames={{ root: contextActionMenuPopupClassName }} menu={{
      items: [
        actionItem('rename'),
        actionItem('fork'),
        actionItem('properties'),
        actionItem('settings'),
        actionItem(archived ? 'unarchive' : 'archive'),
        actionItem('delete'),
      ].filter(item => !permitted || permitted(item.key)),
      onKeyDown: event => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        trigger.current?.focus()
      },
    }}>
    <button ref={trigger} type="button" className={styles.trigger} aria-label={`${title} · ${t('codingAgent.sessionActions')}`}
      aria-haspopup="menu" aria-expanded={open}>
      <Folder size={15} aria-hidden="true" />
      <span>{title}</span>
      <DisclosureIcon direction={open ? 'up' : 'down'} size={15} />
    </button>
  </Dropdown>
}
