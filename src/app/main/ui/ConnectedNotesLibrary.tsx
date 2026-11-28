import { Activity, useEffect, useState, type ComponentProps } from 'react'
import { NotesLibrary } from '#features/notes'

export function ConnectedNotesLibrary({active, ...props}: ComponentProps<typeof NotesLibrary> & {
  active: boolean
}) {
  const [opened, setOpened] = useState(active)
  useEffect(() => {
    if (active) setOpened(true)
  }, [active])
  if (!active && !opened) return null

  // 隐藏时清理笔记页的副作用，正文与草稿状态随主窗口保留。
  return <Activity mode={active ? 'visible' : 'hidden'}>
    <NotesLibrary {...props} />
  </Activity>
}
