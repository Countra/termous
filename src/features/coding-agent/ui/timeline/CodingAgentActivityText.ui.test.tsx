import { act, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { CodingAgentActivityText } from './CodingAgentActivityText'

test('短状态和长命令保持等速，宽度变化时按可见文字重新计算', () => {
  const callbacks = new Map<Element, ResizeObserverCallback>()
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element) { callbacks.set(target, this.callback) }
    disconnect() {}
  })

  function measure(label: HTMLElement, width: number) {
    const size = [{ inlineSize: width, blockSize: 20 }]
    const resized: ResizeObserverEntry = {
      target: label,
      contentRect: new DOMRect(0, 0, width, 20),
      borderBoxSize: size,
      contentBoxSize: size,
      devicePixelContentBoxSize: size,
    }
    act(() => callbacks.get(label)!([resized], {} as ResizeObserver))
    const band = Number.parseFloat(label.style.getPropertyValue('--activity-band-width'))
    const duration = Number.parseFloat(label.style.getPropertyValue('--activity-sweep-duration'))
    return { band, duration, speed: (width + band) / duration }
  }

  try {
    render(<>
      <CodingAgentActivityText>思考中</CodingAgentActivityText>
      <CodingAgentActivityText summary>执行中 · pnpm run test:ui --workspace termous</CodingAgentActivityText>
    </>)
    const thinking = measure(screen.getByText('思考中'), 39)
    const command = screen.getByText(/^执行中/)
    const wide = measure(command, 420)
    const narrow = measure(command, 125)

    expect(thinking.speed).toBeCloseTo(42)
    expect(wide.speed).toBeCloseTo(thinking.speed)
    expect(narrow.speed).toBeCloseTo(thinking.speed)
    expect(wide.band).toBeGreaterThan(narrow.band)
    expect(narrow.band).toBeGreaterThan(thinking.band)
    expect(wide.duration).toBeGreaterThan(narrow.duration)
  } finally {
    vi.unstubAllGlobals()
  }
})
