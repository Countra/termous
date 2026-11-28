import { RemoteError } from '#entities/remote-control'

// 旧主机随详情返回的命令仅在解码入口转换；后续展示统一使用 Markdown 正文。
export function legacyNoteBody(body: string, commands: unknown) {
  if (commands == null) return body
  if (!Array.isArray(commands) || commands.length > 64) throw new RemoteError('remote_invalid')
  const parts = commands.map(command => {
    if (typeof command?.label !== 'string' || typeof command.text !== 'string') throw new RemoteError('remote_invalid')
    const label: string = command.label
    const text: string = command.text.replace(/\r\n/g, '\n')
    if (!label || label !== label.trim() || [...label].length > 120 || /\p{Cc}/u.test(label) ||
        !text.trim() || /\p{Cc}/u.test(text.replace(/[\t\n]/g, ''))) throw new RemoteError('remote_invalid')
    let ticks = 3, tildes = 3
    for (const line of text.split('\n')) {
      const marker = line.replace(/^[ \t]+|[ \t]+$/g, '')
      if (/^`+$/.test(marker)) ticks = Math.max(ticks, marker.length + 1)
      else if (/^~+$/.test(marker)) tildes = Math.max(tildes, marker.length + 1)
    }
    const fence = tildes < ticks ? '~'.repeat(tildes) : '`'.repeat(ticks)
    return '### ' + label.replace(/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/g, '\\$&') + '\n\n' + fence + 'shell\n' + text + '\n' + fence
  })
  if (body) parts.push(body)
  return parts.join('\n\n')
}
