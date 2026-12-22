import { writeFile } from 'node:fs/promises'
import { createCanvas, Path2D } from '@napi-rs/canvas'

// 菜单栏以透明度着色。保留标志的斜向双环和中心节点，省去小尺寸下无法辨认的装饰线。
const loops = new Path2D([
  'M 8 8 C 5.5 7.6 4.3 7 2.8 8.2 A 3.1 3.1 0 1 0 6.9 12.8 L 8.5 11.3',
  'M 8 8 C 10.5 8.4 11.7 9 13.2 7.8 A 3.1 3.1 0 1 0 9.1 3.2 L 7.5 4.7',
].join(' '))
for (const scale of [1, 2]) {
  const canvas = createCanvas(16 * scale, 16 * scale)
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  ctx.stroke(loops)
  ctx.beginPath()
  ctx.arc(8, 8, 2, 0, 2 * Math.PI)
  ctx.fill()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.beginPath()
  ctx.arc(8, 8, 0.9, 0, 2 * Math.PI)
  ctx.fill()

  const target = new URL(`../../public/termousTemplate${scale === 2 ? '@2x' : ''}.png`, import.meta.url)
  await writeFile(target, canvas.encodeSync('png', { resolution: 72 * scale }))
}
