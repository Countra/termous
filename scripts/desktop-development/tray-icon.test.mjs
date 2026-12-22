import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createCanvas, loadImage } from '@napi-rs/canvas'

test('macOS 菜单栏图标保留同名透明模板及 Retina 倍图', async () => {
  for (const scale of [1, 2]) {
    const file = new URL(`../../public/termousTemplate${scale === 2 ? '@2x' : ''}.png`, import.meta.url)
    const image = await loadImage(await readFile(file))
    const size = 16 * scale
    assert.deepEqual([image.width, image.height], [size, size])
    const ctx = createCanvas(size, size).getContext('2d')
    ctx.drawImage(image, 0, 0)
    const { data } = ctx.getImageData(0, 0, size, size)
    let opaque = 0
    for (let i = 0; i < data.length; i += 4) {
      assert.equal(data[i] | data[i + 1] | data[i + 2], 0)
      if (data[i + 3] > 127) opaque++
    }
    assert.ok(opaque > 0 && opaque < size * size / 2)
  }
})
