import type { RemoteDesktopSession } from '#entities/remote-desktop'

// 手动重连时可能仍携带上一代的错误码，只在当前会话已终止时展示。
export function rdpSessionEnd(session?: RemoteDesktopSession) {
  if (session?.protocol !== 'rdp' || session.status !== 'failed') return
  switch (session.error_code) {
    case 'REMOTE_DESKTOP_SESSION_REPLACED': return 'remoteDesktop.sessionReplaced'
    case 'REMOTE_DESKTOP_SESSION_ENDED': return 'remoteDesktop.sessionEnded'
  }
}
