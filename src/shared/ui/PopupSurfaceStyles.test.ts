import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { compile } from 'sass'

const { css } = compile(fileURLToPath(new URL('./PopupSurface.module.scss', import.meta.url)))
const compiled = css.replace(/\s+/g, ' ')

test('定位外框在淡入淡出期间不参与缩放，减少动态效果时仍保留结束事件', () => {
  for (const motion of ['zoom-big', 'zoom-big-fast', 'slide-up', 'slide-down', 'slide-left', 'slide-right']) {
    const scope = `.root:global(.ant-${motion}`
    const phases = ['appear', 'enter', 'leave'].map(phase => `${scope}-${phase})`).join(', ')
    assert.ok(compiled.includes(`${phases} { transform: none !important;`), motion)
    assert.ok(compiled.includes(`@media (prefers-reduced-motion: reduce) { ${phases} { animation-duration: 1ms !important;`), motion)
  }
})
