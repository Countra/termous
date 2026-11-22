const channelName = 'termous.notes.changed.v1'

function openChannel() {
  if (typeof window.BroadcastChannel !== 'function') return
  try { return new window.BroadcastChannel(channelName) }
  catch { return undefined } // 窗口禁用跨页通信时仍可在重新聚焦时补读。
}

export function announceNoteChange() {
  const channel = openChannel()
  if (!channel) return
  try {
    // 其他窗口只收到重新读取提示，正文和命令始终由本窗口向自己的 Core 请求。
    channel.postMessage('changed')
  } catch {
    // 本机事务已经提交，通知失败时保留保存结果，由目标窗口聚焦补读。
  } finally { channel.close() }
}

export function watchLocalNoteChanges(refresh: () => void) {
  const channel = openChannel()
  if (channel) channel.onmessage = event => { if (event.data === 'changed') refresh() }
  window.addEventListener('focus', refresh)
  return () => { channel?.close(); window.removeEventListener('focus', refresh) }
}
