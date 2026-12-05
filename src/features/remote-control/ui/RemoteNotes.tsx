import { useEffect, useLayoutEffect, useState } from 'react'
import { Button, Drawer } from 'antd'
import { BookOpen } from 'lucide-react'
import type { NoteInputBinding } from '#entities/note'
import type { RemoteClient } from '#entities/remote-control'
import type { RemoteCopy } from '../model/copy'
import { RemoteNotesWorkspace } from './RemoteNotesWorkspace'
import styles from './RemoteLibrary.module.scss'

interface Props {
  client: RemoteClient
  copy: RemoteCopy
  terminalName?: string
  available?: boolean
  capture?: () => NoteInputBinding | undefined
  onInsert?: (text: string, binding: NoteInputBinding) => boolean | 'queue_full'
  onInserted?: () => void
}

export function RemoteNotes({ client, copy, terminalName, available = true, capture, onInsert, onInserted }: Props) {
  const [phase, setPhase] = useState<'closed' | 'open' | 'inserted'>('closed')
  const visible = phase === 'open' && available

  useEffect(() => {
    if (!available) setPhase('closed')
  }, [available])

  useLayoutEffect(() => {
    if (phase !== 'inserted') return
    // 卸载已完成操作的弹层后再聚焦终端，避免弹层的焦点恢复抢回输入。
    if (available) onInserted?.()
    setPhase('closed')
  }, [phase, available, onInserted])

  function insert(text: string, binding: NoteInputBinding) {
    if (!available || !onInsert) return false
    const result = onInsert(text, binding)
    if (result === true) setPhase('inserted')
    return result
  }

  return <>
    <Button type="text" size="small" icon={<BookOpen size={15} />} disabled={!available}
      aria-haspopup="dialog" aria-expanded={visible} onClick={() => setPhase('open')}>{copy.notes}</Button>
    {phase !== 'inserted' && <Drawer open={visible} onClose={() => setPhase('closed')} size="min(880px, 100vw)" destroyOnHidden
      title={<div className={styles.heading}><span className={styles['heading-mark']}><BookOpen size={19} strokeWidth={1.65} aria-hidden="true" /></span>
        <div><strong>{copy.notes}</strong>{terminalName && <span title={terminalName}>{terminalName}</span>}</div>
      </div>}
      classNames={{ header: styles['drawer-header'], body: styles['drawer-body'], section: styles['drawer-section'] }}
      closable={{ placement: 'end', 'aria-label': copy.close }}>
      {visible && <RemoteNotesWorkspace client={client} copy={copy} capture={capture} onInsert={onInsert ? insert : undefined} />}
    </Drawer>}
  </>
}
