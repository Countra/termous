import { ConfigProvider } from 'antd'
import { act, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { CodingAgentModelView } from './CodingAgentModelView'

test('模型页使用不受缩放影响的布局高度，快速切换时丢弃旧测量并释放观察器', () => {
  const observations: { notify: () => void; disconnect: ReturnType<typeof vi.fn> }[] = []
  let height = 94
  const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ height: height * 0.9 }) as DOMRect)
  const intrinsic = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => height)
  vi.stubGlobal('ResizeObserver', class {
    disconnect = vi.fn()
    observe = vi.fn()
    constructor(notify: () => void) { observations.push({ notify, disconnect: this.disconnect }) }
  })
  try {
    const view = (mode: 'effort' | 'models', open = true) => <ConfigProvider theme={{ token: { motion: false } }}><CodingAgentModelView view={mode} open={open}><button>{mode}</button></CodingAgentModelView></ConfigProvider>
    const f = render(view('effort')), viewport = f.container.firstElementChild as HTMLElement
    expect(viewport.style.height).toBe('94px')
    height = 360; f.rerender(view('models'))
    expect(viewport.style.height).toBe('360px')
    expect(screen.queryByRole('button', { name: 'effort' })).not.toBeInTheDocument()
    expect(observations[0].disconnect).toHaveBeenCalledOnce()
    height = 120
    act(() => observations[0].notify())
    expect(viewport.style.height).toBe('360px')
    act(() => observations[1].notify())
    expect(viewport.style.height).toBe('120px')
    f.rerender(view('models', false))
    expect(viewport.style.height).toBe('')
    expect(observations[1].disconnect).toHaveBeenCalledOnce()
    f.unmount()
  } finally { bounds.mockRestore(); intrinsic.mockRestore(); vi.unstubAllGlobals() }
})
