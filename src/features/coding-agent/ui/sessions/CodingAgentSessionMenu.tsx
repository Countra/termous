import { useRef, useState } from 'react'
import { Button, Dropdown } from 'antd'
import { Archive, ArchiveRestore, GitFork, Info, MoreHorizontal, Settings2, SquarePen, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { contextActionMenuPopupClassName } from '#shared/ui'
import type { CodingAgentAction } from '#common/coding-agent'
import { CodingAgentToolbarTooltip } from '../primitives/CodingAgentToolbarTooltip'
import styles from './CodingAgentSessionMenu.module.scss'

type SessionAction = Extract<CodingAgentAction, 'rename' | 'fork' | 'unarchive' | 'archive' | 'delete'> | 'settings' | 'properties'

const actionIcons = { settings: Settings2, rename: SquarePen, properties: Info, fork: GitFork, archive: Archive, unarchive: ArchiveRestore, delete: Trash2 }

export function CodingAgentSessionMenu({ archived, onAction, permitted }: { archived: boolean; onAction: (action: SessionAction) => void; permitted?: (action: SessionAction) => boolean }) {
  const { t } = useTranslation()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const label = t('codingAgent.sessionActions')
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
  return <Dropdown open={open} onOpenChange={setOpen} trigger={['click']} placement="bottomRight" autoFocus destroyOnHidden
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
    <CodingAgentToolbarTooltip title={label} disabled={open}>
      <Button ref={trigger} type="text" className={styles.trigger} aria-label={label} aria-haspopup="menu" aria-expanded={open}
        icon={<MoreHorizontal size={18} aria-hidden="true" />} />
    </CodingAgentToolbarTooltip>
  </Dropdown>
}
