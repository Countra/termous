import assert from 'node:assert/strict'
import type { BrowserWindow } from 'electron'

interface Harness {
  js: (window: BrowserWindow, script: string) => Promise<unknown>
  click: (window: BrowserWindow, label: string) => Promise<void>
  until: (check: () => boolean | Promise<boolean>, message: string) => Promise<void>
}

export async function checkOCRSelection(window: BrowserWindow, { js, click, until }: Harness) {
  const [width, height] = window.getSize()
  await click(window, '选择文字框 2：Healthy')
  await until(async () => !!await js(window, `document.querySelector('[data-ocr-id="2"]')?.getAttribute('aria-pressed')==='true'`), '画面文字框未选中')
  assert.equal(await js(window, `document.querySelectorAll('[aria-label="OCR 匹配结果"] li')[2]?.querySelector('button')?.getAttribute('aria-pressed')`), 'true', '画面选择未同步到列表')
  await js(window, `document.querySelectorAll('[aria-label="OCR 匹配结果"] button')[1].click()`)
  await until(async () => !!await js(window, `document.querySelector('[data-ocr-id="1"]')?.getAttribute('aria-pressed')==='true'`), '列表选择未同步到画面')
  assert.equal(await js(window, `document.querySelectorAll('[data-ocr-id]').length`), 4, '反复选择不应清空本次结果')
  // 切换面板时保留截图和文字选择，重新打开画面时恢复可用宽度。
  window.setSize(780, 900)
  await until(async () => !!await js(window, `!!document.querySelector('[data-workflow-editor-layout][data-compact="true"]')`), '窄窗口布局未启用')
  for (const [label, panel] of [['展开步骤属性', 'details'], ['返回画面', 'canvas'], ['展开执行链', 'chain'], ['返回画面', 'canvas']]) {
    await click(window, label)
    await until(async () => !!await js(window, `document.getElementById('${panel}')?.getBoundingClientRect().width>300`), `窄窗操作未生效：${label}`)
  }
  assert.equal(await js(window, `document.querySelector('[data-ocr-id="1"]')?.getAttribute('aria-pressed')`), 'true', '面板切换丢失 OCR 选择')
  window.setSize(width, height)
  await until(async () => !!await js(window, `!document.querySelector('[data-workflow-editor-layout][data-compact="true"]')&&document.getElementById('canvas')?.getBoundingClientRect().width>300`), '宽窗口画面未恢复')
}
