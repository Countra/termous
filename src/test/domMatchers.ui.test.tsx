import { expect, expectTypeOf, test } from 'vitest'

test('DOM 断言保留同步、异步和非对称匹配语义', async () => {
  const element = document.createElement('button')
  element.textContent = '保存'
  document.body.append(element)
  try {
    expectTypeOf(expect(element).toBeInTheDocument()).toEqualTypeOf<void>()
    const assertion = expect(Promise.resolve(element)).resolves.toHaveTextContent('保存')
    expectTypeOf(assertion).toEqualTypeOf<Promise<void>>()
    await assertion
    expect({ action: element }).toEqual({ action: expect.toHaveTextContent('保存') })
  } finally {
    element.remove()
  }
})

test('计算样式支持伪元素及自动高度所需的 CSS 变量数值', () => {
  const style = document.createElement('style')
  style.textContent = '.computed-fixture { --border-size: 1px; border: var(--border-size) solid; } .computed-fixture::before { content: "标记"; width: 12px; }'
  const element = document.createElement('textarea')
  element.className = 'computed-fixture'
  document.head.append(style)
  document.body.append(element)
  try {
    expect(getComputedStyle(element, '::before').content).toBe('"标记"')
    expect(getComputedStyle(element, '::before').width).toBe('12px')
    expect(Number.parseFloat(getComputedStyle(element).borderTopWidth)).toBe(1)
  } finally {
    element.remove()
    style.remove()
  }
})
