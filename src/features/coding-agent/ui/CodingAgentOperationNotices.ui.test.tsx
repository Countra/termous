import { act, fireEvent, screen, within } from '@testing-library/react'
import { beforeAll, expect, test, vi } from 'vitest'
import type { CodingAgentOperation } from '#common/coding-agent'
import { changeLanguage } from '#shared/i18n'
import { renderWithFeedback as render } from '../../../test/renderWithFeedback'
import { CodingAgentOperationNotices } from './CodingAgentOperationNotices'

beforeAll(async () => { await changeLanguage('zh-CN') })

const deletion: CodingAgentOperation = {
  id: 'delete-1', source_id: 'source', generation: 'generation', session_id: 'session',
  action: 'delete', state: 'completed', created_at: '2026-01-01T00:00:00Z',
}

test.each([
  { state: 'completed', title: '会话已删除', duration: 5_000 },
  { state: 'failed', title: '无法删除会话', duration: 8_000, error: '会话已在其他应用中打开。' },
  { state: 'uncertain', title: '删除会话待确认', duration: 8_000 },
])('自动收起$title，之后可从回执菜单重新打开', async ({ state, title, duration, error }) => {
  vi.useFakeTimers()
  try {
    const check = vi.fn().mockResolvedValue(undefined)
    const operation = { ...deletion, state, error }
    const role = state === 'completed' ? 'status' : 'alert'
    const view = (visible = true) => <CodingAgentOperationNotices operations={visible ? [operation] : []} check={async value => { await check(value) }} buttonClassName="" />
    const { rerender } = render(view())
    const advance = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds))
    await advance(100)
    expect(within(screen.getByRole(role)).getByText(title)).toBeVisible()

    await advance(duration / 2)
    rerender(view())
    expect(within(screen.getByRole(role)).getByText(title)).toBeVisible()
    await advance(duration / 2 + 100)
    expect(screen.queryByRole(role)).not.toBeInTheDocument()
    expect(check).not.toHaveBeenCalled()

    rerender(view(false))
    rerender(view())
    await advance(100)
    expect(screen.queryByRole(role)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '操作回执' }))
    await advance(100)
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: title }))
    await advance(100)
    const notice = within(screen.getByRole(role))
    expect(notice.getByText(title)).toBeVisible()
    if (error) expect(notice.getByText(error)).toBeVisible()
    expect(check).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})

test('查询期间暂停自动关闭，关闭提示后仍可显示更新后的结果', async () => {
  vi.useFakeTimers()
  try {
    const pending = { ...deletion, state: 'uncertain' }
    let finishQuery!: () => void
    const check = vi.fn(() => new Promise<void>(resolve => { finishQuery = resolve }))
    const view = (operation: CodingAgentOperation) => <CodingAgentOperationNotices operations={[operation]} check={check} buttonClassName="" />
    const { rerender } = render(view(pending))
    const advance = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds))
    await advance(100)
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: '查询回执' }))
    await advance(100)
    expect(check).toHaveBeenCalledExactlyOnceWith(pending)
    await advance(9_000)
    expect(screen.getByRole('alert')).toHaveTextContent('删除会话待确认')
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: '关闭' }))
    await advance(100)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    await act(async () => { finishQuery() })
    rerender(view(deletion))
    await advance(100)
    expect(screen.getByRole('status')).toHaveTextContent('会话已删除')
  } finally {
    vi.useRealTimers()
  }
})
