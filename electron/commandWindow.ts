import { randomUUID } from 'node:crypto'
import type { WebContents } from 'electron'
import type { AppConfig } from '#common/contracts'

// 同一窗口刷新后应成为新所有者。窗口 ID 不进入 Core 全局配置或其他窗口的启动参数。
export function createCommandWindowOwner(warn: () => void) {
  const owners = new WeakMap<WebContents, AppConfig & { id: string; cleanup: () => void }>()
  return (sender: WebContents, { apiBaseUrl, apiToken }: AppConfig) => {
    const existing = owners.get(sender)
    if (existing?.apiBaseUrl === apiBaseUrl && existing.apiToken === apiToken) return existing.id
    existing?.cleanup()
    const id = randomUUID()
    owners.set(sender, { id, apiBaseUrl, apiToken, cleanup })
    function cleanup() {
      if (owners.get(sender)?.id !== id) return
      owners.delete(sender)
      sender.removeListener('destroyed', cleanup)
      sender.removeListener('render-process-gone', cleanup)
      sender.removeListener('did-navigate', cleanup)
      void fetch(new URL('/api/v1/command-execution-contexts', apiBaseUrl), {
        method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { 'X-Termous-Window-ID': id, 'X-Termous-Token': apiToken },
      }).then(response => { if (!response.ok) warn() }, warn)
    }
    sender.once('destroyed', cleanup)
    sender.once('render-process-gone', cleanup)
    // 只在主文档导航提交后退役。未完成或被拦截的导航仍在使用原来的文档。
    sender.once('did-navigate', cleanup)
    return id
  }
}
