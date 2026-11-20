import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { decodeCodingAgentDirectory, decodeCodingAgentWorkspace, decodeCodingAgentProjectSummary, decodeCodingAgentOrganization, decodeCodingAgentCreateResult } from '#common/coding-workspace'
import type { CodingAgentWorkspaceGateway } from '#entities/coding-agent'
import type { ManagementCall } from './transport'
import { commandRequest } from './transport'

export function managementWorkspace(call: ManagementCall, signalScope: () => { generation: string; source_id: string }): CodingAgentWorkspaceGateway {
  const state = (signal?: AbortSignal) => call(Action.WORKSPACE, { grantId: '' }, signal).then(decodeCodingAgentWorkspace)
  const project = (action: Action, id: string, value: Parameters<CodingAgentWorkspaceGateway['saveProject']>[1]) =>
    call(action, { generation: signalScope().generation, operationId: value.operation_id, management: { sourceId: signalScope().source_id,
      projectId: id, confirmed: action === Action.PROJECT_DELETE, title: value.name, directories: value.directories, expectedRevision: BigInt(value.expected_revision) } }).then(() => state())
  return {
    state,
    saveProject: (id, value) => project(Action.PROJECT_SAVE, id, value),
    deleteProject: (id, value) => project(Action.PROJECT_DELETE, id, value),
    placeProject: (projectId, value) => call(Action.PROJECT_PLACE, { generation: signalScope().generation, operationId: value.operation_id,
      management: { sourceId: signalScope().source_id, projectId, expectedRevision: BigInt(value.expected_revision), pinned: value.pinned, beforeProjectId: value.before_project_id }
    }).then(() => state()),
    projectSummary: (scope, projectId, archived, signal) => call(Action.PROJECT_SUMMARY, { grantId: '', generation: scope.generation,
      management: { sourceId: scope.source_id, projectId, archived } }, signal).then(decodeCodingAgentProjectSummary),
    directory: (scope, query, signal) => call(Action.DIRECTORY, { grantId: '', generation: scope.generation, cursor: query.cursor, management: {
      sourceId: scope.source_id, view: query.view, projectId: query.project_id, search: query.search, archived: query.archived }
    }, signal).then(value => decodeCodingAgentDirectory(value, scope)),
    organize: (scope, sessionId, value) => call(Action.ORGANIZE, { grantId: '', sessionId, generation: scope.generation, operationId: value.operation_id,
      management: { sourceId: scope.source_id, expectedRevision: BigInt(value.expected_revision), destinationProjectId: value.project_id, pinned: value.pinned }
    }).then(value => decodeCodingAgentOrganization(value)),
    async create(action, id, body) {
      // 分支提交使用父会话，持久回执归属新会话。未知新 ID 时由主机按操作号重新鉴权。
      const request = commandRequest(id, body)
      const result = decodeCodingAgentCreateResult(await call(action === 'start' ? Action.CREATE : Action.FORK, {
        ...request, ...(id || body.project_id ? { grantId: '' } : {}), management: { ...request.management, engineId: body.engine_id ?? '', projectId: body.project_id ?? '' }
      }))
      return { ...result, operation: { ...result.operation, id: body.operation_id } }
    },
    subscribe(event, onError) {
      const controller = new AbortController()
      let last = -1, timer: ReturnType<typeof setTimeout>
      const poll = async () => {
        try {
          const value = await state(controller.signal)
          if (controller.signal.aborted) return
          if (last !== -1 && last !== value.revision) event({ type: 'snapshot', revision: value.revision })
          last = value.revision
        } catch (cause) { if (!controller.signal.aborted) onError(cause instanceof Error ? cause : new Error(String(cause))) }
        if (!controller.signal.aborted) timer = setTimeout(() => void poll(), 10000)
      }
      timer = setTimeout(() => void poll(), 0)
      return () => { controller.abort(); clearTimeout(timer) }
    }
  }
}
