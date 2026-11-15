import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ConfigProvider, Input } from 'antd'
import { expect, test } from 'vitest'
import { createAntdTheme } from '#shared/theme'

test.each(['dark', 'light'] as const)('%s 主题的自动高度文本框能读取数值边框并继续编辑', async (mode) => {
  render(<ConfigProvider theme={createAntdTheme(mode)}>
    <Input.TextArea aria-label="自动高度夹具" autoSize />
  </ConfigProvider>)
  const input = screen.getByRole('textbox', { name: '自动高度夹具' }) as HTMLTextAreaElement
  fireEvent.change(input, { target: { value: '第一行\n第二行' } })
  expect(input).toHaveValue('第一行\n第二行')
  expect(Number.isFinite(Number.parseFloat(getComputedStyle(input).borderTopWidth))).toBe(true)
  // jsdom 不提供真实排版，只验证测量结果有效，不把模拟高度作为像素布局验收。
  await waitFor(() => expect(Number.isFinite(Number.parseFloat(input.style.height))).toBe(true))
})
