import { useEffect, useRef, useState } from 'react'
import { remoteDisconnectLabels, type AppLanguage, type RemoteDisconnectPromptData, type RemoteWindowBridge } from '#common/contracts'
import { ConfirmDialog } from '#shared/ui'
import styles from '../RemoteWindowRoot.module.scss'

type Presentation = { id: string; prompt: RemoteDisconnectPromptData; open: boolean }

export function RemoteDisconnectDialog({ bridge, language }: { bridge: RemoteWindowBridge['disconnectPrompt']; language: AppLanguage }) {
  const [presentation, setPresentation] = useState<Presentation>()
  const [confirming, setConfirming] = useState(false)
  const answered = useRef<string | undefined>(undefined)

  useEffect(() => bridge?.subscribe(next => {
    if (next.prompt) {
      setPresentation({ id: next.id, prompt: next.prompt, open: true })
      setConfirming(false)
    } else {
      setPresentation(current => current?.id === next.id ? { ...current, open: false } : current)
    }
  }), [bridge])

  useEffect(() => {
    if (presentation?.open) bridge?.reply(presentation.id, 'presented')
  }, [bridge, presentation])

  if (!bridge || !presentation) return null
  const { id, prompt, open } = presentation
  const copy = remoteDisconnectLabels(language, prompt)
  const respond = (reply: 'confirm' | 'cancel') => {
    if (!open || answered.current === id) return
    answered.current = id
    setConfirming(reply === 'confirm')
    bridge.reply(id, reply)
  }

  return <ConfirmDialog open={open} danger title={copy.title} description={<>
    <p className={styles['disconnect-warning']}>{copy.warning}</p>
    <p className={styles['disconnect-detail']}>{copy.detail}</p>
  </>} confirmLabel={copy.confirm} cancelLabel={copy.cancel} confirmLoading={confirming}
    onConfirm={() => respond('confirm')} onCancel={() => respond('cancel')}
    onAfterClose={() => setPresentation(current => current?.id === id && !current.open ? undefined : current)} />
}
