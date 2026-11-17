import { useRef, useState } from 'react'
import { Dropdown } from 'antd'
import { Info, LoaderCircle, MessageSquare, SquarePen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentSession } from '#common/coding-agent'
import { contextActionMenuPopupClassName } from '#shared/ui'
import styles from './CodingAgentSessions.module.scss'

export function CodingAgentSessionRow({ session, selected, formatter, select, rename, properties }: {
  session: CodingAgentSession; selected: boolean; formatter: Intl.DateTimeFormat
  select: () => void; rename: () => void; properties: () => void
}) {
  const { t } = useTranslation()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false), [keyboard, setKeyboard] = useState(false)
  const updated = new Date(session.updated_at * 1000), validDate = session.updated_at > 0 && Number.isFinite(updated.getTime())
  return <Dropdown open={open} trigger={keyboard ? ['click'] : ['contextMenu']} autoFocus destroyOnHidden
    classNames={{ root: contextActionMenuPopupClassName }}
    onOpenChange={value => { setOpen(value); if (!value) setKeyboard(false) }}
    menu={{ rootClassName: contextActionMenuPopupClassName, onKeyDown: event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); setKeyboard(false); trigger.current?.focus() }
    }, items: [
      { key: 'rename', icon: <SquarePen size={15} aria-hidden="true" />, label: t('codingAgent.rename') },
      { key: 'properties', icon: <Info size={15} aria-hidden="true" />, label: t('codingAgent.properties') },
    ], onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation(); setOpen(false); setKeyboard(false)
      trigger.current?.focus()
      if (key === 'rename') rename()
      else if (key === 'properties') properties()
    } }}>
    <button ref={trigger} type="button" className={styles.session} aria-current={selected ? 'true' : undefined}
      aria-haspopup="menu" aria-expanded={open} onClick={select}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
        if (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey) {
          event.preventDefault(); event.stopPropagation(); setKeyboard(true); setOpen(true)
        }
      }}>
      <span className={styles.title}>{['inProgress', 'active'].includes(session.status)
        ? <LoaderCircle size={14} className={styles.active} aria-hidden="true" /> : <MessageSquare size={14} aria-hidden="true" />}
        <strong>{session.title || session.preview || t('codingAgent.untitled')}</strong></span>
      <span className={styles.meta}><span title={session.directory}>{session.directory.replace(/[/\\]+$/, '').split(/[\\/]/).pop() || session.directory}</span>
        <time dateTime={validDate ? updated.toISOString() : undefined}>{validDate ? formatter.format(updated) : t('codingAgent.unknown')}</time></span>
    </button>
  </Dropdown>
}
