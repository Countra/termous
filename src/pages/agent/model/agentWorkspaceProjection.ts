import { mergeAgentProgress, readRuntimeWait } from '#entities/agent'
import type {
  AgentMessage,
  AgentCompactionActivity,
  AgentRetryActivity,
  AgentMessagePart,
  AgentModel,
  AgentModelProvider,
  AgentReadiness,
  AgentRun,
  AgentRunEvent,
  AgentSession,
} from '#entities/agent'
import { isAgentModelRunnable, isAgentRunActive, isAgentRunTerminal, mergeAgentRetryActivity } from '#entities/agent'
import { agentToolInterruptedCode, canonicalizeMcpFileToolName, isInterruptedAgentToolResult, type AgentRuntimeStatus } from '#common/contracts'
import { projectAgentToolImages } from './agentToolImages.ts'
import { readDesktopBatchContent } from '#common/desktop-batch'
import { AgentToolDetailCache } from './agentToolDetailCache.ts'
import { completedDesktopBatchResult, desktopTaskResultPart, indexDesktopBatchResults, type DesktopBatchResults } from './agentDesktopTaskProjection.ts'
import type {
  AgentWorkspaceMessage,
  AgentWorkspaceMessagePart,
  AgentWorkspaceModelOption,
  AgentWorkspaceRunStatus,
  AgentWorkspaceSession,
  AgentWorkspaceToolPart,
} from '#widgets/agent-workspace'

export function agentWorkspaceInfrastructureReady(readiness: AgentReadiness) {
  return readiness.mcp_runtime.status === 'ready'
    && readiness.mcp_client.status === 'ready'
    && readiness.skills_bundle.status === 'ready'
}

export function projectAgentModelOptions(
  models: AgentModel[],
  providersById: ReadonlyMap<string, AgentModelProvider>,
): AgentWorkspaceModelOption[] {
  return models.map((model) => {
    const provider = providersById.get(model.provider_id)
    return {
      id: model.id,
      display_name: model.display_name,
      provider_id: model.provider_id,
      provider_name: provider?.name ?? model.provider_id,
      remote_model_id: model.remote_model_id,
      source: model.source,
      supports_images: model.supports_images,
      reasoning_control: model.reasoning_control,
      supported_reasoning_levels: model.supported_reasoning_levels,
      effective_default_reasoning_level: model.effective_default_reasoning_level,
      effective_context_window_tokens: model.effective_context_window_tokens,
      effective_max_output_tokens: model.effective_max_output_tokens,
      runnable: isAgentModelRunnable(model, provider),
      unavailable_reason: model.removed_at
        ? 'removed'
        : model.availability === 'missing'
          ? 'missing'
          : !provider?.enabled ? 'provider_disabled'
            : model.source === 'sync' && provider?.refresh_status !== 'ready'
              ? 'catalog_stale'
              : undefined,
    }
  })
}

export function projectAgentSessions(
  sessions: AgentSession[],
  models: AgentModel[],
  providers: AgentModelProvider[],
  runs: Record<string, AgentRun>,
): AgentWorkspaceSession[] {
  const modelsById = new Map(models.map((model) => [model.id, model]))
  const providersById = new Map(providers.map((provider) => [provider.id, provider]))
  const latestRuns = indexLatestRuns(runs)
  return sessions.filter((session) => !session.archived_at).map((session) => {
    const model = modelsById.get(session.model_id)
    const provider = model ? providersById.get(model.provider_id) : undefined
    const snapshot = latestRuns.bySessionModel
      .get(sessionModelKey(session.id, session.model_id))
      ?.model_snapshot
    return {
      id: session.id,
      origin: session.origin,
      title: session.title,
      group_id: session.group_id,
      pinned: session.pinned,
      pin_order: session.pin_order,
      sort_order: session.sort_order,
      last_activity_at: session.last_activity_at,
      model_id: session.model_id,
      model_name: model?.remote_model_id ?? snapshot?.model_id ?? session.model_id,
      model_alias: model?.display_name ?? snapshot?.model_display_name,
      provider_name: provider?.name ?? snapshot?.provider_name,
      updated_at: session.updated_at,
      archived: false,
      run_status: latestRuns.bySession.get(session.id)?.status ?? 'idle',
      resource_bindings: session.resource_bindings,
    }
  })
}

export function projectAgentMessages(
  messages: AgentMessage[],
  run: AgentRun | undefined,
  events: AgentRunEvent[],
  toolDetails = new AgentToolDetailCache(),
  desktopResults: ReadonlyMap<string, DesktopBatchResults> = indexDesktopBatchResults(messages),
): AgentWorkspaceMessage[] {
  const finalizedParts = new Set(events.flatMap((event) => (
    event.kind === 'message_part'
      ? [messagePartKey(event.payload.message_part.message_id, event.payload.message_part.id)]
      : []
  )))
  return messages.map((message): AgentWorkspaceMessage => {
    const matchingRun = run
      && run.session_id === message.session_id
      && run.assistant_message_id === message.id
      ? run
      : undefined
    // 终态消息历史可能比并行读取的活动 Run 更新，统计与错误应使用已确认的终态来源。
    const messageRun = matchingRun && message.turn_usage?.run_id === matchingRun.id && !isAgentRunTerminal(matchingRun.status)
      ? undefined : matchingRun
    const messageEvents = matchingRun ? events.filter((event) => event.run_id === matchingRun.id && event.generation === matchingRun.generation) : []
    const streaming = message.status === 'pending' || message.status === 'streaming'
    const finished = message.role === 'assistant' && !streaming && (!messageRun || isAgentRunTerminal(messageRun.status))
    const errorCode = messageRun?.error_code ?? message.turn_usage?.error_code
    const status: AgentWorkspaceMessage['status'] = errorCode === 'AGENT_RUN_STEERED'
      ? 'interrupted_by_steer'
      : message.status === 'pending' ? 'streaming' : message.status
    const usage = message.role === 'assistant' && !streaming
      ? (messageRun && isAgentRunTerminal(messageRun.status) ? messageRun.usage : undefined)
        ?? message.turn_usage?.usage
      : undefined
    const sourcePart = message.parts.find((part): part is Extract<AgentMessagePart, { kind: 'text' }> => (
      part.kind === 'text' && part.source_context !== undefined
    ))
    const resourcePart = message.role === 'user' ? message.parts.find((part): part is Extract<AgentMessagePart, { kind: 'text' }> => (
      part.kind === 'text' && part.resources !== undefined
    )) : undefined
    const parts = interleaveActivities(
      projectMessageParts(message.parts, streaming, finalizedParts, messageRun, messageEvents, message.session_id, toolDetails, desktopResults.get(message.session_id)),
      message,
      messageEvents,
    )
    const errorMessage = message.role === 'assistant' && !streaming
      ? (messageRun && isAgentRunTerminal(messageRun.status) ? messageRun.error_message : undefined)
        ?? message.turn_usage?.error_message
      : undefined
    return {
      id: message.id,
      sequence: message.sequence,
      role: message.role,
      status,
      created_at: message.created_at,
      completed_at: finished ? messageRun?.completed_at ?? message.turn_usage?.completed_at : undefined,
      parts,
      image_sources: message.image_sources?.map(image => ({ ...image, id: `${image.part_id}:${image.content_index}:${image.revision}` })),
      attachments: message.attachments,
      source_context: sourcePart?.source_context,
      resources: resourcePart?.resources,
      request_usage: message.request_usage,
      usage: usage && usage.total_tokens > 0 ? usage : undefined,
      duration_ms: finished
        ? runDuration(messageRun?.started_at, messageRun?.completed_at)
          ?? runDuration(message.turn_usage?.started_at, message.turn_usage?.completed_at)
        : undefined,
      error_code: message.role === 'assistant' && !streaming ? errorCode : undefined,
      error_message: errorMessage,
    }
  })
}

function runDuration(startedAt: string | undefined, completedAt: string | undefined) {
  if (!startedAt || !completedAt) return undefined
  const duration = Date.parse(completedAt) - Date.parse(startedAt)
  return Number.isFinite(duration) && duration >= 0 ? duration : undefined
}

function interleaveActivities(
  parts: AgentWorkspaceMessagePart[],
  message: AgentMessage,
  events: AgentRunEvent[],
): AgentWorkspaceMessagePart[] {
  const activities = new Map<string, AgentCompactionActivity>(
    (message.compactions ?? []).map((activity) => [activity.compaction_id, activity]),
  )
  for (const event of events) {
    if (event.kind !== 'compaction' || event.payload.compaction.assistant_message_id !== message.id) continue
    const activity = event.payload.compaction
    const previous = activities.get(activity.compaction_id)
    // 历史快照可能比补拉的开始事件更新，终态不应倒退成压缩中。
    if (previous && previous.status !== 'started' && activity.status === 'started') continue
    activities.set(activity.compaction_id, {
      ...activity,
      context_window_tokens: activity.context_window_tokens ?? previous?.context_window_tokens,
      duration_ms: activity.duration_ms ?? previous?.duration_ms,
      created_at: previous?.created_at ?? event.created_at,
    })
  }
  const retries = new Map<string, AgentRetryActivity>(
    (message.retries ?? []).map((activity) => [activity.retry_id, activity]),
  )
  for (const event of events) {
    if (event.kind !== 'retry' || event.payload.retry.assistant_message_id !== message.id) continue
    const incoming = { ...event.payload.retry, created_at: event.created_at }
    retries.set(incoming.retry_id, mergeAgentRetryActivity(retries.get(incoming.retry_id), incoming))
  }
  const progress = new Map((message.progress ?? []).map((value) => [value.pattern_id, value]))
  for (const event of events) {
    if (event.kind !== 'progress' || event.payload.progress.assistant_message_id !== message.id) continue
    const incoming = { ...event.payload.progress, created_at: event.created_at }
    progress.set(incoming.pattern_id, mergeAgentProgress(progress.get(incoming.pattern_id), incoming))
  }
  if (activities.size === 0 && retries.size === 0 && progress.size === 0) return parts
  const pending: Extract<AgentWorkspaceMessagePart, { kind: 'compaction' | 'retry' | 'progress' }>[] = [
    ...[...progress.values()].map((activity) => ({ id: `progress:${activity.pattern_id}`, kind: 'progress' as const, activity })),
    ...[...activities.values()].map((activity) => ({ id: `compaction:${activity.compaction_id}`, kind: 'compaction' as const, activity })),
    ...[...retries.values()].map((activity) => ({ id: `retry:${activity.retry_id}`, kind: 'retry' as const, activity })),
  ]
  pending.sort((left, right) => (
    left.activity.after_part_sequence - right.activity.after_part_sequence
    || compareTimestamp(left.activity.created_at, right.activity.created_at)
    || left.id.localeCompare(right.id)
  ))
  const sequences = new Map(message.parts.map((part) => [part.id, part.sequence]))
  const result: AgentWorkspaceMessagePart[] = []
  let cursor = 0
  for (const part of parts) {
    const sequence = part.kind === 'response_failure' ? part.after_part_sequence : sequences.get(part.id) ?? 0
    while (cursor < pending.length && pending[cursor]!.activity.after_part_sequence < sequence) {
      result.push(pending[cursor++]!)
    }
    result.push(part)
  }
  while (cursor < pending.length) result.push(pending[cursor++]!)
  return result
}

export function latestSessionRun(sessionId: string, runs: Record<string, AgentRun>) {
  let latest: AgentRun | undefined
  for (const run of Object.values(runs)) {
    if (run.session_id === sessionId && (!latest || runUpdatedAfter(run, latest))) latest = run
  }
  return latest
}

function indexLatestRuns(runs: Record<string, AgentRun>) {
  const bySession = new Map<string, AgentRun>()
  const bySessionModel = new Map<string, AgentRun>()
  for (const run of Object.values(runs)) {
    const sessionRun = bySession.get(run.session_id)
    if (!sessionRun || runUpdatedAfter(run, sessionRun)) bySession.set(run.session_id, run)
    const modelKey = sessionModelKey(run.session_id, run.model_id)
    const modelRun = bySessionModel.get(modelKey)
    if (!modelRun || runUpdatedAfter(run, modelRun)) bySessionModel.set(modelKey, run)
  }
  return { bySession, bySessionModel }
}

function sessionModelKey(sessionId: string, modelId: string) {
  return `${sessionId}\u0000${modelId}`
}

function runUpdatedAfter(candidate: AgentRun, current: AgentRun) {
  const updatedAtOrder = compareTimestamp(candidate.updated_at, current.updated_at)
  if (updatedAtOrder !== 0) return updatedAtOrder > 0
  const queuedAtOrder = compareTimestamp(candidate.queued_at, current.queued_at)
  if (queuedAtOrder !== 0) return queuedAtOrder > 0
  return candidate.id.localeCompare(current.id) > 0
}

function compareTimestamp(left: string, right: string) {
  const leftTime = Date.parse(left)
  const rightTime = Date.parse(right)
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime)) return leftTime - rightTime
  if (Number.isFinite(leftTime)) return 1
  if (Number.isFinite(rightTime)) return -1
  return left.localeCompare(right)
}

export function agentRunInteractionBlocked(
  activeRunId: string | undefined,
  selectedRun: AgentRun | undefined,
  runtimeStatus: AgentRuntimeStatus | undefined,
) {
  if (!activeRunId) return false
  if (!selectedRun || selectedRun.id !== activeRunId || !isAgentRunActive(selectedRun.status)) return true
  return !runtimeStatus?.workers?.some((worker) => worker.state === 'running'
    && worker.run_id === selectedRun.id && worker.generation === selectedRun.generation)
}

export function selectionAfterSessionRemoval(
  sessions: AgentWorkspaceSession[],
  removedSessionId: string,
) {
  const removedIndex = sessions.findIndex((session) => session.id === removedSessionId)
  if (removedIndex < 0) return sessions[0]?.id
  return sessions[removedIndex + 1]?.id ?? sessions[removedIndex - 1]?.id
}

function projectMessageParts(
  parts: AgentMessagePart[],
  streaming: boolean,
  finalizedParts: ReadonlySet<string>,
  run: AgentRun | undefined,
  events: AgentRunEvent[],
  sessionID: string,
  toolDetails: AgentToolDetailCache,
  desktopResults: DesktopBatchResults | undefined,
): AgentWorkspaceMessage['parts'] {
  const projectedParts = parts.map(part => part.kind === 'task_result' ? desktopTaskResultPart(part) : part)
  const results = new Map(projectedParts
    .filter((part): part is Extract<AgentMessagePart, { kind: 'tool_result' }> => part.kind === 'tool_result')
    .map((part) => [part.tool_result.tool_call_id, part]))
  const calls = new Set(parts.flatMap(part => part.kind === 'tool_call' ? [part.tool_call.tool_call_id] : []))
  const failedAttemptEnds = new Map<string, string>()
  for (const part of parts) {
    if (part.response_failure) failedAttemptEnds.set(part.response_failure.attempt_id, part.id)
  }
  return projectedParts.flatMap((part): AgentWorkspaceMessagePart[] => {
    if (part.kind === 'tool_result') {
      if (calls.has(part.tool_result.tool_call_id)) return []
      if (results.get(part.tool_result.tool_call_id) !== part) return []
      const result = completedDesktopBatchResult(part, desktopResults)
      const batch = readDesktopBatchContent(result.tool_result.tool_name, result.tool_result.content)
      // 时间线可能从工具结果开始；缺少上一页调用参数不应隐藏已完成结果或图片。
      return [{ id: part.id, kind: 'tool', tool_call_id: part.tool_result.tool_call_id, name: canonicalizeMcpFileToolName(part.tool_result.tool_name),
        status: toolResultStatus(result.tool_result, batch?.state === 'running'),
        images: projectAgentToolImages(sessionID, result),
        desktop_batch: batch,
        command_environments: toolDetails.commandEnvironments(result),
        web_search: toolDetails.webSearch(result), local_file: toolDetails.localFile(result),
        runtime_wait: readRuntimeWait(undefined, result.tool_result),
        detail: toolDetails.detail(undefined, result),
      }]
    }
    const failure = part.response_failure
    const projected: AgentWorkspaceMessagePart = part.kind === 'text'
      ? { id: part.id, kind: 'text', text: part.text }
      : part.kind === 'reasoning' ? {
        id: part.id,
        kind: 'reasoning' as const,
        text: part.text,
        streaming: streaming && !failure && !finalizedParts.has(messagePartKey(part.message_id, part.id)),
      } : projectToolPart(part, failure ? undefined : results.get(part.tool_call.tool_call_id), run, events, sessionID, toolDetails, desktopResults)
    return failure?.error_message && failedAttemptEnds.get(failure.attempt_id) === part.id
      ? [projected, { id: `response-failure:${failure.attempt_id}`, kind: 'response_failure', failure, after_part_sequence: part.sequence }]
      : [projected]
  })
}

function messagePartKey(messageId: string, partId: string) {
  return `${messageId}\u0000${partId}`
}

function toolResultStatus(result: Extract<AgentMessagePart, { kind: 'tool_result' }>['tool_result'], running: boolean) {
  if (running) return 'running'
  if (isInterruptedAgentToolResult(result.is_error, result.content)) return 'interrupted'
  return result.is_error ? 'failed' : 'completed'
}

function projectToolPart(
  call: Extract<AgentMessagePart, { kind: 'tool_call' }>,
  result: Extract<AgentMessagePart, { kind: 'tool_result' }> | undefined,
  run: AgentRun | undefined,
  events: AgentRunEvent[],
  sessionID: string,
  toolDetails: AgentToolDetailCache,
  desktopResults: DesktopBatchResults | undefined,
): AgentWorkspaceToolPart {
  if (result) result = completedDesktopBatchResult(result, desktopResults)
  const toolEvents = events.filter((event) => (
    !call.response_failure && 'tool' in event.payload && event.payload.tool.tool_call_id === call.tool_call.tool_call_id
  ))
  const terminalEvent = [...toolEvents].reverse().find((event) => event.kind === 'tool_completed' || event.kind === 'tool_failed')
  const duration = terminalEvent && 'tool' in terminalEvent.payload ? terminalEvent.payload.tool.duration_ms : undefined
  const phaseEvent = [...toolEvents].reverse().find((event) => event.kind === 'tool_progress')
  const batch = result && readDesktopBatchContent(result.tool_result.tool_name, result.tool_result.content)
  let status: AgentWorkspaceToolPart['status']
  if (call.response_failure) status = 'failed'
  else if (result) status = toolResultStatus(result.tool_result, batch?.state === 'running')
  else if (terminalEvent?.kind === 'tool_failed' && terminalEvent.payload.tool.error_code === agentToolInterruptedCode) status = 'interrupted'
  else if (run?.status === 'waiting_approval') status = 'waiting_approval'
  else if (run && ['queued', 'starting', 'running'].includes(run.status)) status = 'running'
  else status = run?.status === 'failed' ? 'failed' : 'interrupted'
  return {
    id: call.id,
    tool_call_id: call.tool_call.tool_call_id,
    kind: 'tool',
    name: canonicalizeMcpFileToolName(call.tool_call.tool_name),
    status,
    phase: (status === 'running' || status === 'waiting_approval') && phaseEvent?.kind === 'tool_progress' ? phaseEvent.payload.tool.phase : undefined,
    duration_ms: duration,
    runtime_wait: (() => {
      const value = readRuntimeWait(call.tool_call, result?.tool_result)
      if (!value) return undefined
      const started = toolEvents.find(event => event.kind === 'tool_progress' && event.payload.tool.phase === 'waiting')
        ?? toolEvents.find(event => event.kind === 'tool_started')
      return { ...value, startedAt: started?.created_at }
    })(),
    ...(result ? { images: projectAgentToolImages(sessionID, result), desktop_batch: batch, web_search: toolDetails.webSearch(result),
      local_file: toolDetails.localFile(result), command_environments: toolDetails.commandEnvironments(result) } : {}),
    detail: toolDetails.detail(call, result),
  }
}

export function runStatus(run: AgentRun | undefined): AgentWorkspaceRunStatus {
  return run?.status ?? 'idle'
}
