import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Script } from '#entities/desktop-workflow'
import { useWorkflowScriptPreview } from './useWorkflowScriptPreview'

const scripts: Script[] = ['first', 'second'].map(id => ({
  id, name: id, description: '', tags: [], revision: 1, created_at: '', updated_at: '',
}))

function fixture() {
  vi.useFakeTimers()
  const anchor = document.createElement('button')
  document.body.append(anchor)
  const preview = renderHook(({ filter }) => useWorkflowScriptPreview(scripts, true, filter), { initialProps: { filter: '' } })
  return { ...preview, anchor, dispose: () => { preview.unmount(); anchor.remove() } }
}

afterEach(() => vi.useRealTimers())

it('快速扫过只预览最终条目，移入详情可继续阅读，筛选时关闭', () => {
  const { result, anchor, rerender, dispose } = fixture()
  try {
    act(() => {
      result.current.enter('first', anchor, 'pointer')
      vi.advanceTimersByTime(100)
      result.current.leave('first')
      result.current.enter('second', anchor, 'pointer')
      vi.advanceTimersByTime(100)
    })
    expect(result.current.open).toBeUndefined()
    act(() => vi.advanceTimersByTime(450))
    expect(result.current.open?.id).toBe('second')

    act(() => {
      result.current.leave('second')
      result.current.keep('second')
      vi.advanceTimersByTime(450)
    })
    expect(result.current.open?.id).toBe('second')
    rerender({ filter: 'second' })
    expect(result.current.open).toBeUndefined()
  } finally { dispose() }
})

it('滚动通知晚到时保留刚触发的预览，锚点后续移动时关闭', () => {
  const { result, anchor, dispose } = fixture()
  let top = 240
  vi.spyOn(anchor, 'getBoundingClientRect').mockImplementation(() => new DOMRect(20, top, 220, 52))
  try {
    act(() => {
      result.current.enter('first', anchor, 'pointer')
      window.dispatchEvent(new Event('scroll'))
      vi.advanceTimersByTime(450)
    })
    expect(result.current.open?.id).toBe('first')
    top -= 30
    act(() => window.dispatchEvent(new Event('scroll')))
    expect(result.current.open).toBeUndefined()
  } finally { dispose() }
})
