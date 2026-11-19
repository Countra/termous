import { useEffect, useRef } from 'react'
import { BookOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentCatalogEntry } from '#common/coding-agent'
import type { CodingAgentSlashCommand } from '../../model/commands'
import styles from './CodingAgentComposerSuggestions.module.scss'

export type CodingAgentComposerOption =
  | { kind: 'command'; key: CodingAgentSlashCommand }
  | { kind: 'skill'; key: string; entry: CodingAgentCatalogEntry }

export function CodingAgentComposerSuggestionStatus({ children }: { children: string }) {
  return <div className={`${styles.menu} ${styles.status}`} role="status">{children}</div>
}

export function CodingAgentComposerSuggestions({ id, kind, options, active, select, highlight }: {
  id: string
  kind: CodingAgentComposerOption['kind']
  options: CodingAgentComposerOption[]
  active: number
  select: (option: CodingAgentComposerOption) => void
  highlight: (index: number) => void
}) {
  const { t } = useTranslation()
  const list = useRef<HTMLDivElement>(null)
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const menu = list.current, option = current.current
    if (!menu || !option) return
    const bottom = option.offsetTop + option.offsetHeight
    if (option.offsetTop < menu.scrollTop) menu.scrollTop = option.offsetTop
    else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight
  }, [active, options])

  return <div ref={list} className={styles.menu} role="listbox" id={id}
    aria-label={t(kind === 'command' ? 'codingAgent.commands' : 'codingAgent.skillSuggestions')}>
    {options.map((option, index) => {
      const selected = index === active
      return <button type="button" role="option" tabIndex={-1} aria-selected={selected} ref={selected ? current : undefined}
        id={`${id}-${index}`} key={option.key} onMouseDown={event => event.preventDefault()}
        onPointerMove={() => highlight(index)} onClick={() => select(option)}>
        {option.kind === 'skill' && <BookOpen size={15} aria-hidden="true" />}
        <strong>{option.kind === 'command' ? `/${option.key}` : option.entry.name}</strong>
        <small>{option.kind === 'command' ? t(`codingAgent.command_${option.key}`) : option.entry.description}</small>
      </button>
    })}
  </div>
}
