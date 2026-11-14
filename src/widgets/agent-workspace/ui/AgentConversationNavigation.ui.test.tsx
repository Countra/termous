import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useRef, useState } from 'react'
import type { AgentNavigationEntry, AgentNavigationPage, AgentNavigationPreview } from '#entities/agent'
import { AgentConversationNavigation } from './AgentConversationNavigation.tsx'
import { useAgentConversationNavigation, type AgentNavigationProps } from '../model/useAgentConversationNavigation.ts'
import { mergeNavigationEntries } from '../model/useAgentNavigationIndex.ts'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })
const entry = (sequence: number): AgentNavigationEntry => ({ id: `m${sequence}`, session_id: 'session', sequence, created_at: '2026-11-14T00:00:00Z', question: `提问${sequence}`, truncated: false })
const page = (start = 1, end = 3): AgentNavigationPage => ({ items: Array.from({ length: end - start + 1 }, (_, i) => entry(i + start)), has_older: false, has_newer: false })
const response = (answer = '最终 **回复**'): AgentNavigationPreview => ({ session_id: 'session', message_id: 'm2', revision: 1, status: 'completed', applied: true, answer, truncated: false })
function Harness(props: AgentNavigationProps) {
  const viewport = useRef<HTMLDivElement>(null)
  return <><div ref={viewport} /><AgentConversationNavigation {...props} viewport={viewport} onNavigate={props.onNavigateMessage ? value => { void props.onNavigateMessage!(value.id, 'request') } : () => undefined} /></>
}

describe('会话缩略导航', () => {
  it('输出长度受限时显示正文和未完成标记，预览裁剪不冒充模型截断', async () => {
    render(<Harness onLoadNavigation={async () => page()} onLoadNavigationPreview={async () => ({ ...response('部分回答'), response_id: 'response', response_stop_reason: 'length' })} />)
    const second = await screen.findByRole('button', { name: '提问2' })
    act(() => second.focus())
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('部分回答'))
    expect(screen.getByRole('tooltip')).toHaveTextContent('agentNavigation.incomplete')
  })

  it('短暂掠过不读取预览，稳定悬停时仅显示相邻刻度，读完后才展示内容', async () => {
    let finish!: (value: AgentNavigationPreview) => void
    const preview = vi.fn(() => new Promise<AgentNavigationPreview>(resolve => { finish = resolve }))
    render(<Harness onLoadNavigation={async () => page(1, 8)} onLoadNavigationPreview={preview} />)
    const first = await screen.findByRole('button', { name: '提问1' })
    vi.useFakeTimers()
    fireEvent.mouseEnter(first)
    await act(async () => vi.advanceTimersByTime(100))
    expect(preview).not.toHaveBeenCalled()
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.mouseLeave(screen.getByRole('navigation'))
    await act(async () => vi.advanceTimersByTime(200))
    expect(preview).not.toHaveBeenCalled()

    const middle = screen.getByRole('button', { name: '提问4' })
    fireEvent.mouseEnter(middle)
    expect(middle).toHaveAttribute('data-distance', '0')
    expect(screen.getByRole('button', { name: '提问3' })).toHaveAttribute('data-distance', '1')
    expect(first).toHaveAttribute('data-distance', '3')
    await act(async () => vi.advanceTimersByTime(120))
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    expect(preview).toHaveBeenCalledExactlyOnceWith('m4')
    act(() => middle.focus())
    await act(async () => vi.advanceTimersByTime(120))
    expect(preview).toHaveBeenCalledTimes(1)
    await act(async () => finish(response('已读取的回复')))
    expect(screen.getByRole('tooltip')).toHaveTextContent('已读取的回复')
  })

  it('索引首次读取不展示导航或占位，失败后提供可见重试状态', async () => {
    let fail!: (reason: Error) => void
    render(<Harness onLoadNavigation={() => new Promise((_resolve, reject) => { fail = reject })} />)
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    await act(async () => fail(new Error('offline')))
    expect(screen.getByRole('navigation')).toHaveAttribute('aria-busy', 'false')
    expect(screen.getByRole('button', { name: 'agentNavigation.retry' })).toHaveAttribute('data-state', 'error')
  })

  it('失败预览可局部重试；焦点移入预览仍保留，Escape返回刻度并关闭', async () => {
    const preview = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(response('重试后的回复'))
    render(<Harness onLoadNavigation={async () => page()} onLoadNavigationPreview={preview} />)
    const second = await screen.findByRole('button', { name: '提问2' })
    act(() => second.focus())
    const retry = await screen.findByRole('button', { name: 'agentNavigation.previewFailed' })
    act(() => retry.focus())
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
    fireEvent.click(retry)
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(second).toHaveFocus()
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('重试后的回复'))
    expect(preview).toHaveBeenCalledTimes(2)
    fireEvent.keyDown(screen.getByRole('tooltip'), { key: 'Escape' })
    expect(second).toHaveFocus()
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('每个提问独立可达，键盘切换刻度，最终回复以安全纯文本呈现', async () => {
    const navigate = vi.fn(async () => undefined)
    const load = vi.fn(async () => page())
    const preview = vi.fn(async () => response('最终 **回复** ![图片](https://example.invalid/image.png) <script>bad()</script>'))
    render(<Harness onLoadNavigation={load} onLoadNavigationPreview={preview} onNavigateMessage={navigate} />)
    const first = await screen.findByRole('button', { name: '提问1' })
    expect(screen.getAllByRole('button', { name: /提问\d/u })).toHaveLength(3)
    expect(screen.getAllByRole('button')).toHaveLength(3)
    act(() => first.focus())
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(screen.getByRole('button', { name: '提问2' })).toHaveFocus()
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('最终 回复'))
    expect(screen.queryByRole('img')).toBeNull()
    expect(document.querySelector('script')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '提问2' }))
    expect(navigate).toHaveBeenCalledWith('m2', 'request')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('迟到的预览不覆盖当前提问，流式重渲染不重复请求', async () => {
    let finish!: (value: AgentNavigationPreview) => void
    const preview = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue(response('当前回复'))
    const props = { onLoadNavigation: async () => page(), onLoadNavigationPreview: preview, navigationVersion: 'run:running' }
    const view = render(<Harness {...props} />)
    const first = await screen.findByRole('button', { name: '提问1' })
    act(() => first.focus())
    await waitFor(() => expect(preview).toHaveBeenCalledTimes(1))
    act(() => screen.getByRole('button', { name: '提问2' }).focus())
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('当前回复'))
    await act(async () => finish(response('过期回复')))
    view.rerender(<Harness {...props} onLoadNavigationPreview={id => preview(id)} />)
    expect(screen.getByRole('tooltip')).not.toHaveTextContent('过期回复')
    expect(preview).toHaveBeenCalledTimes(2)
  })

  it('独立分页遇到失败可重试，缓存淘汰后仍保留历史访问能力', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ ...page(100, 102), has_older: true, before_cursor: 'before', after_cursor: 'after' })
    render(<Harness onLoadNavigation={load} />)
    fireEvent.click(await screen.findByRole('button', { name: 'agentNavigation.retry' }))
    await screen.findByRole('button', { name: '提问100' })
    fireEvent.wheel(screen.getByRole('button', { name: '提问100' }).parentElement!, { deltaY: -120 })
    await waitFor(() => expect(load).toHaveBeenCalledWith({ cursor: 'before', direction: 'before', limit: 100 }))
    let entries: AgentNavigationEntry[] = []
    for (let i = 1; i <= 10000; i += 100) entries = mergeNavigationEntries(entries, page(i, i + 99).items, false)
    expect(entries).toHaveLength(600)
    expect(entries[0]?.sequence).toBe(9401)
    expect(mergeNavigationEntries(entries, page(9301, 9400).items, true)[0]?.sequence).toBe(9301)
  })

  it.each([[-120, 'before'], [120, 'after']] as const)('短列表滚轮 %i 仅加载 %s，阻止正文滚动且不重复提交', async (deltaY, direction) => {
    let reject!: (reason: Error) => void
    const load = vi.fn().mockResolvedValueOnce({ ...page(), has_older: true, has_newer: true, before_cursor: 'before', after_cursor: 'after' })
      .mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail }))
      .mockResolvedValue(page())
    const parentWheel = vi.fn()
    render(<div onWheel={parentWheel}><Harness onLoadNavigation={load} /></div>)
    const rail = (await screen.findByRole('button', { name: '提问1' })).parentElement!
    Object.defineProperties(rail, {
      scrollHeight: { value: 36 }, clientHeight: { value: 36 }, scrollTop: { get: () => 0, set: () => undefined },
    })
    fireEvent.scroll(rail)
    fireEvent.wheel(rail, { deltaY: 0, deltaX: 120 })
    fireEvent.wheel(rail, { deltaY, ctrlKey: true })
    expect(load).toHaveBeenCalledTimes(1)
    parentWheel.mockClear()
    const wheel = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
    fireEvent(rail, wheel)
    expect(wheel.defaultPrevented).toBe(true)
    expect(parentWheel).not.toHaveBeenCalled()
    expect(load).toHaveBeenLastCalledWith({ cursor: direction, direction, limit: 100 })
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getAllByRole('button', { name: /提问\d/u })).toHaveLength(3)
    fireEvent.wheel(rail, { deltaY })
    expect(load).toHaveBeenCalledTimes(2)
    await act(async () => reject(new Error('offline')))
    fireEvent.wheel(rail, { deltaY })
    expect(load).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'agentNavigation.retry' }))
    await waitFor(() => expect(load).toHaveBeenCalledTimes(3))
    expect(load).toHaveBeenLastCalledWith({ cursor: direction, direction, limit: 100 })
  })

  it('滚轮兼容像素、行和整页单位，浏览途中不加载其他分页', async () => {
    const load = vi.fn(async () => ({ ...page(1, 100), has_older: true, has_newer: true, before_cursor: 'before', after_cursor: 'after' }))
    render(<Harness onLoadNavigation={load} />)
    const rail = (await screen.findByRole('button', { name: '提问1' })).parentElement!
    Object.defineProperties(rail, { scrollHeight: { value: 1200 }, clientHeight: { value: 240 } })
    rail.scrollTop = 360
    fireEvent.wheel(rail, { deltaY: 12 })
    expect(rail.scrollTop).toBe(372)
    fireEvent.wheel(rail, { deltaY: -2, deltaMode: 1 })
    expect(rail.scrollTop).toBe(348)
    fireEvent.wheel(rail, { deltaY: 1, deltaMode: 2 })
    expect(rail.scrollTop).toBe(588)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('正文窗口替换但滚动位置相同时，当前刻度仍同步到目标提问', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 100 } as DOMRect)
    const load = async () => page()
    function Window({ sequence }: { sequence: number }) {
      const viewport = useRef<HTMLDivElement>(null)
      return <><div ref={viewport}><div data-agent-message={`m${sequence}`} data-agent-sequence={sequence} data-agent-role="user" /></div>
        <AgentConversationNavigation viewport={viewport} messageWindowKey={String(sequence)} onLoadNavigation={load} onNavigate={() => undefined} /></>
    }
    const view = render(<Window sequence={1} />)
    await waitFor(() => expect(screen.getByRole('button', { name: '提问1' })).toHaveAttribute('aria-current', 'location'))
    view.rerender(<Window sequence={3} />)
    await waitFor(() => expect(screen.getByRole('button', { name: '提问3' })).toHaveAttribute('aria-current', 'location'))
    expect(screen.getByRole('button', { name: '提问1' })).not.toHaveAttribute('aria-current')
  })

  it('正文窗口跳到索引外且没有触发滚动时，仍定位新的提问范围', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 100 } as DOMRect)
    const load = vi.fn().mockResolvedValueOnce(page(100, 102)).mockResolvedValue(page())
    function Window({ sequence }: { sequence: number }) {
      const viewport = useRef<HTMLDivElement>(null)
      return <><div ref={viewport}><div data-agent-message={`m${sequence}`} data-agent-sequence={sequence} data-agent-role="user" /></div>
        <AgentConversationNavigation viewport={viewport} messageWindowKey={String(sequence)} onLoadNavigation={load} onNavigate={() => undefined} /></>
    }
    const view = render(<Window sequence={100} />)
    await waitFor(() => expect(screen.getByRole('button', { name: '提问100' })).toHaveAttribute('aria-current', 'location'))
    view.rerender(<Window sequence={3} />)
    await waitFor(() => expect(screen.getByRole('button', { name: '提问3' })).toHaveAttribute('aria-current', 'location'))
    expect(load).toHaveBeenLastCalledWith({ anchorMessageId: 'm3', limit: 100 })
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('真实容器宽度不超过640时隐藏；待定位结果被用户操作取消后不能滚动', async () => {
    let width = 640
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ width, height: 600, top: 0, left: 0, right: width, bottom: 600, x: 0, y: 0, toJSON: () => ({}) }))
    const callbacks: ResizeObserverCallback[] = []
    vi.stubGlobal('ResizeObserver', class { constructor(callback: ResizeObserverCallback) { callbacks.push(callback) } observe() {} disconnect() {} })
    const load = vi.fn(async () => page())
    const cancel = vi.fn(), scroll = vi.fn(), pause = vi.fn()
    let finish!: () => void
    const navigate = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    function Layout() {
      const [target, setTarget] = useState<AgentNavigationProps['navigationTarget']>()
      const navigation = useAgentConversationNavigation({ onLoadNavigation: load, onNavigateMessage: async (id, request) => { await navigate(); setTarget({ message_id: id, request_id: request }) }, onCancelNavigation: cancel, navigationTarget: target }, [], true, pause, scroll)
      return <div ref={navigation.shellRef}>{navigation.enabled && <button onClick={() => { void navigation.navigate(entry(1)) }}>定位</button>}<button onClick={navigation.cancel}>取消</button></div>
    }
    const view = render(<Layout />)
    expect(screen.queryByText('定位')).toBeNull()
    act(() => { width = 900; callbacks.forEach(callback => callback([], {} as ResizeObserver)) })
    fireEvent.click(screen.getByText('定位'))
    fireEvent.click(screen.getByText('取消'))
    await act(async () => finish())
    expect(scroll).not.toHaveBeenCalled()
    expect(cancel).toHaveBeenCalledTimes(1)
    view.unmount(); vi.unstubAllGlobals()
  })
})
