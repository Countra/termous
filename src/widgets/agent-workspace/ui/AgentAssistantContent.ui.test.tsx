import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { StrictMode } from 'react'
import type { AgentWorkspaceMessage, AgentWorkspacePresentation } from '../model/types.ts'
import { AgentAssistantContent } from './AgentAssistantContent.tsx'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'zh-CN' } }) }))
vi.mock('./AgentMessageParts.tsx', () => ({ AgentMessageParts: ({ parts }: { parts: AgentWorkspaceMessage['parts'] }) => <>{parts.map(part => <div key={part.id}>{part.kind === 'text' ? part.text : <button>工具操作</button>}</div>)}</> }))
const message = (complete = false): AgentWorkspaceMessage => ({ id: 'assistant', role: 'assistant', status: complete ? 'completed' : 'streaming', created_at: '2026-11-15T00:00:00Z', duration_ms: 66000,
  attachments: [], parts: [{ id: 'process', kind: 'text', text: '过程正文' }, { id: 'final', kind: 'text', text: '最终回答' }],
  ...(complete ? { process: { identity: 'run:1:response', finalPartIds: ['final'], hasProcess: true, incomplete: false, loading: false, loaded: true, hasOlder: false, hasNewer: false } } : {}) })

describe('成功回复的过程折叠', () => {
  it('运行过程中保持展示，成功收口才折叠，最终正文只展示一次', async () => {
    const before = vi.fn(), load = vi.fn(async () => undefined)
    const props = { sessionKey: 'session', onBeforeLayout: before, onLoadProcess: load }
    const view = render(<AgentAssistantContent {...props} message={message()} />)
    expect(screen.getByText('过程正文')).toBeVisible()
    expect(screen.queryByRole('button', { name: /agent.process.completed/u })).toBeNull()
    view.rerender(<AgentAssistantContent {...props} message={message(true)} />)
    const entry = screen.getByRole('button', { name: /agent.process.completed/u })
    expect(entry).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('过程正文')).toBeNull()
    expect(screen.getAllByText('最终回答')).toHaveLength(1)
    expect(load).not.toHaveBeenCalled()
    fireEvent.click(entry)
    expect(entry).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('过程正文')).toBeVisible()
    expect(screen.getAllByText('最终回答')).toHaveLength(1)
  })

  it('有选区时保持原 DOM，选区释放后才自动折叠', async () => {
    const props = { sessionKey: 'session', onBeforeLayout: vi.fn() }
    const view = render(<AgentAssistantContent {...props} message={message()} />)
    const text = screen.getByText('过程正文')
    const selection = document.getSelection()!
    const range = document.createRange(); range.selectNodeContents(text)
    selection.removeAllRanges(); selection.addRange(range)
    view.rerender(<AgentAssistantContent {...props} message={message(true)} />)
    expect(screen.getByText('过程正文')).toBe(text)
    expect(selection.toString()).toBe('过程正文')
    await act(async () => { selection.removeAllRanges(); document.dispatchEvent(new Event('selectionchange')) })
    await waitFor(() => expect(screen.queryByText('过程正文')).toBeNull())
  })

  it('工具控件持有焦点时延后折叠，释放焦点后继续', async () => {
    const current = message()
    current.parts.unshift({ id: 'tool', kind: 'reasoning', text: '思考', streaming: true })
    const props = { sessionKey: 'session', onBeforeLayout: vi.fn() }
    const view = render(<AgentAssistantContent {...props} message={current} />)
    const button = screen.getByRole('button', { name: '工具操作' })
    button.focus()
    view.rerender(<AgentAssistantContent {...props} message={message(true)} />)
    expect(document.activeElement).toBe(button)
    expect(screen.getByText('过程正文')).toBeVisible()
    await act(async () => button.blur())
    await waitFor(() => expect(screen.queryByText('过程正文')).toBeNull())
  })

  it('手动展开跨更新和窗口交接保留，空缓存只触发一次读取', async () => {
    const presentation: AgentWorkspacePresentation = {}
    const load = vi.fn(async () => undefined)
    const value = message(true); value.process!.loaded = false; value.parts = value.parts.filter(part => part.id === 'final')
    const props = { sessionKey: 'session', presentation, onBeforeLayout: vi.fn(), onLoadProcess: load }
    const view = render(<AgentAssistantContent {...props} message={value} />)
    fireEvent.click(screen.getByRole('button', { name: /agent.process.completed/u }))
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1))
    view.rerender(<AgentAssistantContent {...props} message={{ ...value }} />)
    expect(load).toHaveBeenCalledTimes(1)
    view.unmount()
    render(<AgentAssistantContent {...props} message={message(true)} />)
    expect(screen.getByRole('button', { name: /agent.process.completed/u })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('过程正文')).toBeVisible()
  })

  it('length 明确提示未完成，局部读取失败不隐藏最终正文', () => {
    const value = message(true); Object.assign(value.process!, { incomplete: true, error: 'network', loaded: false })
    render(<AgentAssistantContent sessionKey="session" onBeforeLayout={() => undefined} message={value} />)
    expect(screen.getByText('agent.process.incomplete')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /agent.process.ended/u }))
    expect(screen.getByRole('alert')).toHaveTextContent('agent.process.failed')
    expect(screen.getByText('最终回答')).toBeVisible()
  })

  it('已缓存过程再次展开不显示加载提示，收起仍卸载正文且保留最终回答', async () => {
    const load = vi.fn(async () => undefined), release = vi.fn()
    const cached = message(true)
    cached.process = { ...cached.process!, loaded: false, cached: true }
    cached.parts = cached.parts.filter(part => part.id === 'final')
    const props = { sessionKey: 'session', onBeforeLayout: vi.fn(), onLoadProcess: load, onReleaseProcess: release }
    const view = render(<AgentAssistantContent {...props} message={cached} />)
    fireEvent.click(screen.getByRole('button', { name: /agent.process.completed/u }))
    expect(screen.queryByRole('status')).toBeNull()
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1))
    view.rerender(<AgentAssistantContent {...props} message={message(true)} />)
    expect(screen.getByText('过程正文')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /agent.process.completed/u }))
    expect(screen.queryByText('过程正文')).toBeNull()
    expect(release).toHaveBeenCalledExactlyOnceWith('assistant')
    view.rerender(<AgentAssistantContent {...props} message={cached} />)
    fireEvent.click(screen.getByRole('button', { name: /agent.process.completed/u }))
    expect(screen.queryByRole('status')).toBeNull()
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
    expect(screen.getAllByText('最终回答')).toHaveLength(1)
  })

  it('快速收起再展开时，旧读取失败不能覆盖新读取的加载状态', async () => {
    let rejectOld!: (error: unknown) => void, finishNew!: () => void
    const old = new Promise<void>((_resolve, reject) => { rejectOld = reject })
    const next = new Promise<void>(resolve => { finishNew = resolve })
    const load = vi.fn().mockReturnValueOnce(old).mockReturnValueOnce(next)
    const value = message(true); value.process!.loaded = false
    const props = { sessionKey: 'session', onBeforeLayout: vi.fn(), onLoadProcess: load, onReleaseProcess: vi.fn() }
    const view = render(<AgentAssistantContent {...props} message={value} />)
    const toggle = screen.getByRole('button', { name: /agent.process.completed/u })
    fireEvent.click(toggle)
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1))
    fireEvent.click(toggle)
    fireEvent.click(toggle)
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
    await act(async () => rejectOld(new Error('cancelled_old_request')))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('status')).toBeVisible()
    await act(async () => finishNew())
    view.rerender(<AgentAssistantContent {...props} message={message(true)} />)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByText('过程正文')).toBeVisible()
  })

  it('严格模式重放组件生命周期时，保留单次读取并正常结束加载状态', async () => {
    let finish!: () => void
    const load = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const value = message(true); value.process!.loaded = false
    const presentation: AgentWorkspacePresentation = { expandedProcesses: { 'session:run:1:response': true } }
    const view = render(<StrictMode><AgentAssistantContent sessionKey="session" message={value}
      presentation={presentation} onBeforeLayout={vi.fn()} onLoadProcess={load} /></StrictMode>)
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('status')).toBeVisible()
    await act(async () => finish())
    expect(screen.queryByRole('status')).toBeNull()
    view.unmount()
  })

  it('独立窗口读取拒绝只显示局部重试，不造成未处理拒绝或隐藏最终回答', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('detached_operation_failed')).mockResolvedValue(undefined)
    const value = message(true); value.process!.loaded = false
    render(<AgentAssistantContent sessionKey="session" onBeforeLayout={() => undefined} onLoadProcess={load} message={value} />)
    fireEvent.click(screen.getByRole('button', { name: /agent.process.completed/u }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('agent.process.failed'))
    expect(screen.getByText('最终回答')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'agent.process.retry' }))
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
})
