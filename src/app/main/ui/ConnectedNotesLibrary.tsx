import { Activity, useEffect, useState, type ComponentProps } from 'react'
import { NotesLibrary } from '#features/notes'
import { useTerminalRuntime } from '#features/terminal'
import { isTerminalDraftSafe, matchesNoteTerminal, type Note } from '#entities/note'
import type { Session } from '#entities/session'

export function ConnectedNotesLibrary({active, sessions, onInserted, ...props}: Omit<ComponentProps<typeof NotesLibrary>, 'terminal'> & {
  active: boolean; sessions: Session[]; onInserted: (sessionId: string) => void
}) {
  const {captureSessionInputBinding, insertBoundSessionText} = useTerminalRuntime()
  const [opened, setOpened] = useState(active)
  useEffect(() => {
    if (active) setOpened(true)
  }, [active])
  if (!active && !opened) return null

  function targets(note: Note) {
    return sessions.filter(session => matchesNoteTerminal(note.references ?? [], session)).map(session => {
      const profile = props.resources.find(item => item.kind === 'ssh_profile' && item.id === session.ssh_profile_id)
      const host = props.resources.find(item => item.kind === 'host' && item.id === session.host_id)
      return {value: session.id, label: (profile?.label || host?.label || session.id) + ' · ' + new Date(session.started_at).toLocaleTimeString()}
    })
  }
  // 隐藏时清理笔记页的副作用，正文与草稿状态随主窗口保留。
  return <Activity mode={active ? 'visible' : 'hidden'}><NotesLibrary {...props} terminal={{targets, capture: id => id ? captureSessionInputBinding(id) : undefined,
    insert: (note, text, id, binding) => {
      const session = sessions.find(item => item.id === id)
      if (!session || !matchesNoteTerminal(note.references ?? [], session) || !isTerminalDraftSafe(text) ||
          typeof binding !== 'symbol' || insertBoundSessionText(session.id, text, binding) !== 'sent') return false
      onInserted(session.id)
      return true
    }}} /></Activity>
}
