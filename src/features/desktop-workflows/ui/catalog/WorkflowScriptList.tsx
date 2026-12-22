import { Tooltip } from 'antd'
import { Bot, ChevronRight, LoaderCircle, Monitor, Workflow } from 'lucide-react'
import { useState, type KeyboardEvent } from 'react'
import type { Script } from '#entities/desktop-workflow'
import { termousPopupProps } from '#shared/ui'
import { WorkflowScriptDetails } from './WorkflowScriptDetails'
import { scriptDetailsWidth, useWorkflowScriptPreview } from './useWorkflowScriptPreview'
import styles from './WorkflowScriptList.module.scss'

interface Props {
  scripts: Script[]
  selected?: string
  pendingID?: string
  busy: boolean
  previewEnabled: boolean
  filter: string
  onSelect: (id: string) => void
}

const navigationKeys = ['ArrowUp', 'ArrowDown', 'Home', 'End']

function navigate(event: KeyboardEvent<HTMLUListElement>) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      event.nativeEvent.isComposing || !navigationKeys.includes(event.key)) return

  const entries = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-workflow-entry]:enabled')]
  const index = entries.findIndex(entry => entry === event.target)
  if (index < 0) return

  let next = index
  switch (event.key) {
    case 'ArrowUp': next = Math.max(0, index - 1); break
    case 'ArrowDown': next = Math.min(entries.length - 1, index + 1); break
    case 'Home': next = 0; break
    case 'End': next = entries.length - 1; break
  }
  event.preventDefault()
  if (next !== index) entries[next]?.focus()
}

const detailsClasses = {
  root: `${termousPopupProps.classNames.root} ${styles['details-popup']}`,
  container: `${termousPopupProps.classNames.container} ${styles['details-surface']}`,
}
const detailsStyles = { root: { width: `min(${scriptDetailsWidth}px, calc(100vw - 24px))` } }

export function WorkflowScriptList({ scripts, selected, pendingID, busy, previewEnabled, filter, onSelect }: Props) {
  const [focused, setFocused] = useState<string>()
  const preview = useWorkflowScriptPreview(scripts, previewEnabled, filter)
  const tabStop = scripts.find(script => script.id === focused)?.id ??
    scripts.find(script => script.id === selected)?.id ?? scripts[0]?.id

  return <ul className={styles.list} role="list" onKeyDown={navigate}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(undefined) }}>
    {scripts.map(script => {
      const current = selected === script.id
      const pending = pendingID === script.id
      const open = !pending && preview.open?.id === script.id
      const origin = script.creator?.origin ?? script.origin
      const Icon = origin === 'mcp' ? Bot : origin === 'remote' ? Monitor : Workflow
      const version = `v${script.revision}`
      const summary = script.tags?.join(' · ') || script.description.trim() || version

      return <li key={script.id} className={styles.row} data-selected={current || undefined}>
        <Tooltip trigger={[]} unique={false} arrow={false} destroyOnHidden open={open}
          placement={open ? preview.open?.placement : 'rightTop'} classNames={detailsClasses} styles={detailsStyles}
          title={open && <WorkflowScriptDetails script={script} version={version}
            onPointerEnter={() => preview.keep(script.id)} onPointerLeave={() => preview.leave(script.id)} />}>
          <button type="button" className={styles.entry} data-workflow-entry data-preview={open || undefined}
            aria-label={script.name} aria-current={current || undefined} aria-busy={pending || undefined} tabIndex={tabStop === script.id ? 0 : -1} disabled={busy}
            onPointerEnter={event => { if (!pending && event.pointerType !== 'touch') preview.enter(script.id, event.currentTarget, 'pointer') }}
            onPointerLeave={() => preview.leave(script.id)}
            onFocus={event => {
              setFocused(script.id)
              if (!pending && event.currentTarget.matches(':focus-visible')) preview.enter(script.id, event.currentTarget, 'focus')
            }}
            onBlur={() => preview.blur(script.id)} onClick={() => { if (!pending) { preview.dismiss(); onSelect(script.id) } }}>
            <span className={styles.icon}><Icon size={16} strokeWidth={1.75} aria-hidden /></span>
            <span className={styles.copy}>
              <strong className={styles.name}>{script.name}</strong>
              <span className={styles.summary}>{summary}</span>
            </span>
            {pending ? <LoaderCircle className={styles.progress} size={13} aria-hidden /> : <ChevronRight className={styles.chevron} size={13} aria-hidden />}
          </button>
        </Tooltip>
      </li>
    })}
  </ul>
}
