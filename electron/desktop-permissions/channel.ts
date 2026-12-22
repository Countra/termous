import { randomUUID } from 'node:crypto'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { Readable } from 'node:stream'
import type { DesktopPermissionAction, DesktopPermissionResult } from '#common/contracts'

export function permissionFailure(error: NonNullable<DesktopPermissionResult['error']>): DesktopPermissionResult {
  return { screen: 'unavailable', input: 'unavailable', error }
}

type Reply = DesktopPermissionResult & { id: string }

function decode(line: string): Reply | undefined {
  let value: Reply
  try { value = JSON.parse(line) } catch { return }
  const states = ['allowed', 'denied', 'unavailable']
  if (!value || typeof value.id !== 'string' || !states.includes(value.screen)
    || (value.input !== 'unchecked' && !states.includes(value.input))
    || (value.captureDenied !== undefined && typeof value.captureDenied !== 'boolean')
    || (value.error !== undefined && !['unsupported', 'unavailable', 'busy', 'invalid', 'timeout'].includes(value.error))) return
  return value
}

interface Pending {
  id: string
  action: DesktopPermissionAction
  input: boolean
  result: Promise<DesktopPermissionResult>
  finish(value: DesktopPermissionResult): void
}

// 管道随子进程销毁。旧版 Core 未成功响应静默检查时，绝不向它发送申请指令。
export function createPermissionChannel(child: ChildProcessWithoutNullStreams, timeoutMs = 12_000) {
  const output = child.stdio[3]
  if (!(output instanceof Readable)) return
  let closed = false
  let checked = false
  let buffer = ''
  let pending: Pending | undefined

  function close() {
    if (closed) return
    closed = true
    pending?.finish(permissionFailure('unavailable'))
    pending = undefined
    buffer = ''
  }
  child.once('exit', close)
  child.once('error', close)
  child.stdin.on('error', close)
  output.on('error', close)
  output.once('close', close)
  output.once('end', close)
  output.setEncoding('utf8')
  output.on('data', (chunk: string) => {
    if (closed) return
    buffer += chunk
    let index: number
    while ((index = buffer.indexOf('\n')) >= 0) {
      if (index > 1024) return close()
      const value = decode(buffer.slice(0, index))
      buffer = buffer.slice(index + 1)
      if (!value) return close()
      if (!pending || pending.id !== value.id) continue
      const { screen, input, error, captureDenied } = value
      if (pending.action === 'check') checked = !error
      pending.finish(error ? permissionFailure(error) : { screen, input, ...(captureDenied ? { captureDenied } : {}) })
      pending = undefined
    }
    if (buffer.length > 1024) close()
  })

  return async (action: DesktopPermissionAction, input: boolean): Promise<DesktopPermissionResult> => {
    if (closed || !child.stdin.writable) return permissionFailure('unavailable')
    if (pending) {
      if (pending.action === action && (pending.input || !input)) return pending.result
      return permissionFailure('busy')
    }
    if (!checked && action === 'recheck') action = 'check'
    if (action !== 'check' && !checked) return permissionFailure('unsupported')
    const id = randomUUID()
    let finish!: Pending['finish']
    const result = new Promise<DesktopPermissionResult>(resolve => {
      const timeout = setTimeout(() => {
        if (pending?.id !== id) return
        // 系统弹窗可能仍在处理中。迟到回执只释放占位，不再传给已超时的页面。
        if (action === 'check' || action === 'recheck') pending = undefined
        resolve(permissionFailure('timeout'))
      }, timeoutMs)
      finish = value => {
        clearTimeout(timeout)
        resolve(value)
      }
    })
    pending = { id, action, input, result, finish }
    try {
      child.stdin.write(JSON.stringify({ id, action, input }) + '\n')
    } catch { close() }
    return result
  }
}
