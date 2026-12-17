import { RemoteError, type RemoteClient } from '#entities/remote-control'
import type { CodeSnippetGroup, CodeSnippetInput, SnippetShell } from '#entities/snippet'

export const snippetsCapability = 'snippets-v1'
export const ungroupedSnippets = '~ungrouped'
type SnippetsRequest = Extract<NonNullable<Parameters<RemoteClient['request']>[0]['operation']>, { case: 'snippets' }>['value']
export type SnippetMutation = Extract<NonNullable<SnippetsRequest['action']>, { case: 'save' | 'delete' | 'saveGroup' | 'deleteGroup' }>
type SnippetsResult = Extract<Awaited<ReturnType<RemoteClient['request']>>['result'], { case: 'snippets' }>['value']['result']
type SnippetWire = Extract<SnippetsResult, { case: 'snippet' }>['value']

export type RemoteSnippetSummary = Omit<CodeSnippetInput, 'command'> & { id: string; version: string }
export type RemoteSnippet = RemoteSnippetSummary & { command: string; variables: string[] }
export type RemoteSnippetGroup = Pick<CodeSnippetGroup, 'id' | 'name' | 'sort_order'> & { version: string }
export interface SnippetFilters { search: string; groupId: string; favoritesOnly: boolean }
export const initialSnippetFilters: SnippetFilters = { search: '', groupId: '', favoritesOnly: false }

async function request(client: RemoteClient, action: SnippetsRequest['action'], operationId?: string) {
  const response = await client.request({ operation: { case: 'snippets', value: { operationId, action } } })
  if (response.result.case !== 'snippets') throw new RemoteError('remote_invalid')
  return response.result.value.result
}

function summary(item: Pick<SnippetWire, 'id' | 'version' | 'name' | 'description' | 'groupId' | 'tags' | 'shell' | 'favorite'>): RemoteSnippetSummary {
  if (!item.id || !item.version || !item.name) throw new RemoteError('remote_invalid')
  const shell: SnippetShell = item.shell === 'sh' || item.shell === 'bash' || item.shell === 'zsh' ||
    item.shell === 'cmd' || item.shell === 'powershell' ? item.shell : 'any'
  return { id: item.id, version: item.version, name: item.name, description: item.description,
    group_id: item.groupId, tags: item.tags, shell, favorite: item.favorite }
}

function assertPage(offset: number, nextOffset: number, length: number) {
  if (nextOffset && (nextOffset !== offset + length || !length)) throw new RemoteError('remote_invalid')
}

export async function listRemoteSnippets(client: RemoteClient, filters: SnippetFilters, offset: number) {
  const { groupId, ...filter } = filters
  const result = await request(client, { case: 'list', value: { ...filter, groupId: groupId === ungroupedSnippets ? '' : groupId || undefined, offset, limit: 30 } })
  if (result.case !== 'page') throw new RemoteError('remote_invalid')
  const { items, nextOffset } = result.value
  assertPage(offset, nextOffset, items.length)
  return { items: items.map(summary), nextOffset }
}

export async function listRemoteSnippetGroups(client: RemoteClient, signal: AbortSignal) {
  const groups: RemoteSnippetGroup[] = []
  let offset = 0
  do {
    signal.throwIfAborted()
    const result = await request(client, { case: 'listGroups', value: { offset, limit: 50 } })
    if (result.case !== 'groupPage') throw new RemoteError('remote_invalid')
    const { items, nextOffset } = result.value
    assertPage(offset, nextOffset, items.length)
    for (const item of items) {
      if (!item.id || !item.version) throw new RemoteError('remote_invalid')
      groups.push({ id: item.id, name: item.name, sort_order: item.sortOrder, version: item.version })
    }
    offset = nextOffset
  } while (offset)
  return groups
}

export async function readRemoteSnippet(client: RemoteClient, id: string) {
  const result = await request(client, { case: 'get', value: { id } })
  if (result.case !== 'snippet' || result.value.id !== id || !result.value.command) throw new RemoteError('remote_invalid')
  return { ...summary(result.value), command: result.value.command, variables: result.value.variables }
}

export async function renderRemoteSnippet(client: RemoteClient, { id, version }: RemoteSnippet, values: Record<string, string>) {
  const result = await request(client, { case: 'render', value: { id, version, values } })
  if (result.case !== 'rendered') throw new RemoteError('remote_invalid')
  return result.value.text
}

export async function mutateRemoteSnippet(client: RemoteClient, action: SnippetMutation, operationId: string, attemptedAt?: number) {
  // 在回执保留期内允许以原 ID 补交请求，避免操作结果尚未知时创建新 ID。
  let result: SnippetsResult
  if (attemptedAt !== undefined) {
    try {
      result = await request(client, { case: 'receipt', value: { operationId } })
    } catch (error) {
      if (!(error instanceof RemoteError) || error.code !== 'remote_operation_unavailable') throw error
      if (Date.now() - attemptedAt >= 24 * 60 * 60_000) throw new RemoteError(error.code, true)
      result = await request(client, action, operationId)
    }
  } else {
    result = await request(client, action, operationId)
  }
  if (result.case !== 'receipt' || result.value.operationId !== operationId) throw new RemoteError('remote_invalid', true)
  return result.value
}

export function saveSnippetAction(input: CodeSnippetInput, current?: RemoteSnippet): SnippetMutation {
  return { case: 'save', value: { id: current?.id, version: current?.version, name: input.name,
    groupId: input.group_id, command: input.command, description: input.description,
    favorite: input.favorite, shell: input.shell, tags: input.tags } }
}
