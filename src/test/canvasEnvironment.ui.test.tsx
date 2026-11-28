import { expect, test } from 'vitest'

test('jsdom 自动接入真实 2D 后端并正确裁剪 DOM Canvas', () => {
  const source = document.createElement('canvas')
  source.width = 2
  source.height = 1
  const sourceContext = source.getContext('2d')
  if (!sourceContext) throw new Error('jsdom 未启用 Canvas 2D 后端')
  sourceContext.fillStyle = '#ff0000'
  sourceContext.fillRect(0, 0, 1, 1)
  sourceContext.fillStyle = '#0000ff'
  sourceContext.fillRect(1, 0, 1, 1)

  const target = document.createElement('canvas')
  target.width = target.height = 1
  const targetContext = target.getContext('2d')
  if (!targetContext) throw new Error('jsdom 未启用 Canvas 2D 后端')
  targetContext.drawImage(source, 1, 0, 1, 1, 0, 0, 1, 1)
  expect(targetContext.canvas).toBe(target)
  expect(Array.from(targetContext.getImageData(0, 0, 1, 1).data)).toEqual([0, 0, 255, 255])
})

test('DOM Canvas 支持同步和异步 PNG 导出', async () => {
  const canvas = document.createElement('canvas')
  canvas.width = 2
  canvas.height = 1
  const context = canvas.getContext('2d')
  if (!context) throw new Error('jsdom 未启用 Canvas 2D 后端')
  context.fillStyle = '#0f1116'
  context.fillRect(0, 0, 2, 1)

  expect(canvas.toDataURL('image/png')).toMatch(/^data:image\/png;base64,iVBORw0KGgo/)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Canvas PNG 导出失败')
  expect(blob.type).toBe('image/png')
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error ?? new Error('PNG 读取失败'))
    reader.readAsArrayBuffer(blob)
  })
  expect(Array.from(new Uint8Array(buffer, 0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  const header = new DataView(buffer)
  expect(header.getUint32(16)).toBe(2)
  expect(header.getUint32(20)).toBe(1)
})
