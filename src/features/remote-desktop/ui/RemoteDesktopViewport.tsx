import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useRemoteDesktopRuntime } from '../runtime/core/remoteDesktopRuntimeContext.ts'
import styles from './RemoteDesktopViewport.module.scss'
import { useSystemFileClipboard } from '../model/useSystemFileClipboard.ts'

export function RemoteDesktopViewport({ sessionId, suspended = false }: { sessionId: string; suspended?: boolean }) {
  const { focusViewer, registerViewport, sessions, viewerStates } = useRemoteDesktopRuntime()
  const { t, i18n } = useTranslation()
  const zh = i18n.language?.startsWith('zh') ?? false
  const session = sessions.find(item => item.id === sessionId)
  const clipboard = useSystemFileClipboard(sessionId)
  const clipboardError = !clipboard.dragging && !clipboard.busy ? viewerStates[sessionId]?.clipboardError : undefined
  const canDrop = viewerStates[sessionId]?.controlOwned && !viewerStates[sessionId]?.viewOnly
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) {
      return undefined
    }
    return registerViewport(sessionId, host)
  }, [registerViewport, sessionId])

  return (
    <><div
      ref={hostRef}
      className={styles.viewport}
      data-termous-shortcut-exclusive="true"
      tabIndex={-1}
      inert={suspended}
      onMouseDown={() => { if (!suspended) focusViewer(sessionId) }}
    />{!suspended && (clipboardError ? <div className={styles['file-status']} role="alert">{t(`remoteDesktop.viewerErrors.${clipboardError}`)}</div> : session?.protocol === 'rdp' && (clipboard.dragging || clipboard.busy || clipboard.notice || clipboard.error_code) && <div className={clipboard.dragging ? styles.drop : styles['file-status']} role={clipboard.error_code ? 'alert' : 'status'}>
      {clipboard.dragging ? zh ? canDrop ? '松开以准备文件，然后在目标文件夹粘贴' : '取得控制权后才能发送文件' : canDrop ? 'Drop to prepare files, then paste in the target folder' : 'Control is required to send files'
        : clipboard.busy ? zh ? '正在准备文件…' : 'Preparing files…'
          : clipboard.error_code ? <>{zh ? '文件操作失败，桌面连接保持可用' : 'File operation failed; the desktop remains available'}<code>{clipboard.error_code}</code></>
            : zh ? '文件已准备好，请在目标文件夹粘贴' : 'Files are ready. Paste in the target folder.'}
    </div>)}</>
  )
}
