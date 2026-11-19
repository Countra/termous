import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { CodingAgentSettingsContext } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { useCodingAgentSettingsContext } from './useSettingsContext'

const scope = { source_id: 'source', generation: 'generation' }
const initial = { permissions: [], presets: [], context: { window: 258000 }, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }

test('切回同一目录时等待新配置，并忽略被取消目录的迟到结果', async () => {
  const requests: { signal: AbortSignal | undefined; resolve: (value: CodingAgentSettingsContext) => void }[] = []
  const api = { settingsContext: vi.fn<CodingAgentGateway['settingsContext']>((_scope, _directory, signal) => new Promise(resolve => {
    requests.push({ signal, resolve })
  })) } as unknown as CodingAgentGateway
  const { result, rerender } = renderHook(directory => useCodingAgentSettingsContext(api, scope, directory, true), { initialProps: '/first' })
  await act(async () => requests[0].resolve(initial))
  expect(result.current.data).toEqual(initial)
  rerender('/other')
  rerender('/first')
  expect(requests[1].signal?.aborted).toBe(true)
  expect(result.current).toMatchObject({ data: undefined, loading: true })
  await act(async () => requests[1].resolve({ ...initial, context: { window: 128000 } }))
  expect(result.current.data).toBeUndefined()
  await act(async () => requests[2].resolve({ ...initial, context: { window: 512000 } }))
  await waitFor(() => expect(result.current.data?.context.window).toBe(512000))
})
