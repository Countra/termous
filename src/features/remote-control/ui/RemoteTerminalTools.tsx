import { App, Tooltip } from 'antd'
import { BookOpen, FileCode2 } from 'lucide-react'
import { useLayoutEffect, useRef, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import type { RemoteClient } from '#entities/remote-control'
import { useRafResizablePanelWidth } from '#shared/hooks'
import { PanelToggleButton, SidebarResizeHandle } from '#shared/ui'
import type { RemoteCopy } from '../model/copy'
import { RemoteNotesWorkspace } from './RemoteNotesWorkspace'
import type { SnippetInputTarget } from './snippets/RemoteSnippetDetail'
import { RemoteSnippetsWorkspace } from './snippets/RemoteSnippetsWorkspace'
import styles from './RemoteTerminalTools.module.scss'

export type TerminalTool = 'notes' | 'snippets'

type NoteTarget = Pick<ComponentProps<typeof RemoteNotesWorkspace>, 'capture' | 'onInsert'>

interface Props {
  id: string
  client: RemoteClient
  copy: RemoteCopy
  width: number
  expanded: boolean
  selected: TerminalTool
  scope: string
  notes?: NoteTarget
  snippets?: SnippetInputTarget
  snippetLease: string
  select(tool: TerminalTool): void
  close(): void
}

const minToolsWidth = 264
const minTerminalWidth = 356
const maxToolsWidth = 704

export function RemoteTerminalTools({ id, client, copy, width, expanded, selected, scope, notes, snippets, snippetLease, select, close }: Props) {
  const { t } = useTranslation()
  const { message } = App.useApp()
  const panel = useRef<HTMLElement>(null)
  const navigation = useRef<HTMLDivElement>(null)
  const compact = width > 0 && width < minToolsWidth + minTerminalWidth
  const docked = width > 0 && !compact
  const resizeEnabled = expanded && docked
  const resize = useRafResizablePanelWidth({
    storageKey: 'termous.remote-workbench.terminal-tools-width.v1', defaultWidth: 344,
    minWidth: minToolsWidth, maxWidth: docked ? Math.min(maxToolsWidth, width - minTerminalWidth) : maxToolsWidth,
    side: 'right', enabled: resizeEnabled, targetRef: panel, cssVariableName: '--remote-terminal-tools-width',
  })

  useLayoutEffect(() => {
    if (!expanded) return
    const frame = requestAnimationFrame(() => navigation.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [expanded])

  return <aside ref={panel} id={id} className={styles.frame} data-compact={compact} data-expanded={expanded}
    aria-label={copy.terminalTools} aria-hidden={!expanded || undefined} inert={!expanded}>
    {resizeEnabled && <SidebarResizeHandle controls={id} resize={resize} className={styles['resize-handle']} />}
    <div className={styles.panel}>
      <header className={styles.header} onKeyDown={event => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          close()
        }
      }}>
        <div ref={navigation} className={styles.navigation} role="group" aria-label={copy.terminalTools} tabIndex={-1}>
          {notes && <button type="button" aria-pressed={selected === 'notes'} onClick={() => select('notes')}>
            <BookOpen size={15} aria-hidden="true" /><span>{copy.notes}</span>
          </button>}
          {snippets && <button type="button" aria-pressed={selected === 'snippets'} onClick={() => select('snippets')}>
            <FileCode2 size={15} aria-hidden="true" /><span>{t('snippets.title')}</span>
          </button>}
        </div>
        {expanded && <Tooltip title={copy.hideTerminalTools} trigger={['hover', 'focus']}>
          <PanelToggleButton side="right" expanded aria-label={copy.hideTerminalTools} aria-controls={id} onClick={close} />
        </Tooltip>}
      </header>
      {expanded && selected === 'notes' && notes && <RemoteNotesWorkspace key={scope} client={client} copy={copy} {...notes} />}
      {expanded && selected === 'snippets' && snippets && <RemoteSnippetsWorkspace key={`${scope}:${snippetLease}`} client={client} copy={copy}
        target={{ ...snippets, onSent: binding => {
          snippets.onSent(binding)
          void message.success(t('remoteSnippets.sent'))
        } }} />}
    </div>
  </aside>
}
