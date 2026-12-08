import { open } from 'node:fs/promises'
import { deviceShareTextBytes, type DeviceShareText } from '#common/contracts'
import { RemoteCoreError } from '../remoteControl/core'

const previewBytes = 32 * 1024

export async function previewSelectedText(path: string): Promise<DeviceShareText> {
  const file = await open(path, 'r').catch(() => { throw new RemoteCoreError('share_file_selection_invalid') })
  try {
    const before = await file.stat()
    if (!before.isFile()) throw new RemoteCoreError('share_file_selection_invalid')
    const truncated = before.size > deviceShareTextBytes
    const buffer = Buffer.alloc(truncated ? previewBytes : before.size)
    let offset = 0
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset)
      if (bytesRead === 0) throw new RemoteCoreError('share_file_selection_invalid')
      offset += bytesRead
    }
    const after = await file.stat()
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) throw new RemoteCoreError('share_file_selection_invalid')
    try {
      // 长文本的预览末尾可能落在多字节字符中间，完整文件在发布时还会校验。
      const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer, { stream: truncated })
      return { text, truncated, total_bytes: String(before.size) }
    } catch {
      throw new RemoteCoreError('share_text_encoding')
    }
  } finally {
    await file.close()
  }
}
