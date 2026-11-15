import assert from 'node:assert/strict'
import test from 'node:test'
import type {
  AgentConversationPage,
  AgentMcpPolicy,
  AgentMessagePage,
  AgentQueueState,
  AgentQueuedTurn,
  AgentQueuedTurnPage,
  AgentRun,
  AgentRunEventPage,
  AgentSession,
  AgentSessionGroup,
  AgentSessionContext,
  AgentSessionPage,
  AgentSessionUsage,
} from '#entities/agent'
import type { AgentRuntimeCommandResult, AgentRuntimeStatus } from '#common/contracts'
import type {
  AgentMessageListOptions,
  AgentCreateRunInput,
  AgentRunEventListOptions,
  AgentSessionListOptions,
  AgentWorkspaceGateway,
} from '../api/agentRuntimeGateway.ts'
import {
  agentDeltaEventFixture,
  agentFixtureTime,
  agentMessageFixture,
  agentTextPartFixture,
  agentRunFixture,
  agentSessionFixture,
  agentStatusEventFixture,
} from '../model/agentRuntimeTestFixtures.ts'
import {
  AgentWorkspaceController,
  AgentWorkspaceControllerError,
} from './AgentWorkspaceController.ts'
import { decodeAgentRunEventPage } from '../model/agentRuntimeProtocol.ts'
import type { AgentWorkspaceObserver } from '../api/agentSubscription.ts'

test('导航正文绑定当前会话，并在取消、切换和关闭后拒绝迟到结果', async (context) => {
  for (const action of ['navigate', 'cancel', 'switch', 'close']) await context.test(action, async () => {
    const gateway = new FakeGateway()
    gateway.timelineSupported = true
    gateway.navigationSupported = true
    const controller = new AgentWorkspaceController({ gateway, socketFactory: () => new FakeSocket() as unknown as WebSocket })
    try {
      controller.start()
      await settle()
      controller.updateDraft('ags-session', '保留草稿')
      const pending = deferred<AgentMessagePage>()
      let signal: AbortSignal | undefined
      gateway.messagesImpl = async (sessionId, options) => {
        assert.equal(sessionId, 'ags-session')
        assert.equal(options.anchorMessageId, 'question')
        assert.equal(options.view, 'timeline')
        signal = options.signal
        return pending.promise
      }
      const before = controller.getSnapshot().messages['ags-session']
      const operation = controller.navigateMessage('ags-session', 'question', 'navigation-request')
      const result = action === 'navigate' ? operation : assert.rejects(operation, { name: 'AbortError' })
      if (action === 'cancel') controller.cancelNavigation()
      if (action === 'switch') controller.selectSession(undefined)
      if (action === 'close') controller.close()
      pending.resolve({ items: [agentMessageFixture({ id: 'question', role: 'user', sequence: 1 })], has_older: false, has_newer: true })
      await result
      const state = controller.getSnapshot()
      if (action === 'navigate') {
        assert.equal(state.messages['ags-session']?.[0]?.id, 'question')
        assert.equal(state.navigation_target?.request_id, 'navigation-request')
        assert.equal(controller.viewingHistory('ags-session'), true)
      } else {
        assert.equal(signal?.aborted, true)
        assert.equal(state.messages['ags-session'], before)
        assert.equal(state.navigation_target, undefined)
      }
      assert.equal(state.drafts['ags-session']?.text, '保留草稿')
    } finally { controller.close() }
  })
})

test('独立展示导航取消后不发布旧缓存中的提问定位，也不改变草稿和任务状态', async () => {
  const gateway = new FakeGateway()
  gateway.conversationSupported = true
  const page: AgentConversationPage = { items: [{ message: agentMessageFixture({ id: 'question', role: 'user', status: 'completed', sequence: 1 }),
    content: { version: 1, scope: 'full', has_process: false } }], has_older: false, has_newer: false }
  const pending = deferred<AgentConversationPage>()
  gateway.conversation = async (_id, options) => options?.anchorMessageId ? pending.promise : page
  gateway.messageProcess = async () => ({ items: [], has_older: false, has_newer: false })
  const controller = new AgentWorkspaceController({ gateway, socketFactory: () => new FakeSocket() as unknown as WebSocket })
  try {
    controller.start()
    await settle()
    controller.updateDraft('ags-session', '保留草稿')
    const navigation = controller.navigateMessage('ags-session', 'question', 'stale-request')
    const rejected = assert.rejects(navigation, { name: 'AbortError' })
    controller.cancelNavigation()
    pending.resolve(page)
    await rejected
    assert.equal(controller.getSnapshot().navigation_target, undefined)
    assert.equal(controller.getSnapshot().drafts['ags-session']!.text, '保留草稿')
  } finally { controller.close() }
})

test('运行中的会话重载仍读取展示首屏，不能只靠运行事件恢复正文', async () => {
  const gateway = new FakeGateway()
  gateway.conversationSupported = true
  const user = agentMessageFixture({ id: 'agm-user', role: 'user', status: 'completed', sequence: 1,
    parts: [agentTextPartFixture({ id: 'user-text', message_id: 'agm-user', text: '恢复时必须保留的提问' })] })
  const page: AgentConversationPage = { items: [{ message: user, content: { version: 1, scope: 'full', has_process: false } }], has_older: true, has_newer: false }
  let reads = 0
  gateway.conversation = async () => { reads++; return page }
  gateway.messageProcess = async () => ({ items: [], has_older: false, has_newer: false })
  gateway.subscribeWorkspace = observer => {
    observer.event({ type: 'snapshot', revision: 0, sessions: [agentSessionFixture()], active_runs: [agentRunFixture()] })
    return { close: () => undefined }
  }
  const controller = new AgentWorkspaceController({ gateway })
  try {
    controller.start()
    await settle()
    assert.ok(reads > 0)
    assert.equal(controller.conversation.window('ags-session')?.items[0]?.message.id, user.id)
    const before = reads
    await controller.reload()
    assert.equal(reads, before + 1)
    assert.equal(controller.getSnapshot().runs['agr-run']?.status, 'running')
  } finally { controller.close() }
})

test('其他窗口删除会话会清理展示缓存并取消在途过程读取', async () => {
  const gateway = new FakeGateway()
  gateway.conversationSupported = true
  const page: AgentConversationPage = { items: [{ message: agentMessageFixture({ status: 'completed' }),
    content: { version: 1, scope: 'final_answer', run_id: 'agr-run', generation: 1, run_revision: 2,
      response_id: 'final', stop_reason: 'stop', has_process: true } }], has_older: false, has_newer: false }
  gateway.conversation = async () => page
  const pending = deferred<AgentConversationPage>()
  let signal: AbortSignal | undefined, observer!: AgentWorkspaceObserver
  gateway.messageProcess = async (_session, _message, options) => { signal = options?.signal; return pending.promise }
  gateway.subscribeWorkspace = value => {
    observer = value
    observer.event({ type: 'snapshot', revision: 0, sessions: [agentSessionFixture()], active_runs: [] })
    return { close: () => undefined }
  }
  const controller = new AgentWorkspaceController({ gateway })
  try {
    controller.start()
    await settle()
    const reading = controller.conversation.loadProcess('ags-session', 'agm-assistant')
    observer.event({ type: 'removed', revision: 1, entity: 'session', id: 'ags-session' })
    assert.equal(signal?.aborted, true)
    assert.equal(controller.conversation.window('ags-session'), undefined)
    pending.resolve({ ...page, items: page.items.map(item => ({ ...item, content: { ...item.content, scope: 'process' } })) })
    await reading
    assert.equal(controller.conversation.process('agm-assistant'), undefined)
  } finally { controller.close() }
})

test('时间线首屏和历史空页保留准确边界，不重复请求已到头的内容', async () => {
  const gateway = new FakeGateway()
  gateway.timelineSupported = true
  let reads = 0
  gateway.messagesImpl = async (_id, options) => {
    reads++
    assert.equal(options.limit, 100)
    return { items: [agentMessageFixture({ parts: [agentTextPartFixture()] })], has_older: false }
  }
  const controller = new AgentWorkspaceController({ gateway, socketFactory: () => new FakeSocket() as unknown as WebSocket })
  try {
    controller.start()
    await settle()
    assert.equal(controller.canLoadOlder('ags-session'), false)
    const before = reads
    await controller.loadHistory('ags-session')
    assert.equal(reads, before)
    assert.equal(controller.viewingHistory('ags-session'), false)
  } finally { controller.close() }
})

test('历史窗口仍含最新片段时，空后续页也会恢复实时跟随', async () => {
  const gateway = new FakeGateway()
  gateway.timelineSupported = true
  const page = (sequence: number) => ({ items: [agentMessageFixture({ parts: [agentTextPartFixture({
    id: `part-${sequence}`, sequence,
  })] })], has_older: true, has_newer: false })
  gateway.messagesImpl = async (_id, options) => options.direction === 'after'
    ? { items: [], has_newer: false } : page(options.direction === 'before' ? 1 : 2)
  const controller = new AgentWorkspaceController({ gateway, socketFactory: () => new FakeSocket() as unknown as WebSocket })
  try {
    controller.start()
    await settle()
    await controller.loadHistory('ags-session')
    assert.equal(controller.viewingHistory('ags-session'), true)
    const before = controller.getSnapshot().messages['ags-session']
    await controller.loadHistory('ags-session', 'after')
    assert.equal(controller.viewingHistory('ags-session'), false)
    assert.deepEqual(controller.getSnapshot().messages['ags-session'], before)
  } finally { controller.close() }
})

test('历史片段不被实时事件挤出，返回最新后继续跟随且迟到页不能覆盖会话切换', async () => {
  const gateway = new FakeGateway()
  gateway.timelineSupported = true
  let observer!: AgentWorkspaceObserver
  gateway.subscribeWorkspace = value => { observer = value; return { close: () => undefined } }
  let latestSequence = 200
  const page = (start: number) => ({ items: [agentMessageFixture({ parts: Array.from({ length: 100 }, (_, i) =>
    agentTextPartFixture({ id: `part-${start + i}`, sequence: start + i })) })], has_older: start > 1 })
  gateway.messagesImpl = async (_id, options) => options.direction === 'before' ? page(1) : page(latestSequence)
  const controller = new AgentWorkspaceController({ gateway })
  try {
    controller.start()
    await settle()
    observer.event({ type: 'snapshot', revision: 1, sessions: [agentSessionFixture()], active_runs: [] })
    await settle()
    await controller.loadHistory('ags-session')
    assert.equal(controller.viewingHistory('ags-session'), true)
    const previous = controller.getSnapshot().messages['ags-session']
    latestSequence = 300
    observer.event({ type: 'upsert', revision: 2, session: agentSessionFixture({ revision: 2 }) })
    await settle()
    assert.equal(controller.getSnapshot().messages['ags-session'], previous)
    await controller.loadLatest('ags-session')
    assert.equal(controller.viewingHistory('ags-session'), false)
    assert.equal(controller.getSnapshot().messages['ags-session']?.[0]?.parts[0]?.sequence, 300)
    let finish!: (value: AgentMessagePage) => void
    gateway.messagesImpl = async () => new Promise(resolve => { finish = resolve })
    const pending = controller.loadHistory('ags-session')
    controller.selectSession(undefined)
    finish(page(1))
    await pending
    assert.equal(controller.getSnapshot().selected_session_id, undefined)
    assert.equal(controller.viewingHistory('ags-session'), false)
    assert.equal(controller.getSnapshot().messages['ags-session']?.[0]?.parts[0]?.sequence, 300)
  } finally { controller.close() }
})

test('旧订阅迟到的关闭事件不能使重新打开的工作区进入重连', async () => {
  const gateway: AgentWorkspaceGateway = new FakeGateway()
  const observers: AgentWorkspaceObserver[] = []
  gateway.subscribeWorkspace = observer => {
    observers.push(observer)
    return { close: () => undefined }
  }
  const controller = new AgentWorkspaceController({ gateway })
  try {
    controller.start()
    await settle()
    controller.close()
    controller.start()
    await settle()
    observers[1]!.event({ type: 'snapshot', revision: 0, sessions: [agentSessionFixture()], active_runs: [] })
    const current = controller.getSnapshot()
    observers[0]!.close()
    assert.equal(controller.getSnapshot(), current)
    assert.equal(controller.getSnapshot().snapshot_complete, true)
  } finally { controller.close() }
})

test('订阅同步交付无效事件时仍能关闭最终返回的订阅句柄', async () => {
  const gateway: AgentWorkspaceGateway = new FakeGateway()
  let closed = 0
  gateway.subscribeWorkspace = observer => {
    observer.event({ type: 'invalid' })
    return { close: () => { closed++; observer.close() } }
  }
  const controller = new AgentWorkspaceController({ gateway })
  try {
    controller.start()
    assert.equal(closed, 1)
    await settle()
  } finally { controller.close() }
})

test('Run 持久化后清空对应草稿，Runtime 启动拒绝不恢复已提交内容', async () => {
  const rejectedGateway = new FakeGateway()
  rejectedGateway.startResult = commandResult(false, 'AGENT_RUNTIME_START_REJECTED')
  rejectedGateway.stopRunImpl = async (_id, expectedRevision) => (
    agentRunFixture({ status: 'cancelled', revision: expectedRevision + 1 })
  )
  const rejected = new AgentWorkspaceController({ gateway: rejectedGateway })
  const session = await rejected.createSession(sessionInput())
  rejected.updateDraft(session.id, '保留的请求')

  await rejected.startRun(session.id, '保留的请求')
  assert.equal(rejected.getSnapshot().drafts[session.id], undefined)
  assert.notEqual(rejected.getSnapshot().runs['agr-run']?.status, 'cancelled')
  assert.deepEqual(rejectedGateway.stopRequests, [])
  assert.deepEqual(rejectedGateway.stopped, [])

  const acceptedGateway = new FakeGateway()
  const accepted = new AgentWorkspaceController({ gateway: acceptedGateway })
  const acceptedSession = await accepted.createSession(sessionInput())
  accepted.updateDraft(acceptedSession.id, '正常请求')
  await accepted.startRun(acceptedSession.id, '正常请求')
  assert.equal(accepted.getSnapshot().drafts[acceptedSession.id], undefined)
  assert.deepEqual(acceptedGateway.started, [{ run_id: 'agr-run', generation: 1 }])
})

test('Run 创建失败时保留尚未持久化的草稿', async () => {
  const gateway = new FakeGateway()
  gateway.createRunImpl = async () => {
    throw new AgentWorkspaceControllerError('AGENT_RUN_CREATE_FAILED')
  }
  const controller = new AgentWorkspaceController({ gateway })
  const session = await controller.createSession(sessionInput())
  controller.updateDraft(session.id, '尚未提交的请求')

  await assert.rejects(
    controller.startRun(session.id, '尚未提交的请求'),
    /AGENT_RUN_CREATE_FAILED/,
  )

  assert.equal(controller.getSnapshot().drafts[session.id]?.text, '尚未提交的请求')
  assert.deepEqual(gateway.started, [])
})

test('新会话草稿持久化后显式选择创建的会话', async () => {
  const controller = new AgentWorkspaceController({ gateway: new FakeGateway() })
  controller.selectSession(undefined)

  const session = await controller.createSession(sessionInput())

  assert.equal(controller.getSnapshot().selected_session_id, session.id)
  assert.equal(controller.getSnapshot().new_session_selected, false)
})

test('创建会话在途时的新选择优先于迟到回执，实体仍合入列表', async (context) => {
  for (const target of ['ags-session', undefined]) await context.test(target ?? 'new-draft', async () => {
    const gateway = new FakeGateway()
    const controller = new AgentWorkspaceController({ gateway })
    await controller.createSession(sessionInput())
    const pending = deferred<AgentSession>()
    gateway.createSession = async () => pending.promise
    const creating = controller.createSession({ ...sessionInput(), title: '创建中的会话' })
    controller.selectSession(target)
    const selection = controller.getSnapshot()
    const created = agentSessionFixture({ id: 'ags-created', title: '创建中的会话' })
    pending.resolve(created)
    assert.equal(await creating, created)
    assert.equal(controller.getSnapshot().selected_session_id, target)
    assert.equal(controller.getSnapshot().new_session_selected, target === undefined)
    assert.equal(controller.getSnapshot().selection_intent_revision, selection.selection_intent_revision)
    assert.ok(controller.getSnapshot().sessions.some(({ id }) => id === created.id))
    controller.close()
  })
})

test('会话创建按选择代次互斥，不同代次可并发且都不抢占选择', async () => {
  const gateway = new FakeGateway()
  const first = deferred<AgentSession>()
  const second = deferred<AgentSession>()
  let calls = 0
  gateway.createSession = async () => {
    calls += 1
    return calls === 1 ? first.promise : second.promise
  }
  const controller = new AgentWorkspaceController({ gateway })
  controller.selectSession(undefined)

  const firstCreation = controller.createSession({ ...sessionInput(), title: '旧代会话' }, 10, false)
  const secondCreation = controller.createSession({ ...sessionInput(), title: '新代会话' }, 11, false)
  assert.equal(calls, 2)
  await assert.rejects(
    controller.createSession({ ...sessionInput(), title: '同代重复会话' }, 11, false),
    (error: unknown) => error instanceof AgentWorkspaceControllerError
      && error.code === 'AGENT_MUTATION_IN_PROGRESS',
  )

  const firstSession = agentSessionFixture({ id: 'ags-created-old', title: '旧代会话' })
  const secondSession = agentSessionFixture({ id: 'ags-created-new', title: '新代会话' })
  second.resolve(secondSession)
  first.resolve(firstSession)
  assert.deepEqual(await Promise.all([firstCreation, secondCreation]), [firstSession, secondSession])
  assert.equal(controller.getSnapshot().selected_session_id, undefined)
  assert.ok(controller.getSnapshot().sessions.some(({ id }) => id === firstSession.id))
  assert.ok(controller.getSnapshot().sessions.some(({ id }) => id === secondSession.id))
  controller.close()
})

test('等待前捕获的选择版本阻止后续创建覆盖用户的新选择', async () => {
  const gateway = new FakeGateway()
  const controller = new AgentWorkspaceController({ gateway })
  const selectionIntent = controller.getSnapshot().selection_intent_revision
  controller.selectSession(undefined)
  const selected = controller.getSnapshot()
  const created = await controller.createSession(sessionInput(), selectionIntent)
  assert.equal(controller.getSnapshot().selected_session_id, selected.selected_session_id)
  assert.equal(controller.getSnapshot().selection_intent_revision, selected.selection_intent_revision)
  assert.ok(controller.getSnapshot().sessions.some(({ id }) => id === created.id))
  controller.close()
})

test('已移除会话的迟到选择不会取消当前会话水合或触发无效请求', async () => {
  const gateway = new FakeGateway()
  const controller = startedController(gateway)
  await waitFor(() => controller.getSnapshot().selected_session_id === 'ags-session')
  const messageRequests = gateway.messageSignals.length
  const contextRequests = gateway.contextCalls
  const usageRequests = gateway.usageCalls

  controller.selectSession('ags-removed')

  assert.equal(controller.getSnapshot().selected_session_id, 'ags-session')
  assert.equal(gateway.messageSignals.length, messageRequests)
  assert.equal(gateway.contextCalls, contextRequests)
  assert.equal(gateway.usageCalls, usageRequests)
  controller.close()
})

test('迟到的更新响应不会覆盖 WebSocket 已接收的更高会话 revision', async () => {
  const gateway = new FakeGateway()
  const pending = deferred<AgentSession>()
  gateway.updateSession = async () => await pending.promise
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })
  controller.start()
  await waitFor(() => controller.getSnapshot().selected_session_id === 'ags-session')
  socket.open()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [],
  })
  const update = controller.updateSession('ags-session', {
    ...sessionInput(), archived: false, expected_revision: 1,
  })
  socket.message({
    type: 'upsert', revision: 1,
    session: agentSessionFixture({ title: '较新的会话', revision: 3 }),
  })
  pending.resolve(agentSessionFixture({ title: '迟到的响应', revision: 2 }))
  await update

  assert.equal(controller.getSnapshot().sessions[0]?.revision, 3)
  assert.equal(controller.getSnapshot().sessions[0]?.title, '较新的会话')
  controller.close()
})

test('重连快照已移除的会话不会被迟到 SSH 恢复结果重新插入', async (context) => {
  const { controller, socket } = await startControllerWithQueue(new FakeGateway(), [])
  context.after(() => controller.close())
  const other = agentSessionFixture({ id: 'ags-other' })
  socket.message({ type: 'snapshot', revision: 1, sessions: [agentSessionFixture(), other], active_runs: [] })
  controller.selectSession(other.id)
  controller.updateDraft(other.id, '当前聊天的草稿')
  socket.message({ type: 'snapshot', revision: 2, sessions: [other], active_runs: [] })

  controller.acceptRecoveredResourceSession(agentSessionFixture({ title: '迟到的恢复结果', revision: 2 }))

  assert.deepEqual(controller.getSnapshot().sessions.map(({ id }) => id), [other.id])
  assert.equal(controller.getSnapshot().selected_session_id, other.id)
  assert.equal(controller.getSnapshot().drafts[other.id]?.text, '当前聊天的草稿')
})

test('资源绑定 revision 冲突恢复可单独刷新权威会话', async () => {
  const gateway = new FakeGateway()
  gateway.sessionImpl = async (id) => {
    assert.equal(id, 'ags-session')
    return agentSessionFixture({ title: '权威会话', revision: 7 })
  }
  const controller = startedController(gateway)
  await waitFor(() => controller.getSnapshot().selected_session_id === 'ags-session')

  const refreshed = await controller.reloadSession('ags-session')

  assert.equal(refreshed?.revision, 7)
  assert.equal(controller.getSnapshot().sessions[0]?.title, '权威会话')
  controller.close()
})

test('Runtime Bridge 抛错时保留已持久化 Run 并重新唤醒', async () => {
  const gateway = new FakeGateway()
  gateway.startResult = Promise.reject(new Error('AGENT_RUNTIME_BRIDGE_UNAVAILABLE'))
  gateway.stopRunImpl = async (_id, expectedRevision) => (
    agentRunFixture({ status: 'cancelled', revision: expectedRevision + 1 })
  )
  const controller = new AgentWorkspaceController({ gateway })
  const session = await controller.createSession(sessionInput())

  await controller.startRun(session.id, '执行任务')

  assert.equal(controller.getSnapshot().runs['agr-run']?.status === 'cancelled', false)
  assert.deepEqual(gateway.stopRequests, [])
})

test('Runtime 启动收尾不会覆盖在途输入的新 steer 草稿', async () => {
  const gateway = new FakeGateway()
  const startResult = deferred<AgentRuntimeCommandResult>()
  gateway.startResult = startResult.promise
  const controller = new AgentWorkspaceController({ gateway })
  const session = await controller.createSession(sessionInput())
  controller.updateDraft(session.id, '初始请求')

  const starting = controller.startRun(session.id, '初始请求')
  await waitFor(() => gateway.started.length === 1)
  controller.updateDraft(session.id, '运行中追加的要求')
  startResult.resolve(commandResult(true))
  await starting

  assert.equal(controller.getSnapshot().drafts[session.id]?.text, '运行中追加的要求')
})

test('手工整理只随下一次 Run 提交且 Core 受理后清除', async () => {
  const rejectedGateway = new FakeGateway()
  rejectedGateway.startResult = commandResult(false, 'AGENT_RUNTIME_START_REJECTED')
  rejectedGateway.stopRunImpl = async (_id, expectedRevision) => (
    agentRunFixture({ status: 'cancelled', revision: expectedRevision + 1 })
  )
  const rejected = startedController(rejectedGateway)
  await waitFor(() => rejected.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
  rejected.setContextCompressionPending('ags-session', true)

  await rejected.startRun('ags-session', '整理后回答')
  assert.equal(rejectedGateway.createRunRequests[0]?.force_context_compression, true)
  assert.equal(rejected.getSnapshot().session_contexts['ags-session']?.compression_pending, false)
  rejected.close()

  const acceptedGateway = new FakeGateway()
  const accepted = startedController(acceptedGateway)
  await waitFor(() => accepted.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
  accepted.setContextCompressionPending('ags-session', true)
  await accepted.startRun('ags-session', '整理后回答')

  assert.equal(acceptedGateway.createRunRequests[0]?.force_context_compression, true)
  assert.equal(accepted.getSnapshot().session_contexts['ags-session']?.compression_pending, false)
  accepted.close()
})

test('上下文读取失败只降级检查器并支持独立重试', async () => {
  const gateway = new FakeGateway()
  gateway.contextImpl = async () => {
    throw Object.assign(new Error('temporary'), { code: 'NETWORK_ERROR' })
  }
  const controller = startedController(gateway)
  await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'error')

  assert.notEqual(controller.getSnapshot().phase, 'degraded')
  assert.equal(controller.getSnapshot().session_contexts['ags-session']?.error_code, 'NETWORK_ERROR')

  gateway.contextImpl = async () => contextFixture()
  await controller.reloadContext('ags-session')
  assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.estimated_tokens, 24_000)
  controller.close()
})

test('Token 统计独立失败并在手工重试时保留旧快照', async () => {
  const gateway = new FakeGateway()
  const controller = startedController(gateway)
  await waitFor(() => controller.getSnapshot().session_usages['ags-session']?.phase === 'ready')
  const previous = controller.getSnapshot().session_usages['ags-session']?.value
  gateway.usageImpl = async () => {
    throw Object.assign(new Error('temporary'), { code: 'NETWORK_ERROR' })
  }

  await controller.reloadUsage('ags-session')

  const usage = controller.getSnapshot().session_usages['ags-session']
  assert.equal(usage?.phase, 'error')
  assert.equal(usage?.value, previous)
  assert.equal(usage?.error_code, 'NETWORK_ERROR')
  assert.notEqual(controller.getSnapshot().phase, 'degraded')
  controller.close()
})

test('缺少 Preload Runtime Bridge 时工作区仍可加载', async () => {
  const gateway = new FakeGateway()
  gateway.runtimeStatus = () => { throw new Error('AGENT_RUNTIME_BRIDGE_UNAVAILABLE') }
  gateway.onRuntimeStatus = () => { throw new Error('AGENT_RUNTIME_BRIDGE_UNAVAILABLE') }
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => new FakeSocket() as unknown as WebSocket,
  })

  assert.doesNotThrow(() => controller.start())
  await settle()

  assert.notEqual(controller.getSnapshot().phase, 'degraded')
  controller.close()
})

test('WebSocket 只有接收权威快照后才完成对账', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })

  controller.start()
  socket.open()
  await settle()
  assert.equal(controller.getSnapshot().phase, 'loading')
  assert.equal(controller.getSnapshot().snapshot_complete, false)

  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [],
  })
  assert.equal(controller.getSnapshot().phase, 'ready')
  assert.equal(controller.getSnapshot().snapshot_complete, true)
  assert.equal(controller.getSnapshot().error_code, undefined)
  controller.close()
})

test('连续文本 delta 只在刷新窗口或后续权威事件到达时通知视图', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const timers: Array<{ id: number; callback: () => void; delay: number }> = []
  const cleared: number[] = []
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
    setTimer: (callback, delay) => {
      const id = timers.length + 1
      timers.push({ id, callback, delay })
      return id as unknown as ReturnType<typeof setTimeout>
    },
    clearTimer: (timer) => cleared.push(timer as unknown as number),
  })
  controller.start()
  await waitFor(() => controller.getSnapshot().messages['ags-session']?.length === 1)
  socket.open()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
  })
  let notifications = 0
  const unsubscribe = controller.subscribe(() => { notifications += 1 })
  const first = agentDeltaEventFixture()
  socket.message({ type: 'upsert', revision: 1, run_event: first })
  socket.message({
    type: 'upsert', revision: 2,
    run_event: {
      ...first,
      id: 'age-delta-2',
      sequence: 2,
      payload: { message_delta: { ...first.payload.message_delta, delta: '好' } },
    },
  })

  assert.equal(notifications, 0)
  const part = controller.getSnapshot().messages['ags-session']?.[0]?.parts[0]
  assert.equal(
    part?.kind === 'text' ? part.text : '',
    '你好',
  )
  const streamTimer = timers.find(({ delay }) => delay === 64)
  assert.ok(streamTimer)

  socket.message({
    type: 'upsert', revision: 3,
    run: agentRunFixture({ event_sequence: 2, revision: 2 }),
  })
  assert.equal(notifications, 0)
  assert.ok(!cleared.includes(streamTimer.id))

  streamTimer.callback()
  assert.equal(notifications, 1)

  const third = {
    ...first,
    id: 'age-delta-3',
    sequence: 3,
    payload: { message_delta: { ...first.payload.message_delta, delta: '！' } },
  }
  socket.message({ type: 'upsert', revision: 4, run_event: third })
  const nextStreamTimer = timers.find(({ id }) => id !== streamTimer.id && !cleared.includes(id))
  assert.ok(nextStreamTimer)
  const notificationsBeforeTerminal = notifications
  socket.message({
    type: 'upsert', revision: 5,
    run: agentRunFixture({ event_sequence: 3, status: 'completed', revision: 3 }),
  })
  assert.ok(notifications > notificationsBeforeTerminal)
  assert.ok(cleared.includes(nextStreamTimer.id))
  unsubscribe()
  controller.close()
})

test('实时与 HTTP 回查的 steer_applied 推进游标且不会重复插入用户消息', async () => {
  for (const mode of ['live', 'history'] as const) {
    const gateway = new FakeGateway()
    const socket = new FakeSocket()
    const user = agentMessageFixture({ id: 'agm-steer', role: 'user', sequence: 3, status: 'completed' })
    const items = [agentMessageFixture(), user]
    gateway.messagesImpl = async () => ({ items })
    const received = {
      ...agentStatusEventFixture(), kind: 'steer',
      payload: { steer: { client_request_id: 'request-steer', message_id: user.id, part_id: 'agp-steer' } },
    }
    const applied = {
      ...agentStatusEventFixture({ id: 'age-applied', sequence: 2 }), kind: 'steer_applied',
      payload: { steer_applied: { message_id: user.id, part_id: 'agp-steer' } },
    }
    gateway.runImpl = async () => agentRunFixture({ event_sequence: 2, revision: 2 })
    gateway.runEvents = async () => decodeAgentRunEventPage({ items: [received, applied] })
    const controller = new AgentWorkspaceController({ gateway, socketFactory: () => socket as unknown as WebSocket })
    controller.start()
    try {
      await waitFor(() => controller.getSnapshot().messages['ags-session']?.length === 2)
      socket.open()
      socket.message({
        type: 'snapshot', revision: 0, sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
      })
      if (mode === 'live') {
        socket.message({ type: 'upsert', revision: 1, run_event: received })
        socket.message({ type: 'upsert', revision: 2, run_event: applied })
      } else {
        socket.message({ type: 'upsert', revision: 1, run: agentRunFixture({ event_sequence: 2, revision: 2 }) })
      }
      await waitFor(() => controller.getSnapshot().run_event_sequences['agr-run'] === 2)
      assert.equal(controller.getSnapshot().phase, 'ready', mode)
      assert.equal(socket.closed, false, mode)
      assert.deepEqual(controller.getSnapshot().messages['ags-session']?.map(({ id }) => id), items.map(({ id }) => id), mode)
      assert.deepEqual(controller.getSnapshot().run_events['agr-run']?.map(({ kind }) => kind), ['steer', 'steer_applied'], mode)
    } finally {
      controller.close()
    }
  }
})

test('重试事件补拉的消息页领先于 Run 时保留终态原文，不回退为流式回复', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({ gateway, socketFactory: () => socket as unknown as WebSocket })
  const retry = {
    retry_id: 'retry-history', assistant_message_id: 'agm-assistant', purpose: 'response',
    after_part_sequence: 0, status: 'waiting', attempt: 0, max_retries: 3, delay_ms: 1_000,
    error_message: '503 upstream failure\n请稍后重试',
  }
  const waiting = { ...agentStatusEventFixture(), kind: 'retry', payload: { retry } }
  const failed = { ...waiting, id: 'retry-failed', sequence: 2,
    payload: { retry: { ...retry, status: 'failed', duration_ms: 500 } } }
  controller.start()
  try {
    await waitFor(() => controller.getSnapshot().messages['ags-session']?.length === 1)
    socket.open()
    socket.message({ type: 'snapshot', revision: 0, sessions: [agentSessionFixture()], active_runs: [agentRunFixture()] })
    await settle()
    gateway.runImpl = async () => agentRunFixture({ revision: 2, event_sequence: 1 })
    gateway.runEvents = async () => decodeAgentRunEventPage({ items: [waiting, failed] })
    gateway.messagesImpl = async () => ({ items: [agentMessageFixture({
      status: 'failed', revision: 2,
      turn_usage: { run_id: 'agr-run', usage: agentRunFixture().usage, error_message: retry.error_message },
      retries: [{ ...retry, purpose: 'response', status: 'failed', max_retries: 3, duration_ms: 500, created_at: agentFixtureTime }],
    })] })
    socket.message({ type: 'upsert', revision: 1, run_event: failed })
    await waitFor(() => controller.getSnapshot().run_event_sequences['agr-run'] === 2)
    const message = controller.getSnapshot().messages['ags-session']![0]!
    assert.equal(message.status, 'failed')
    assert.equal(message.turn_usage?.error_message, retry.error_message)
    assert.equal(message.retries?.length, 1)
    assert.equal(message.retries?.[0]?.status, 'failed')
    assert.equal(socket.closed, false)
  } finally {
    controller.close()
  }
})

test('默认流式定时器清理不会把控制器作为原生 clearTimeout 接收者', async () => {
  const originalClearTimeout = globalThis.clearTimeout
  const receivers: unknown[] = []
  globalThis.clearTimeout = function (this: unknown) {
    receivers.push(this)
  } as typeof clearTimeout
  let controller: AgentWorkspaceController | undefined
  try {
    const gateway = new FakeGateway()
    const socket = new FakeSocket()
    controller = new AgentWorkspaceController({
      gateway,
      socketFactory: () => socket as unknown as WebSocket,
      setTimer: () => 1 as unknown as ReturnType<typeof setTimeout>,
    })
    controller.start()
    await waitFor(() => controller?.getSnapshot().messages['ags-session']?.length === 1)
    socket.open()
    socket.message({
      type: 'snapshot', revision: 0,
      sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
    })
    const delta = agentDeltaEventFixture()
    socket.message({ type: 'upsert', revision: 1, run_event: delta })
    socket.message({
      type: 'upsert', revision: 2,
      run: agentRunFixture({ event_sequence: delta.sequence, status: 'completed', revision: 2 }),
    })

    assert.ok(receivers.length > 0)
    assert.ok(receivers.every((receiver) => receiver !== controller))
  } finally {
    controller?.close()
    globalThis.clearTimeout = originalClearTimeout
  }
})

test('权威快照后的成功重试会清除工作区降级状态', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })

  controller.start()
  socket.open()
  await settle()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
  })
  gateway.runImpl = async () => {
    throw Object.assign(new Error('temporary'), { code: 'NETWORK_ERROR' })
  }
  socket.message({
    type: 'upsert', revision: 1,
    run_event: agentStatusEventFixture({ sequence: 2 }),
  })
  await waitFor(() => controller.getSnapshot().phase === 'degraded')
  assert.equal(controller.getSnapshot().snapshot_complete, true)

  gateway.runImpl = async () => agentRunFixture()
  await controller.reload()
  assert.equal(controller.getSnapshot().phase, 'ready')
  assert.equal(controller.getSnapshot().error_code, undefined)
  controller.close()
})

test('重试期间收到新增量时不会用已失效水合误清除降级状态', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })

  controller.start()
  socket.open()
  await settle()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
  })
  gateway.runImpl = async () => {
    throw Object.assign(new Error('temporary'), { code: 'NETWORK_ERROR' })
  }
  socket.message({
    type: 'upsert', revision: 1,
    run_event: agentStatusEventFixture({ sequence: 2 }),
  })
  await waitFor(() => controller.getSnapshot().phase === 'degraded')

  const pendingRun = deferred<AgentRun>()
  let pendingRunRequested = false
  gateway.runImpl = async () => {
    pendingRunRequested = true
    return pendingRun.promise
  }
  const reload = controller.reload()
  await waitFor(() => pendingRunRequested)
  socket.message({
    type: 'upsert', revision: 2,
    session: agentSessionFixture({ revision: 2 }),
  })
  pendingRun.resolve(agentRunFixture())
  await reload

  assert.equal(controller.getSnapshot().phase, 'degraded')
  assert.equal(controller.getSnapshot().error_code, 'NETWORK_ERROR')
  controller.close()
})

test('steer 与 stop 使用当前 Run 的 ID、generation 和 revision', async () => {
  const gateway = new FakeGateway()
  const controller = new AgentWorkspaceController({ gateway })
  const session = await controller.createSession(sessionInput())
  await controller.startRun(session.id, '执行任务')

  await controller.steerActiveRun('补充约束')
  await controller.stopActiveRun()

  assert.deepEqual(gateway.steered, [{ run_id: 'agr-run', generation: 1, message: '补充约束' }])
  assert.deepEqual(gateway.stopped, [{ run_id: 'agr-run', generation: 1 }])
  assert.deepEqual(gateway.stopRequests, [{
    id: 'agr-run', expectedRevision: 1, expectedGeneration: 1,
  }])
})

test('停止期间 Core 已先进入终态时仍收口已发出的 Worker 取消请求', async () => {
  const gateway = new FakeGateway()
  gateway.stopRunImpl = async (_id, expectedRevision) => (
    agentRunFixture({ status: 'cancelled', revision: expectedRevision + 1 })
  )
  const controller = new AgentWorkspaceController({ gateway })
  const session = await controller.createSession(sessionInput())
  await controller.startRun(session.id, '执行任务')

  const stopped = await controller.stopActiveRun()

  assert.equal(stopped?.status, 'cancelled')
  assert.deepEqual(gateway.stopped, [{ run_id: 'agr-run', generation: 1 }])
})

test('Core 托管运行时的停止不调用 IPC，stopping 状态可以重试', async () => {
  const gateway = Object.assign(new FakeGateway(), { runtimeOwnedByHost: true })
  const controller = new AgentWorkspaceController({ gateway })
  const session = await controller.createSession(sessionInput())
  await controller.startRun(session.id, '执行任务')

  assert.equal((await controller.stopActiveRun())?.status, 'stopping')
  assert.equal((await controller.stopActiveRun())?.status, 'stopping')

  assert.deepEqual(gateway.stopped, [])
  assert.deepEqual(gateway.stopRequests, [
    { id: 'agr-run', expectedRevision: 1, expectedGeneration: 1 },
    { id: 'agr-run', expectedRevision: 2, expectedGeneration: 1 },
  ])
})

test('停止请求先建立 Core 取消屏障再向 Worker 发送取消', async () => {
  const gateway = new FakeGateway()
  const pending = deferred<AgentRun>()
  gateway.stopRunImpl = async () => pending.promise
  const controller = new AgentWorkspaceController({ gateway })
  const session = await controller.createSession(sessionInput())
  await controller.startRun(session.id, '执行任务')

  const operation = controller.stopActiveRun()
  await waitFor(() => gateway.stopRequests.length === 1)

  assert.deepEqual(gateway.stopped, [])
  pending.resolve(agentRunFixture({ status: 'stopping', revision: 2 }))
  await operation
  assert.deepEqual(gateway.stopped, [{ run_id: 'agr-run', generation: 1 }])
})

test('停止过程中 Worker 已退出时以 Core 状态继续对账', async () => {
  const gateway = new FakeGateway()
  gateway.stopResult = commandResult(false, 'AGENT_RUNTIME_RUN_NOT_ACTIVE')
  const controller = new AgentWorkspaceController({ gateway })
  const session = await controller.createSession(sessionInput())
  await controller.startRun(session.id, '执行任务')

  const stopped = await controller.stopActiveRun()

  assert.equal(stopped?.status, 'stopping')
  assert.deepEqual(gateway.stopped, [{ run_id: 'agr-run', generation: 1 }])
})

test('停止落库后后继 Worker 已启动时不把旧 Run 冲突误报为失败', async () => {
  const gateway = new FakeGateway()
  gateway.stopResult = commandResult(false, 'AGENT_RUNTIME_RUN_CONFLICT')
  const controller = new AgentWorkspaceController({ gateway })
  const session = await controller.createSession(sessionInput())
  await controller.startRun(session.id, '执行任务')

  const stopped = await controller.stopActiveRun()

  assert.equal(stopped?.status, 'stopping')
  assert.deepEqual(gateway.stopped, [{ run_id: 'agr-run', generation: 1 }])
  await waitFor(() => gateway.runCalls === 1)
})

test('队列写入在途时停止任务使用独立控制通道', async () => {
  const gateway = new FakeGateway()
  const pendingTurn = deferred<AgentQueuedTurn>()
  gateway.enqueueTurnImpl = async () => pendingTurn.promise
  const controller = new AgentWorkspaceController({ gateway })
  const session = await controller.createSession(sessionInput())
  await controller.startRun(session.id, '执行任务')

  const enqueue = controller.enqueueTurn(session.id, '追加检查')
  await waitFor(() => gateway.enqueueTurnRequests.length === 1)
  const stopped = await controller.stopActiveRun()

  assert.equal(stopped?.status, 'stopping')
  assert.deepEqual(gateway.stopRequests, [{
    id: 'agr-run', expectedRevision: 1, expectedGeneration: 1,
  }])
  assert.deepEqual(gateway.stopped, [{ run_id: 'agr-run', generation: 1 }])
  pendingTurn.resolve(queuedTurnFixture({ prompt: '追加检查' }))
  await enqueue
})

test('Run 在提交边界进入终态时仍将追加消息交给 Core 判定', async () => {
  const gateway = new FakeGateway()
  gateway.stopRunImpl = async (_id, expectedRevision) => (
    agentRunFixture({ status: 'completed', revision: expectedRevision + 1, completed_at: agentFixtureTime })
  )
  gateway.enqueueTurnImpl = async (_sessionId, input) => queuedTurnFixture({
    client_request_id: input.client_request_id,
    prompt: input.prompt,
  })
  const controller = new AgentWorkspaceController({ gateway })
  const session = await controller.createSession(sessionInput())
  await controller.startRun(session.id, '执行任务')
  await controller.stopActiveRun()

  const queued = await controller.enqueueTurn(session.id, '紧接着执行下一步')

  assert.equal(queued.prompt, '紧接着执行下一步')
  assert.deepEqual(gateway.enqueueTurnRequests.map(({ sessionId, input }) => ({
    sessionId,
    prompt: input.prompt,
  })), [{
    sessionId: session.id,
    prompt: '紧接着执行下一步',
  }])
})

for (const response of ['成功', '失败'] as const) test(`Run 水合期间收到 WS 增量会丢弃旧${response}响应并自动重跑`, async (context) => {
  const gateway = new FakeGateway()
  const firstRun = deferred<AgentRun>()
  gateway.runImpl = async (_id, signal) => {
    gateway.runSignals.push(signal)
    gateway.runCalls += 1
    if (gateway.runCalls === 1) return firstRun.promise
    return agentRunFixture({ event_sequence: 1, revision: 2 })
  }
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })
  context.after(() => controller.close())
  controller.start()
  await settle()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()],
    active_runs: [agentRunFixture({ event_sequence: 1 })],
  })
  assert.equal(gateway.runCalls, 1)

  socket.message({
    type: 'upsert', revision: 1,
    run_event: agentStatusEventFixture(),
  })
  if (response === '成功') firstRun.resolve(agentRunFixture({ event_sequence: 1 }))
  else firstRun.reject(new Error('迟到的网络失败'))
  await waitFor(() => gateway.runCalls === 2)
  await waitFor(() => controller.getSnapshot().runs['agr-run']?.revision === 2)

  assert.equal(controller.getSnapshot().run_event_sequences['agr-run'], 1)
  assert.equal(gateway.runEventRequests[0]?.afterSequence, 1)
  assert.equal(controller.getSnapshot().phase, 'ready')
  controller.close()
})

test('当前 Run 补读的真实失败仍然报告同步异常，不自动重试', async (context) => {
  const gateway = new FakeGateway()
  let reads = 0
  gateway.runImpl = async () => {
    reads += 1
    throw new AgentWorkspaceControllerError('AGENT_RUN_READ_FAILED')
  }
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })
  context.after(() => controller.close())
  controller.start()
  await settle()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()],
    active_runs: [agentRunFixture({ event_sequence: 1 })],
  })
  await waitFor(() => controller.getSnapshot().phase === 'degraded')
  assert.equal(controller.getSnapshot().error_code, 'AGENT_RUN_READ_FAILED')
  assert.equal(reads, 1)
})

for (const entity of ['session', 'run'] as const) {
  test(`删除 ${entity} 后迟到的 Run 补读不能恢复已删除状态`, async () => {
    const gateway = new FakeGateway()
    const pending = deferred<AgentRun>()
    let requested = false
    gateway.runImpl = async () => {
      requested = true
      return pending.promise
    }
    const socket = new FakeSocket()
    const controller = new AgentWorkspaceController({
      gateway,
      socketFactory: () => socket as unknown as WebSocket,
    })
    controller.start()
    await settle()
    socket.message({
      type: 'snapshot', revision: 0, sessions: [agentSessionFixture()],
      active_runs: [agentRunFixture({ event_sequence: 1 })],
    })
    await waitFor(() => requested)
    socket.message({
      type: 'removed', revision: 1, entity,
      id: entity === 'session' ? 'ags-session' : 'agr-run',
    })
    pending.resolve(agentRunFixture())
    await settle()
    assert.equal(controller.getSnapshot().runs['agr-run'], undefined)
    assert.equal(controller.getSnapshot().active_run_ids['ags-session'], undefined)
    if (entity === 'session') assert.equal(controller.getSnapshot().messages['ags-session'], undefined)
    assert.equal(controller.getSnapshot().phase, 'ready')
    controller.close()
  })
}

test('close 会中止在途 Session、Message 和 Run 水合', async () => {
  const sessionGateway = new FakeGateway()
  const pendingSessions = deferred<AgentSessionPage>()
  sessionGateway.sessionsImpl = (options) => abortable(pendingSessions, options.signal)
  const sessionController = new AgentWorkspaceController({
    gateway: sessionGateway,
    socketFactory: () => new FakeSocket() as unknown as WebSocket,
  })
  sessionController.start()
  await waitFor(() => sessionGateway.sessionSignals.length === 1)
  sessionController.close()
  assert.equal(sessionGateway.sessionSignals[0]?.aborted, true)

  const gateway = new FakeGateway()
  const messages = deferred<AgentMessagePage>()
  const context = deferred<AgentSessionContext>()
  const usage = deferred<AgentSessionUsage>()
  const run = deferred<AgentRun>()
  gateway.messagesImpl = (sessionId, options) => {
    assert.equal(sessionId, 'ags-session')
    return abortable(messages, options.signal)
  }
  gateway.runImpl = (runId, signal) => {
    assert.equal(runId, 'agr-run')
    gateway.runSignals.push(signal)
    return abortable(run, signal)
  }
  gateway.contextImpl = (_sessionId, signal) => abortable(context, signal)
  gateway.usageImpl = (_sessionId, signal) => abortable(usage, signal)
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })
  controller.start()
  await waitFor(() => (
    gateway.messageSignals.length === 1
    && gateway.contextSignals.length === 1
    && gateway.usageSignals.length === 1
  ))
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()],
    active_runs: [agentRunFixture({ event_sequence: 1 })],
  })
  await waitFor(() => gateway.runSignals.length === 1)

  controller.close()
  assert.equal(gateway.messageSignals[0]?.aborted, true)
  assert.equal(gateway.contextSignals[0]?.aborted, true)
  assert.equal(gateway.usageSignals[0]?.aborted, true)
  assert.equal(gateway.runSignals[0]?.aborted, true)
  assert.equal(controller.getSnapshot().phase, 'idle')
  await settle()
})

test('切换会话和权威失效会取消在途 Token 统计请求', async () => {
  for (const invalidate of ['selection', 'revision_gap'] as const) {
    const gateway = new FakeGateway()
    const pending = deferred<AgentSessionUsage>()
    gateway.usageImpl = (_sessionId, signal) => abortable(pending, signal)
    const socket = new FakeSocket()
    const controller = new AgentWorkspaceController({
      gateway,
      socketFactory: () => socket as unknown as WebSocket,
    })
    controller.start()
    await waitFor(() => gateway.usageSignals.length === 1)

    if (invalidate === 'selection') {
      controller.selectSession(undefined)
    } else {
      socket.open()
      socket.message({ type: 'snapshot', revision: 1, sessions: [agentSessionFixture()], active_runs: [] })
      socket.message({ type: 'upsert', revision: 3, session: agentSessionFixture({ revision: 2 }) })
    }

    assert.equal(gateway.usageSignals[0]?.aborted, true, invalidate)
    controller.close()
  }
})

test('revision 缺口关闭当前 WS，等待新连接权威快照', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const timers: Array<() => void> = []
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
    setTimer: (callback) => {
      timers.push(callback)
      return 1 as unknown as ReturnType<typeof setTimeout>
    },
    clearTimer: () => undefined,
  })
  controller.start()
  await settle()
  socket.message({ type: 'snapshot', revision: 1, sessions: [], active_runs: [] })
  socket.message({
    type: 'upsert', revision: 3, session: agentSessionFixture(),
  })

  assert.equal(socket.closed, true)
  assert.equal(controller.getSnapshot().phase, 'reconnecting')
  assert.equal(controller.getSnapshot().error_code, 'AGENT_WORKSPACE_REVISION_GAP')
  assert.equal(timers.length, 1)
  controller.close()
})

test('旧消息查询晚于新一轮实时消息返回时保留消息与执行状态', async (context) => {
  const gateway = new FakeGateway()
  gateway.messagesImpl = async () => ({ items: [] })
  const { controller, socket } = await startControllerWithQueue(gateway, [])
  context.after(() => controller.close())
  await settle()
  const pending = deferred<AgentMessagePage>()
  gateway.messagesImpl = async () => pending.promise
  controller.selectSession('ags-session')
  const user = agentMessageFixture({ id: 'agm-user', role: 'user', sequence: 1, status: 'completed' })
  const assistant = agentMessageFixture()
  socket.message({ type: 'upsert', revision: 1, message: user })
  socket.message({ type: 'upsert', revision: 2, message: assistant })
  socket.message({ type: 'upsert', revision: 3, run: agentRunFixture() })
  pending.resolve({ items: [] })
  await settle()
  assert.deepEqual(controller.getSnapshot().messages['ags-session']?.map(({ id }) => id), ['agm-user', 'agm-assistant'])
  assert.equal(controller.getSnapshot().messages['ags-session']?.[1]?.status, 'streaming')
  assert.equal(gateway.runCalls, 0)
})

test('创建回执先到时补齐本轮消息，不等待首个 token 且不阻塞清空已提交草稿', async (context) => {
  const gateway = new FakeGateway()
  gateway.messagesImpl = async () => ({ items: [] })
  const { controller } = await startControllerWithQueue(gateway, [])
  context.after(() => controller.close())
  await settle()
  const pending = deferred<AgentMessagePage>()
  let reads = 0
  gateway.messagesImpl = async () => { reads++; return pending.promise }
  controller.updateDraft('ags-session', '新的问题')
  await controller.startRun('ags-session', '新的问题')
  assert.equal(controller.getSnapshot().drafts['ags-session'], undefined)
  assert.equal(reads, 1)
  pending.resolve({ items: [
    agentMessageFixture({ id: 'agm-user', role: 'user', sequence: 1, status: 'completed' }),
    agentMessageFixture(),
  ] })
  await waitFor(() => controller.getSnapshot().messages['ags-session']?.length === 2)
  assert.equal(controller.getSnapshot().messages['ags-session']?.[1]?.status, 'streaming')
  assert.equal(gateway.runCalls, 0)
})

test('完整推送先于创建回执到达时不额外查询消息或覆盖较新的执行状态', async (context) => {
  const gateway = new FakeGateway()
  const { controller, socket } = await startControllerWithQueue(gateway, [])
  context.after(() => controller.close())
  await settle()
  const pending = deferred<AgentRun>()
  gateway.createRunImpl = async () => pending.promise
  const submitting = controller.startRun('ags-session', '新的问题')
  const readCount = gateway.messageSignals.length
  socket.message({ type: 'upsert', revision: 1, message: agentMessageFixture({ id: 'agm-user', role: 'user', sequence: 1, status: 'completed' }) })
  socket.message({ type: 'upsert', revision: 2, message: agentMessageFixture() })
  socket.message({ type: 'upsert', revision: 3, run: agentRunFixture({ status: 'running', revision: 2 }) })
  pending.resolve(agentRunFixture({ status: 'queued', revision: 1 }))
  await submitting
  assert.equal(gateway.messageSignals.length, readCount)
  assert.equal(controller.getSnapshot().runs['agr-run']?.status, 'running')
})

test('删除与重连快照之后不接受迟到消息查询', async (context) => {
  for (const invalidate of ['removed', 'snapshot'] as const) await context.test(invalidate, async (subtest) => {
    const gateway = new FakeGateway()
    const { controller, socket } = await startControllerWithQueue(gateway, [])
    subtest.after(() => controller.close())
    await settle()
    const pending = deferred<AgentMessagePage>()
    gateway.messagesImpl = async () => pending.promise
    controller.selectSession('ags-session')
    socket.message(invalidate === 'removed'
      ? { type: 'removed', revision: 1, entity: 'session', id: 'ags-session' }
      : { type: 'snapshot', revision: 1, sessions: [], active_runs: [] })
    const messagesAtBoundary = controller.getSnapshot().messages['ags-session']
    pending.resolve({ items: [agentMessageFixture({ id: 'late-message', revision: 9 })] })
    await settle()
    assert.equal(controller.getSnapshot().messages['ags-session'], messagesAtBoundary)
    assert.equal(controller.getSnapshot().sessions.length, 0)
  })
})

test('正常 Run upsert 不触发 REST 水合，只有 snapshot 水位需要补偿', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })
  controller.start()
  await settle()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
  })
  socket.message({
    type: 'upsert', revision: 1,
    run: agentRunFixture({ event_sequence: 8, revision: 2 }),
  })
  await settle()

  assert.equal(gateway.runCalls, 0)
  controller.close()
})

test('较新消息查询成功后，已被替代的旧查询失败不能把工作区重新标成异常', async (context) => {
  const gateway = new FakeGateway()
  const { controller } = await startControllerWithQueue(gateway, [])
  context.after(() => controller.close())
  await settle()
  const old = deferred<AgentMessagePage>()
  gateway.messagesImpl = async () => old.promise
  controller.selectSession('ags-session')
  gateway.messagesImpl = async () => ({ items: [agentMessageFixture({ revision: 3 })] })
  controller.selectSession('ags-session')
  await settle()
  const confirmed = controller.getSnapshot()
  old.reject(new Error('迟到的网络失败'))
  await settle()
  assert.equal(controller.getSnapshot(), confirmed)
})

test('当前消息查询的真实失败仍然报告同步异常', async (context) => {
  const gateway = new FakeGateway()
  const { controller } = await startControllerWithQueue(gateway, [])
  context.after(() => controller.close())
  await settle()
  gateway.messagesImpl = async () => { throw new AgentWorkspaceControllerError('AGENT_MESSAGE_READ_FAILED') }
  controller.selectSession('ags-session')
  await waitFor(() => controller.getSnapshot().phase === 'degraded')
  assert.equal(controller.getSnapshot().error_code, 'AGENT_MESSAGE_READ_FAILED')
})

test('重连快照中的排队任务尚无运行事件时，也补齐缺失的本轮消息', async (context) => {
  const gateway = new FakeGateway()
  gateway.messagesImpl = async () => ({ items: [] })
  const { controller, socket } = await startControllerWithQueue(gateway, [])
  context.after(() => controller.close())
  await settle()
  const queued = agentRunFixture({ status: 'queued', event_sequence: 0 })
  gateway.runImpl = async () => queued
  gateway.runEvents = async () => ({ items: [] })
  gateway.messagesImpl = async () => ({ items: [
    agentMessageFixture({ id: 'agm-user', role: 'user', sequence: 1, status: 'completed' }), agentMessageFixture(),
  ] })
  socket.message({ type: 'snapshot', revision: 1, sessions: [agentSessionFixture()], active_runs: [queued] })
  await waitFor(() => controller.getSnapshot().messages['ags-session']?.length === 2)
  assert.equal(controller.getSnapshot().runs[queued.id]?.status, 'queued')
  assert.equal(controller.getSnapshot().run_event_sequences[queued.id] ?? 0, 0)
})

test('实时上下文快照优先于在途 HTTP 查询且保留历史 checkpoint', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({ gateway, socketFactory: () => socket as unknown as WebSocket })
  const checkpoint = { boundary_message_sequence: 3, estimated_tokens: 2_000, created_at: agentFixtureTime }
  gateway.contextImpl = async () => contextFixture({ checkpoint })
  controller.start()
  await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
  })
  const pending = deferred<AgentSessionContext>()
  gateway.contextImpl = async () => pending.promise
  const loading = controller.reloadContext('ags-session')
  socket.message({
    type: 'upsert', revision: 1,
    run_event: {
      id: 'context-live', run_id: 'agr-run', generation: 1, sequence: 1, kind: 'context_usage',
      created_at: agentFixtureTime,
      payload: { context_usage: {
        estimated_tokens: 8_000, context_window_tokens: 32_768,
        estimated: true, warning: false, compression_available: false,
      } },
    },
  })
  pending.resolve(contextFixture({ estimated_tokens: 30_000 }))
  await loading
  assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.estimated_tokens, 8_000)
  assert.deepEqual(controller.getSnapshot().session_contexts['ags-session']?.value?.checkpoint, checkpoint)
  controller.close()
})

test('压缩完成回查补齐 checkpoint，迟到的 HTTP 占用不会覆盖后续实时快照', async () => {
  for (const nextState of ['same-run', 'new-run', 'removed-session'] as const) {
    const gateway = new FakeGateway()
    const socket = new FakeSocket()
    const controller = new AgentWorkspaceController({ gateway, socketFactory: () => socket as unknown as WebSocket })
    const previousCheckpoint = { boundary_message_sequence: 1, estimated_tokens: 2_000, created_at: agentFixtureTime }
    const checkpoint = { boundary_message_sequence: 3, estimated_tokens: 7_000, created_at: agentFixtureTime }
    gateway.contextImpl = async () => contextFixture({ checkpoint: previousCheckpoint })
    controller.start()
    try {
      await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready'
        && controller.getSnapshot().messages['ags-session']?.length === 1)
      socket.message({
        type: 'snapshot', revision: 0, sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
      })
      const pending = deferred<AgentSessionContext>()
      gateway.contextImpl = async () => pending.promise
      for (const [index, status] of ['started', 'completed'].entries()) {
        socket.message({
          type: 'upsert', revision: index + 1,
          run_event: {
            id: `compaction-${status}`, run_id: 'agr-run', generation: 1, sequence: index + 1,
            kind: 'compaction', created_at: agentFixtureTime,
            payload: { compaction: {
              compaction_id: 'compact-one', status, reason: 'threshold', assistant_message_id: 'agm-assistant',
              after_part_sequence: 0, tokens_before: 26_000, ...(status === 'completed' ? { tokens_after: 7_000 } : {}),
            } },
          },
        })
      }
      const pendingSignal = gateway.contextSignals[gateway.contextSignals.length - 1]!
      const usage = {
        estimated_tokens: 8_000, context_window_tokens: 32_768, estimated: true,
        warning: false, compression_available: false,
      }
      socket.message({
        type: 'upsert', revision: 3,
        run_event: {
          id: 'context-live', run_id: 'agr-run', generation: 1, sequence: 3,
          kind: 'context_usage', created_at: agentFixtureTime, payload: { context_usage: usage },
        },
      })
      assert.equal(pendingSignal.aborted, false)
      if (nextState === 'new-run') {
        socket.message({ type: 'upsert', revision: 4, run: agentRunFixture({ id: 'agr-next', generation: 2 }) })
        socket.message({
          type: 'upsert', revision: 5,
          run_event: {
            id: 'context-next', run_id: 'agr-next', generation: 2, sequence: 1,
            kind: 'context_usage', created_at: agentFixtureTime, payload: { context_usage: usage },
          },
        })
      } else if (nextState === 'removed-session') {
        socket.message({ type: 'removed', revision: 4, entity: 'session', id: 'ags-session' })
      }
      pending.resolve(contextFixture({ estimated_tokens: 26_000, warning: true, checkpoint }))
      await settle()
      const context = controller.getSnapshot().session_contexts['ags-session']?.value
      if (nextState === 'removed-session') {
        assert.equal(context, undefined)
      } else {
        assert.equal(context?.estimated_tokens, 8_000, nextState)
        assert.equal(context?.warning, false, nextState)
        assert.deepEqual(context?.checkpoint, nextState === 'same-run' ? checkpoint : previousCheckpoint, nextState)
      }
    } finally {
      controller.close()
    }
  }
})

test('HTTP 补拉压缩完成后补齐摘要元信息，并保留较新的实时占用', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({ gateway, socketFactory: () => socket as unknown as WebSocket })
  const checkpoint = { boundary_message_sequence: 3, estimated_tokens: 7_000, created_at: agentFixtureTime }
  controller.start()
  try {
    await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready'
      && controller.getSnapshot().messages['ags-session']?.length === 1)
    const pending = deferred<AgentSessionContext>()
    gateway.contextImpl = async () => pending.promise
    gateway.runImpl = async () => agentRunFixture({ event_sequence: 2 })
    gateway.runEvents = async () => decodeAgentRunEventPage({ items: ['started', 'completed'].map((status, index) => ({
      id: `compaction-${status}`, run_id: 'agr-run', generation: 1, sequence: index + 1,
      kind: 'compaction', created_at: agentFixtureTime,
      payload: { compaction: {
        compaction_id: 'compact-one', status, reason: 'threshold', assistant_message_id: 'agm-assistant',
        after_part_sequence: 0, tokens_before: 26_000, ...(status === 'completed' ? { tokens_after: 7_000 } : {}),
      } },
    })) })
    socket.message({
      type: 'snapshot', revision: 0, sessions: [agentSessionFixture()],
      active_runs: [agentRunFixture({ event_sequence: 2 })],
    })
    await waitFor(() => gateway.contextCalls === 2)
    const pendingSignal = gateway.contextSignals[gateway.contextSignals.length - 1]!
    socket.message({
      type: 'upsert', revision: 1,
      run_event: {
        id: 'context-live', run_id: 'agr-run', generation: 1, sequence: 3,
        kind: 'context_usage', created_at: agentFixtureTime, payload: { context_usage: {
          estimated_tokens: 8_000, context_window_tokens: 32_768, estimated: true,
          warning: false, compression_available: false,
        } },
      },
    })
    assert.equal(pendingSignal.aborted, false)
    pending.resolve(contextFixture({ estimated_tokens: 26_000, checkpoint }))
    await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.value?.checkpoint !== undefined)
    const context = controller.getSnapshot().session_contexts['ags-session']!.value!
    assert.equal(context.estimated_tokens, 8_000)
    assert.equal(context.warning, false)
    assert.deepEqual(context.checkpoint, checkpoint)
    assert.equal(controller.getSnapshot().messages['ags-session']![0]!.compactions?.[0]?.status, 'completed')
  } finally {
    controller.close()
  }
})

test('正文已转入展示缓存时，补拉压缩活动仍补齐摘要且不覆盖实时占用', async () => {
  const gateway = new FakeGateway()
  gateway.timelineSupported = true
  gateway.conversationSupported = true
  gateway.conversation = async () => ({ items: [{ message: agentMessageFixture({ status: 'completed' }),
    content: { version: 1, scope: 'final_answer', run_id: 'agr-run', generation: 1, run_revision: 2,
      response_id: 'final', stop_reason: 'stop', has_process: true } }], has_older: false, has_newer: false })
  gateway.messageProcess = async () => ({ items: [], has_older: false, has_newer: false })
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({ gateway, socketFactory: () => socket as unknown as WebSocket })
  const checkpoint = { boundary_message_sequence: 3, estimated_tokens: 7_000, created_at: agentFixtureTime }
  controller.start()
  try {
    await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready'
      && Boolean(controller.conversation.window('ags-session')))
    const pending = deferred<AgentSessionContext>()
    gateway.contextImpl = async () => pending.promise
    // 展示查询可能先取得最终正文，运行状态推送尚未追平；原始正文已被可重读缓存接管。
    gateway.runImpl = async () => agentRunFixture({ event_sequence: 2 })
    gateway.runEvents = async () => decodeAgentRunEventPage({ items: ['started', 'completed'].map((status, index) => ({
      id: `compaction-${status}`, run_id: 'agr-run', generation: 1, sequence: index + 1,
      kind: 'compaction', created_at: agentFixtureTime,
      payload: { compaction: { compaction_id: 'compact-one', status, reason: 'threshold', assistant_message_id: 'agm-assistant',
        after_part_sequence: 0, tokens_before: 26_000, ...(status === 'completed' ? { tokens_after: 7_000 } : {}) } },
    })) })
    socket.message({ type: 'snapshot', revision: 0, sessions: [agentSessionFixture()], active_runs: [agentRunFixture({ event_sequence: 2 })] })
    await waitFor(() => gateway.contextCalls === 2)
    assert.equal(controller.getSnapshot().messages['ags-session'], undefined)
    const pendingSignal = gateway.contextSignals[gateway.contextSignals.length - 1]!
    socket.message({ type: 'upsert', revision: 1, run_event: {
      id: 'context-live', run_id: 'agr-run', generation: 1, sequence: 3,
      kind: 'context_usage', created_at: agentFixtureTime, payload: { context_usage: {
        estimated_tokens: 8_000, context_window_tokens: 32_768, estimated: true, warning: false, compression_available: false,
      } },
    } })
    assert.equal(pendingSignal.aborted, false)
    pending.resolve(contextFixture({ estimated_tokens: 26_000, checkpoint }))
    await waitFor(() => Boolean(controller.getSnapshot().session_contexts['ags-session']?.value?.checkpoint))
    const context = controller.getSnapshot().session_contexts['ags-session']!.value!
    assert.equal(context.estimated_tokens, 8_000)
    assert.deepEqual(context.checkpoint, checkpoint)
  } finally { controller.close() }
})

test('旧任务占用事件不会取消同会话新任务的上下文回查', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({ gateway, socketFactory: () => socket as unknown as WebSocket })
  controller.start()
  try {
    await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
    socket.message({ type: 'snapshot', revision: 0, sessions: [agentSessionFixture()], active_runs: [] })
    socket.message({ type: 'upsert', revision: 1, run: agentRunFixture({ status: 'completed' }) })
    socket.message({ type: 'upsert', revision: 2, run: agentRunFixture({ id: 'agr-next', generation: 2 }) })
    const pending = deferred<AgentSessionContext>()
    gateway.contextImpl = async () => pending.promise
    const loading = controller.reloadContext('ags-session')
    const pendingSignal = gateway.contextSignals[gateway.contextSignals.length - 1]!
    socket.message({
      type: 'upsert', revision: 3,
      run_event: {
        id: 'context-old', run_id: 'agr-run', generation: 1, sequence: 1,
        kind: 'context_usage', created_at: agentFixtureTime, payload: { context_usage: {
          estimated_tokens: 26_000, context_window_tokens: 32_768, estimated: true,
          warning: true, compression_available: true,
        } },
      },
    })
    assert.equal(pendingSignal.aborted, false)
    assert.equal(controller.getSnapshot().run_event_sequences['agr-run'], 1)
    pending.resolve(contextFixture({ estimated_tokens: 9_000 }))
    await loading
    assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.estimated_tokens, 9_000)
  } finally {
    controller.close()
  }
})

test('活动 Run 进入终态后刷新权威上下文容量', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({ gateway, socketFactory: () => socket as unknown as WebSocket })
  controller.start()
  await waitFor(() => gateway.contextCalls === 1)
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
  })
  socket.message({
    type: 'upsert', revision: 1,
    run: agentRunFixture({ status: 'completed', revision: 2, completed_at: agentFixtureTime }),
  })
  socket.message({
    type: 'upsert', revision: 2,
    run: agentRunFixture({ status: 'completed', revision: 3, completed_at: agentFixtureTime }),
  })

  await waitFor(() => gateway.contextCalls === 2)
  await settle()
  assert.equal(gateway.contextCalls, 2)
  controller.close()
})

test('新任务发送保留上轮上下文基线，新增输入与最终 Provider 占用按统一口径衔接', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({ gateway, socketFactory: () => socket as unknown as WebSocket })
  gateway.contextImpl = async () => contextFixture({ estimated_tokens: 70_000, context_window_tokens: 100_000 })
  const nextRun = agentRunFixture({
    generation: 2,
    model_snapshot: { ...agentRunFixture().model_snapshot, context_window_tokens: 100_000 },
  })
  gateway.createRunImpl = async () => nextRun
  controller.start()
  try {
    await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
    socket.message({ type: 'snapshot', revision: 0, sessions: [agentSessionFixture()], active_runs: [] })
    socket.message({
      type: 'upsert', revision: 1,
      run: agentRunFixture({ id: 'agr-previous', assistant_message_id: 'agm-previous', status: 'completed' }),
    })
    const contextCallsBeforeSend = gateway.contextCalls
    await controller.startRun('ags-session', '继续检查新增输入')
    assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.estimated_tokens, 70_000)
    assert.equal(gateway.contextCalls, contextCallsBeforeSend)
    assert.deepEqual(gateway.started, [{ run_id: nextRun.id, generation: 2 }])
    for (const [index, tokens] of [71_000, 75_000].entries()) {
      socket.message({
        type: 'upsert', revision: index + 2,
        run_event: {
          id: `context-${index}`, run_id: nextRun.id, generation: 2, sequence: index + 1,
          kind: 'context_usage', created_at: agentFixtureTime, payload: { context_usage: {
            estimated_tokens: tokens, context_window_tokens: 100_000,
            estimated: true, warning: true, compression_available: true,
          } },
        },
      })
      assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.estimated_tokens, tokens)
    }
    const finalContext = deferred<AgentSessionContext>()
    gateway.contextImpl = async () => finalContext.promise
    socket.message({
      type: 'upsert', revision: 4,
      run: { ...nextRun, status: 'completed', revision: 2, event_sequence: 2, completed_at: agentFixtureTime },
    })
    await waitFor(() => gateway.contextCalls === contextCallsBeforeSend + 1)
    assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.estimated_tokens, 75_000)
    finalContext.resolve(contextFixture({ estimated_tokens: 75_000, context_window_tokens: 100_000 }))
    await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
    assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.estimated_tokens, 75_000)
  } finally {
    controller.close()
  }
})

test('连续 usage 事件和 Run 终态合并为一次低频 Token 统计刷新', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const timers: Array<{ callback: () => void; delay: number }> = []
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
    setTimer: (callback, delay) => {
      timers.push({ callback, delay })
      return timers.length as unknown as ReturnType<typeof setTimeout>
    },
    clearTimer: () => undefined,
  })
  controller.start()
  await waitFor(() => controller.getSnapshot().session_usages['ags-session']?.phase === 'ready')
  socket.open()
  await settle()
  const initialUsageCalls = gateway.usageCalls
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
  })
  socket.message({
    type: 'upsert', revision: 1,
    run_event: usageEventResponse(1, 10, 4),
  })
  socket.message({
    type: 'upsert', revision: 2,
    run_event: usageEventResponse(2, 20, 8, 6, 2),
  })
  socket.message({
    type: 'upsert', revision: 3,
    run: agentRunFixture({ status: 'completed', revision: 2, completed_at: agentFixtureTime }),
  })

  const usageTimers = timers.filter(({ delay }) => delay === 750)
  assert.equal(usageTimers.length, 1)
  usageTimers[0]!.callback()
  await waitFor(() => gateway.usageCalls === initialUsageCalls + 1)
  controller.close()
})

test('手工刷新 Token 统计会清除同会话尚未执行的合并定时器', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const timers: Array<{ callback: () => void; delay: number; id: number }> = []
  const cleared: number[] = []
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
    setTimer: (callback, delay) => {
      const id = timers.length + 1
      timers.push({ callback, delay, id })
      return id as unknown as ReturnType<typeof setTimeout>
    },
    clearTimer: (timer) => cleared.push(timer as unknown as number),
  })
  controller.start()
  await waitFor(() => controller.getSnapshot().session_usages['ags-session']?.phase === 'ready')
  socket.open()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
  })
  socket.message({
    type: 'upsert', revision: 1,
    run_event: usageEventResponse(1, 10, 4),
  })
  const timer = timers.find(({ delay }) => delay === 750)
  assert.ok(timer)

  await controller.reloadUsage('ags-session')

  assert.deepEqual(cleared, [timer.id])
  controller.close()
})

test('切换模型立即待评估并保留原窗口参考，快速切回不接受迟到的模型评估', async () => {
  const gateway = new FakeGateway()
  gateway.contextImpl = async () => contextFixture({ model_id: 'apm-model', assessment: 'ready' })
  const controller = startedController(gateway)
  await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
  const previousContext = controller.getSnapshot().session_contexts['ags-session']!.value!
  const next = deferred<AgentSessionContext>()
  gateway.contextImpl = async () => next.promise
  try {
    await controller.updateSession('ags-session', {
      ...sessionInput(), model_id: 'apm-larger-model', archived: false, expected_revision: 1,
    })
    const pending = controller.getSnapshot().session_contexts['ags-session']!.value!
    assert.equal(pending.assessment, 'pending')
    assert.equal(pending.estimated_tokens, 0)
    assert.equal(pending.last_snapshot?.estimated_tokens, previousContext.estimated_tokens)
    assert.equal(pending.last_snapshot?.context_window_tokens, previousContext.context_window_tokens)
    controller.setContextCompressionPending('ags-session', true)
    assert.equal(controller.getSnapshot().session_contexts['ags-session']?.compression_pending, true)
    const returned = deferred<AgentSessionContext>()
    gateway.contextImpl = async () => returned.promise
    await controller.updateSession('ags-session', {
      ...sessionInput(), model_id: 'apm-model', archived: false, expected_revision: 2,
    })
    assert.equal(gateway.contextSignals[1]?.aborted, true)
    next.resolve(contextFixture({ model_id: 'apm-larger-model', assessment: 'ready', context_window_tokens: 65_536 }))
    await settle()
    assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.model_id, 'apm-model')
    assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.assessment, 'pending')
    returned.resolve(contextFixture({ model_id: 'apm-model', assessment: 'ready', compression_available: false, compression_status: 'unknown' }))
    await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
    assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.context_window_tokens, 32_768)
    assert.equal(controller.getSnapshot().session_contexts['ags-session']?.compression_pending, true)
    assert.equal(gateway.contextCalls, 3)
  } finally {
    controller.close()
  }
})

test('HTTP 会话回查发现模型变化时重启评估，旧模型在途查询不能阻塞恢复', async () => {
  for (const mode of ['session', 'sessions'] as const) {
    const gateway = new FakeGateway()
    gateway.contextImpl = async () => contextFixture({ model_id: 'apm-model', assessment: 'ready' })
    const controller = startedController(gateway)
    const stale = deferred<AgentSessionContext>()
    try {
      await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
      gateway.contextImpl = async () => stale.promise
      const oldLoading = controller.reloadContext('ags-session')
      const oldSignal = gateway.contextSignals[gateway.contextSignals.length - 1]!
      const changed = agentSessionFixture({ model_id: 'apm-next', revision: 7 })
      gateway.sessionImpl = async () => changed
      gateway.sessionsImpl = async () => ({ items: [changed] })
      gateway.contextImpl = async () => contextFixture({
        model_id: 'apm-next', assessment: 'ready', estimated_tokens: 23_000,
        context_window_tokens: 65_536, compression_available: false, compression_status: 'unknown',
      })
      const refreshing = mode === 'session' ? controller.reloadSession(changed.id) : controller.reload()
      await settle()
      assert.equal(gateway.contextCalls, 3, mode)
      assert.equal(oldSignal.aborted, true, mode)
      await refreshing
      stale.resolve(contextFixture({ model_id: 'apm-model', assessment: 'ready' }))
      await oldLoading
      const context = controller.getSnapshot().session_contexts[changed.id]
      assert.equal(context?.phase, 'ready', mode)
      assert.equal(context?.value?.model_id, changed.model_id, mode)
      assert.equal(context?.value?.estimated_tokens, 23_000, mode)
      await controller.reloadSession(changed.id)
      assert.equal(gateway.contextCalls, 3, '未改变模型的回查不重复评估')
    } finally {
      stale.resolve(contextFixture({ model_id: 'apm-model', assessment: 'ready' }))
      controller.close()
    }
  }
})

test('显式刷新上下文不复用同模型旧窗口配置的在途查询', async () => {
  const gateway = new FakeGateway()
  const stale = deferred<AgentSessionContext>()
  gateway.contextImpl = async () => stale.promise
  const controller = startedController(gateway)
  try {
    await waitFor(() => gateway.contextCalls === 1)
    const oldSignal = gateway.contextSignals[0]!
    gateway.contextImpl = async () => contextFixture({ model_id: 'apm-model', assessment: 'pending',
      estimated_tokens: 0, context_window_tokens: 65_536, warning: false,
      compression_available: false, compression_status: 'unknown',
    })
    const refreshed = controller.reloadContext('ags-session')
    assert.equal(oldSignal.aborted, true)
    assert.equal(gateway.contextCalls, 2)
    await refreshed
    stale.resolve(contextFixture({ model_id: 'apm-model', assessment: 'ready' }))
    await settle()
    const context = controller.getSnapshot().session_contexts['ags-session']
    assert.equal(context?.phase, 'ready')
    assert.equal(context?.value?.assessment, 'pending')
    assert.equal(context?.value?.context_window_tokens, 65_536)
  } finally {
    stale.resolve(contextFixture({ model_id: 'apm-model', assessment: 'ready' }))
    controller.close()
  }
})

test('终态历史占用不能回退已知评估，迟到的最终用量通过权威回查更新', async () => {
  const gateway = new FakeGateway()
  gateway.contextImpl = async () => contextFixture({ model_id: 'apm-model', assessment: 'ready',
    estimated_tokens: 75_000, context_window_tokens: 100_000 })
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({ gateway, socketFactory: () => socket as unknown as WebSocket })
  controller.start()
  try {
    await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
    socket.message({ type: 'snapshot', revision: 0, sessions: [agentSessionFixture()], active_runs: [] })
    socket.message({ type: 'upsert', revision: 1, run: agentRunFixture({ status: 'completed' }) })
    controller.setContextCompressionPending('ags-session', true)
    for (const [index, tokens] of [50_000, 80_000].entries()) {
      const previous = controller.getSnapshot().session_contexts['ags-session']!.value!
      const response = deferred<AgentSessionContext>()
      gateway.contextImpl = async () => response.promise
      const calls = gateway.contextCalls
      const event = { type: 'upsert', revision: index * 2 + 2, run_event: {
        id: `terminal-context-${index}`, run_id: 'agr-run', generation: 1, sequence: index + 1,
        kind: 'context_usage', created_at: agentFixtureTime, payload: { context_usage: {
          estimated_tokens: tokens, context_window_tokens: 100_000, estimated: true,
          warning: true, compression_available: false, compression_status: 'unavailable', basis: 'provider_usage',
        } },
      } }
      socket.message(event)
      assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value, previous)
      assert.equal(controller.getSnapshot().session_contexts['ags-session']?.compression_pending, true)
      assert.equal(gateway.contextCalls, calls + 1)
      socket.message({ ...event, revision: index * 2 + 3 })
      assert.equal(gateway.contextCalls, calls + 1, '重复终态事件不重复回查')
      response.resolve(contextFixture({ model_id: 'apm-model', assessment: 'ready',
        estimated_tokens: index === 0 ? 77_000 : 80_000, context_window_tokens: 100_000,
        compression_available: false, compression_status: 'unknown',
      }))
      await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
      assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.estimated_tokens, index === 0 ? 77_000 : 80_000)
      assert.equal(controller.getSnapshot().session_contexts['ags-session']?.compression_pending, true)
    }
  } finally {
    controller.close()
  }
})

test('待评估时旧任务参考事件不取消当前模型请求，成功与失败都能正确收口', async () => {
  for (const fail of [false, true]) {
    const gateway = new FakeGateway()
    const socket = new FakeSocket()
    const controller = new AgentWorkspaceController({ gateway, socketFactory: () => socket as unknown as WebSocket })
    controller.start()
    try {
      await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
      socket.message({ type: 'snapshot', revision: 0, sessions: [agentSessionFixture()], active_runs: [] })
      socket.message({ type: 'upsert', revision: 1, run: agentRunFixture({ status: 'completed' }) })
      const pending = deferred<AgentSessionContext>()
      gateway.contextImpl = async () => pending.promise
      await controller.updateSession('ags-session', {
        ...sessionInput(), model_id: 'apm-next', archived: false, expected_revision: 1,
      })
      controller.setContextCompressionPending('ags-session', true)
      socket.message({ type: 'upsert', revision: 2, run_event: {
        id: 'are-context', run_id: 'agr-run', generation: 1, sequence: 1, kind: 'context_usage',
        created_at: agentFixtureTime, payload: { context_usage: {
          estimated_tokens: 75_000, context_window_tokens: 100_000, estimated: true,
          warning: true, compression_available: false, compression_status: 'unavailable', basis: 'provider_usage',
        } },
      } })
      assert.equal(gateway.contextSignals[1]?.aborted, false)
      assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.assessment, 'pending')
      assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.last_snapshot?.estimated_tokens, 75_000)
      if (fail) pending.reject(new Error('NETWORK_ERROR'))
      else pending.resolve(contextFixture({
        model_id: 'apm-next', assessment: 'pending', estimated_tokens: 0, context_window_tokens: 200_000,
        warning: false, compression_available: false, compression_status: 'unknown',
      }))
      await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === (fail ? 'error' : 'ready'))
      assert.equal(controller.getSnapshot().session_contexts['ags-session']?.compression_pending, true)
      assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.assessment, 'pending')
      if (!fail) assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.context_window_tokens, 200_000)
    } finally {
      controller.close()
    }
  }
})

test('消息分页拒绝跨页重复的本轮 Run 用量', async () => {
  const gateway = new FakeGateway()
  const turnUsage = {
    run_id: 'agr-duplicate-usage',
    usage: {
      input_tokens: 8,
      cache_read_tokens: 2,
      cache_write_tokens: 1,
      output_tokens: 3,
      reasoning_tokens: 1,
      total_tokens: 14,
      estimated: false,
    },
  }
  gateway.messagesImpl = async (_sessionId, options) => options.afterSequence === 0
    ? {
        items: [agentMessageFixture({
          id: 'agm-first', status: 'completed', sequence: 1, turn_usage: turnUsage,
        })],
        next_after_sequence: 1,
      }
    : {
        items: [agentMessageFixture({
          id: 'agm-second', status: 'completed', sequence: 2, turn_usage: turnUsage,
        })],
      }
  const controller = startedController(gateway)

  await waitFor(() => controller.getSnapshot().error_code === 'AGENT_MESSAGE_TURN_USAGE_DUPLICATE')

  assert.equal(controller.getSnapshot().phase, 'degraded')
  controller.close()
})

test('WebSocket 外部变更会话模型后重启已加载的上下文水合', async () => {
  for (const eventType of ['snapshot', 'upsert'] as const) {
    const gateway = new FakeGateway()
    const socket = new FakeSocket()
    const controller = new AgentWorkspaceController({
      gateway,
      socketFactory: () => socket as unknown as WebSocket,
    })
    controller.start()
    await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
    socket.message({
      type: 'snapshot', revision: 0,
      sessions: [agentSessionFixture()], active_runs: [],
    })
    const pending = deferred<AgentSessionContext>()
    gateway.contextImpl = async () => pending.promise

    socket.message(eventType === 'snapshot'
      ? {
          type: 'snapshot', revision: 1,
          sessions: [agentSessionFixture({
            model_id: 'apm-external-model',
            revision: 2,
          })],
          active_runs: [],
        }
      : {
          type: 'upsert', revision: 1,
          session: agentSessionFixture({
            model_id: 'apm-external-model',
            revision: 2,
          }),
        })

    assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.assessment, 'pending', eventType)
    assert.equal(controller.getSnapshot().session_contexts['ags-session']?.value?.last_snapshot?.context_window_tokens, 32_768, eventType)
    pending.resolve(contextFixture({ model_id: 'apm-external-model', assessment: 'pending', context_window_tokens: 65_536,
      estimated_tokens: 0, warning: false, compression_available: false, compression_status: 'unknown' }))
    await waitFor(() => (
      controller.getSnapshot().session_contexts['ags-session']?.value?.context_window_tokens === 65_536
    ))
    assert.equal(gateway.contextCalls, 2, eventType)
    controller.close()
  }
})

test('排队响应晚于 WebSocket 派发事件时不会重新插入幽灵消息', async () => {
  const gateway = new FakeGateway()
  const pending = deferred<AgentQueuedTurn>()
  gateway.enqueueTurnImpl = async () => pending.promise
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })
  controller.start()
  await waitFor(() => controller.getSnapshot().selected_session_id === 'ags-session')
  socket.open()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
    queued_turns: [], queue_state: queueStateFixture(),
  })
  await waitFor(() => controller.getSnapshot().active_run_ids['ags-session'] === 'agr-run')

  const operation = controller.enqueueTurn('ags-session', '下一步检查')
  await waitFor(() => gateway.enqueueTurnRequests.length === 1)
  const turn = queuedTurnFixture({
    client_request_id: gateway.enqueueTurnRequests[0]!.input.client_request_id,
  })
  socket.message({ type: 'upsert', revision: 1, queued_turn: turn })
  socket.message({
    type: 'removed', revision: 2, entity: 'queued_turn',
    id: turn.id, session_id: turn.session_id,
  })
  const hydrationCalls = gateway.queuedTurnCalls
  pending.resolve(turn)
  await operation

  await waitFor(() => gateway.queuedTurnCalls > hydrationCalls)
  assert.deepEqual(controller.getSnapshot().queued_turns['ags-session'] ?? [], [])
  controller.close()
})

test('入队传输失败后使用同一 client_request_id 重试', async () => {
  const gateway = new FakeGateway()
  let attempts = 0
  gateway.enqueueTurnImpl = async (_sessionId, input) => {
    attempts += 1
    if (attempts === 1) throw new Error('NETWORK_ERROR')
    return queuedTurnFixture({ client_request_id: input.client_request_id })
  }
  const socket = new FakeSocket()
  let requestSequence = 0
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
    newClientRequestID: () => `request-retry-${++requestSequence}`,
  })
  controller.start()
  await waitFor(() => controller.getSnapshot().selected_session_id === 'ags-session')
  socket.open()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
    queued_turns: [], queue_state: queueStateFixture(),
  })
  await waitFor(() => controller.getSnapshot().active_run_ids['ags-session'] === 'agr-run')

  await assert.rejects(controller.enqueueTurn('ags-session', '保持幂等', ['aga-one']))
  await controller.enqueueTurn('ags-session', '保持幂等', ['aga-one'])

  assert.equal(gateway.enqueueTurnRequests.length, 2)
  assert.equal(
    gateway.enqueueTurnRequests[0]!.input.client_request_id,
    gateway.enqueueTurnRequests[1]!.input.client_request_id,
  )
  assert.equal(requestSequence, 1)
  controller.close()
})

test('入队回执丢失时自动使用同一 client_request_id 幂等确认', async () => {
  const gateway = new FakeGateway()
  let attempts = 0
  gateway.enqueueTurnImpl = async (_sessionId, input) => {
    attempts += 1
    if (attempts === 1) {
      throw Object.assign(new Error('response lost'), { code: 'NETWORK_ERROR' })
    }
    return queuedTurnFixture({ client_request_id: input.client_request_id })
  }
  const socket = new FakeSocket()
  let requestSequence = 0
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
    newClientRequestID: () => `request-recover-${++requestSequence}`,
  })
  controller.start()
  await waitFor(() => controller.getSnapshot().selected_session_id === 'ags-session')
  socket.open()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
    queued_turns: [], queue_state: queueStateFixture(),
  })
  await waitFor(() => controller.getSnapshot().active_run_ids['ags-session'] === 'agr-run')

  await controller.enqueueTurn('ags-session', '确认已提交的消息')

  assert.equal(gateway.enqueueTurnRequests.length, 2)
  assert.equal(
    gateway.enqueueTurnRequests[0]!.input.client_request_id,
    gateway.enqueueTurnRequests[1]!.input.client_request_id,
  )
  assert.equal(requestSequence, 1)
  assert.equal(controller.getSnapshot().queued_turns['ags-session']?.length, 1)
  controller.close()
})

test('手工整理请求只绑定第一条成功持久化的排队消息', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })
  controller.start()
  await waitFor(() => controller.getSnapshot().session_contexts['ags-session']?.phase === 'ready')
  controller.setContextCompressionPending('ags-session', true)
  socket.open()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
    queued_turns: [], queue_state: queueStateFixture(),
  })
  await waitFor(() => controller.getSnapshot().active_run_ids['ags-session'] === 'agr-run')

  await controller.enqueueTurn('ags-session', '先整理上下文')
  await controller.enqueueTurn('ags-session', '继续处理')

  assert.equal(gateway.enqueueTurnRequests[0]?.input.force_context_compression, true)
  assert.equal(gateway.enqueueTurnRequests[1]?.input.force_context_compression, false)
  assert.equal(controller.getSnapshot().session_contexts['ags-session']?.compression_pending, false)
  controller.close()
})

test('继续队列的迟到响应不会回退更高 QueueState revision', async () => {
  const gateway = new FakeGateway()
  const pending = deferred<AgentQueueState>()
  const turn = queuedTurnFixture()
  gateway.queuedTurnsImpl = async () => ({
    items: [turn],
    queue_state: queueStateFixture({ state: 'paused', revision: 3 }),
  })
  gateway.resumeQueueImpl = async () => pending.promise
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })
  controller.start()
  await waitFor(() => controller.getSnapshot().selected_session_id === 'ags-session')
  socket.open()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [], queued_turns: [turn],
    queue_state: queueStateFixture({ state: 'paused', revision: 3 }),
  })
  await waitFor(() => controller.getSnapshot().queue_states['ags-session']?.revision === 3)

  const operation = controller.resumeQueue('ags-session')
  socket.message({
    type: 'upsert', revision: 1,
    queue_state: queueStateFixture({ state: 'running', revision: 5 }),
  })
  assert.equal(controller.getSnapshot().queue_states['ags-session']?.revision, 5)
  pending.resolve(queueStateFixture({ state: 'running', revision: 4 }))
  await operation

  assert.equal(controller.getSnapshot().queue_states['ags-session']?.revision, 5)
  controller.close()
})

test('非队列 WebSocket 增量不会使运行中的队列水合作废', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })
  controller.start()
  await waitFor(() => controller.getSnapshot().selected_session_id === 'ags-session')
  socket.open()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
    queued_turns: [], queue_state: queueStateFixture(),
  })
  await waitFor(() => controller.getSnapshot().snapshot_complete)
  await waitFor(() => gateway.queuedTurnCalls >= 2)

  const pending = deferred<AgentQueuedTurnPage>()
  gateway.queuedTurnsImpl = async () => pending.promise
  const hydrationCalls = gateway.queuedTurnCalls
  controller.selectSession('ags-session')
  await waitFor(() => gateway.queuedTurnCalls > hydrationCalls)
  socket.message({
    type: 'upsert', revision: 1,
    run: agentRunFixture({ status: 'running', revision: 2 }),
  })
  const turn = queuedTurnFixture()
  pending.resolve({ items: [turn], queue_state: queueStateFixture() })

  await waitFor(() => controller.getSnapshot().queued_turns['ags-session']?.[0]?.id === turn.id)
  controller.close()
})

test('队列 WebSocket 增量会使较早开始的列表水合作废', async () => {
  const gateway = new FakeGateway()
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })
  controller.start()
  await waitFor(() => controller.getSnapshot().selected_session_id === 'ags-session')
  socket.open()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [agentRunFixture()],
    queued_turns: [], queue_state: queueStateFixture(),
  })
  await waitFor(() => controller.getSnapshot().snapshot_complete)
  await waitFor(() => gateway.queuedTurnCalls >= 2)

  const pending = deferred<AgentQueuedTurnPage>()
  gateway.queuedTurnsImpl = async () => pending.promise
  const hydrationCalls = gateway.queuedTurnCalls
  controller.selectSession('ags-session')
  await waitFor(() => gateway.queuedTurnCalls > hydrationCalls)
  const current = queuedTurnFixture({ id: 'agt-current', revision: 2 })
  socket.message({ type: 'upsert', revision: 1, queued_turn: current })
  pending.resolve({
    items: [queuedTurnFixture({ id: 'agt-stale' })],
    queue_state: queueStateFixture(),
  })

  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(
    controller.getSnapshot().queued_turns['ags-session']?.map(({ id }) => id),
    ['agt-current'],
  )
  controller.close()
})

test('移动排队消息使用源和目标 revision，并合并后端返回的单调顺序变更', async () => {
  const first = queuedTurnFixture({ id: 'agq-first', queue_sequence: 1, revision: 2 })
  const second = queuedTurnFixture({ id: 'agq-second', queue_sequence: 2, revision: 4 })
  const gateway = new FakeGateway()
  gateway.moveQueuedTurnImpl = async () => ({
    items: [
      { id: second.id, queue_sequence: 1, revision: 5, updated_at: '2026-09-01T00:00:01Z' },
      { id: first.id, queue_sequence: 2, revision: 3, updated_at: '2026-09-01T00:00:01Z' },
    ],
  })
  const { controller } = await startControllerWithQueue(gateway, [first, second])

  await controller.moveQueuedTurn('ags-session', second.id, first.id, 'before')

  assert.deepEqual(gateway.moveQueuedTurnRequests, [{
    id: second.id,
    input: {
      expected_revision: 4,
      target_turn_id: first.id,
      target_expected_revision: 2,
      placement: 'before',
    },
  }])
  assert.deepEqual(
    controller.getSnapshot().queued_turns['ags-session']?.map(({ id, queue_sequence, revision }) => ({
      id, queue_sequence, revision,
    })),
    [
      { id: second.id, queue_sequence: 1, revision: 5 },
      { id: first.id, queue_sequence: 2, revision: 3 },
    ],
  )
  controller.close()
})

test('移动请求在途收到队列删除事件时放弃局部响应并重新读取权威队列', async () => {
  const first = queuedTurnFixture({ id: 'agq-first', queue_sequence: 1 })
  const second = queuedTurnFixture({ id: 'agq-second', queue_sequence: 2 })
  const concurrent = queuedTurnFixture({ id: 'agq-concurrent', queue_sequence: 3 })
  const gateway = new FakeGateway()
  const pending = deferred<Awaited<ReturnType<AgentWorkspaceGateway['moveQueuedTurn']>>>()
  gateway.moveQueuedTurnImpl = async () => pending.promise
  const { controller, socket } = await startControllerWithQueue(gateway, [first, second])

  const operation = controller.moveQueuedTurn('ags-session', first.id, second.id, 'after')
  await waitFor(() => gateway.moveQueuedTurnRequests.length === 1)
  socket.message({
    type: 'removed', revision: 1, entity: 'queued_turn',
    id: first.id, session_id: first.session_id,
  })
  gateway.queuedTurnsImpl = async () => ({
    items: [second, concurrent], queue_state: queueStateFixture(),
  })
  const hydrationCalls = gateway.queuedTurnCalls
  pending.resolve({
    items: [
      { id: second.id, queue_sequence: 1, revision: 2, updated_at: '2026-09-01T00:00:01Z' },
      { id: first.id, queue_sequence: 2, revision: 2, updated_at: '2026-09-01T00:00:01Z' },
    ],
  })
  await operation

  assert.ok(gateway.queuedTurnCalls > hydrationCalls)
  assert.deepEqual(
    controller.getSnapshot().queued_turns['ags-session']?.map(({ id }) => id),
    [second.id, concurrent.id],
  )
  controller.close()
})

test('移动响应包含本地缺失项或产生重复 sequence 时重新水合', async () => {
  const scenarios = [
    {
      name: 'missing item',
      items: [{ id: 'agq-missing', queue_sequence: 1, revision: 2, updated_at: '2026-09-01T00:00:01Z' }],
    },
    {
      name: 'duplicate sequence',
      items: [{ id: 'agq-first', queue_sequence: 2, revision: 2, updated_at: '2026-09-01T00:00:01Z' }],
    },
  ]
  for (const scenario of scenarios) {
    const first = queuedTurnFixture({ id: 'agq-first', queue_sequence: 1 })
    const second = queuedTurnFixture({ id: 'agq-second', queue_sequence: 2 })
    const gateway = new FakeGateway()
    gateway.moveQueuedTurnImpl = async () => ({ items: scenario.items })
    const { controller } = await startControllerWithQueue(gateway, [first, second])
    gateway.queuedTurnsImpl = async () => ({
      items: [
        { ...second, queue_sequence: 1, revision: 2 },
        { ...first, queue_sequence: 2, revision: 2 },
      ],
      queue_state: queueStateFixture(),
    })
    const hydrationCalls = gateway.queuedTurnCalls

    await controller.moveQueuedTurn('ags-session', first.id, second.id, 'after')

    assert.ok(gateway.queuedTurnCalls > hydrationCalls, scenario.name)
    assert.deepEqual(
      controller.getSnapshot().queued_turns['ags-session']?.map(({ id }) => id),
      [second.id, first.id],
      scenario.name,
    )
    controller.close()
  }
})

test('移动 revision 冲突时先恢复权威顺序再向调用方保留原错误', async () => {
  const first = queuedTurnFixture({ id: 'agq-first', queue_sequence: 1 })
  const second = queuedTurnFixture({ id: 'agq-second', queue_sequence: 2 })
  const gateway = new FakeGateway()
  const conflict = Object.assign(new Error('revision conflict'), { code: 'AGENT_REVISION_CONFLICT' })
  gateway.moveQueuedTurnImpl = async () => { throw conflict }
  const { controller } = await startControllerWithQueue(gateway, [first, second])
  gateway.queuedTurnsImpl = async () => ({
    items: [
      { ...second, queue_sequence: 1, revision: 2 },
      { ...first, queue_sequence: 2, revision: 2 },
    ],
    queue_state: queueStateFixture(),
  })
  const hydrationCalls = gateway.queuedTurnCalls

  await assert.rejects(
    controller.moveQueuedTurn('ags-session', first.id, second.id, 'after'),
    (error: unknown) => error === conflict,
  )

  assert.ok(gateway.queuedTurnCalls > hydrationCalls)
  assert.deepEqual(
    controller.getSnapshot().queued_turns['ags-session']?.map(({ id }) => id),
    [second.id, first.id],
  )
  controller.close()
})

test('队列分页因并发重排发生 revision 冲突时从首页有限重试', async () => {
  const initial = queuedTurnFixture({ id: 'agq-initial', queue_sequence: 1 })
  const authoritative = queuedTurnFixture({ id: 'agq-authoritative', queue_sequence: 1, revision: 2 })
  const gateway = new FakeGateway()
  const { controller } = await startControllerWithQueue(gateway, [initial])
  let calls = 0
  gateway.queuedTurnsImpl = async (_sessionId, options) => {
    calls += 1
    if (calls === 1) {
      assert.equal(options?.cursor, undefined)
      return { items: [initial], next_cursor: 'stale-cursor' }
    }
    if (calls === 2) {
      assert.equal(options?.cursor, 'stale-cursor')
      throw Object.assign(new Error('revision conflict'), { code: 'AGENT_REVISION_CONFLICT' })
    }
    assert.equal(options?.cursor, undefined)
    return { items: [authoritative], queue_state: queueStateFixture() }
  }

  controller.selectSession('ags-session')
  await waitFor(() => (
    controller.getSnapshot().queued_turns['ags-session']?.[0]?.id === authoritative.id
  ))

  assert.equal(calls, 3)
  controller.close()
})

test('队列分页拒绝跨页重复 ID 或 sequence', async () => {
  const first = queuedTurnFixture({ id: 'agq-first', queue_sequence: 1 })
  const duplicateSequence = queuedTurnFixture({ id: 'agq-second', queue_sequence: 1 })
  const gateway = new FakeGateway()
  const { controller } = await startControllerWithQueue(gateway, [first])
  gateway.queuedTurnsImpl = async (_sessionId, options) => options?.cursor
    ? { items: [duplicateSequence], queue_state: queueStateFixture() }
    : { items: [first], next_cursor: 'next-page' }

  controller.selectSession('ags-session')
  await waitFor(() => controller.getSnapshot().error_code === 'AGENT_QUEUE_PAGE_INVALID')

  assert.equal(controller.getSnapshot().phase, 'degraded')
  assert.deepEqual(controller.getSnapshot().queued_turns['ags-session']?.map(({ id }) => id), [first.id])
  controller.close()
})

test('会话元数据回执保留草稿、上下文和压缩预约，且不覆盖更高版本', async () => {
  const gateway = new FakeGateway()
  const { controller, socket } = await startControllerWithQueue(gateway, [])
  await controller.reloadContext('ags-session')
  controller.updateDraft('ags-session', '尚未发送的草稿')
  controller.setContextCompressionPending('ags-session', true)
  const context = controller.getSnapshot().session_contexts['ags-session']
  const pending = deferred<AgentSession>()
  gateway.updateSessionMetadata = async () => pending.promise
  const mutation = controller.updateSessionMetadata('ags-session', { title: '旧回执', expected_revision: 1 })
  socket.message({ type: 'upsert', revision: 1, session: agentSessionFixture({ title: '并发新标题', revision: 3, pinned: true }) })
  pending.resolve(agentSessionFixture({ title: '旧回执', revision: 2 }))
  await mutation
  assert.equal(controller.getSnapshot().sessions[0]?.title, '并发新标题')
  assert.equal(controller.getSnapshot().drafts['ags-session']?.text, '尚未发送的草稿')
  assert.equal(controller.getSnapshot().session_contexts['ags-session'], context)
  controller.close()
})

test('运行中改名不会占用停止通道，删除事件后迟到的改名不能复活会话', async () => {
  const gateway = new FakeGateway()
  const { controller, socket } = await startControllerWithQueue(gateway, [])
  socket.message({ type: 'upsert', revision: 1, run: agentRunFixture({ status: 'running' }) })
  const pending = deferred<AgentSession>()
  gateway.updateSessionMetadata = async () => pending.promise
  const mutation = controller.updateSessionMetadata('ags-session', { title: '新标题', expected_revision: 1 })
  await controller.stopActiveRun()
  assert.equal(gateway.stopped.length, 1)
  socket.message({ type: 'removed', revision: 2, entity: 'session', id: 'ags-session' })
  pending.resolve(agentSessionFixture({ title: '新标题', revision: 2 }))
  await mutation
  assert.equal(controller.getSnapshot().sessions.length, 0)
  controller.close()
})

test('重连快照移除会话后旧管理回执不能复活实体，后续显式恢复仍可合并', async (context) => {
  for (const operation of ['metadata', 'pin', 'move'] as const) await context.test(operation, async (subtest) => {
    const gateway = new FakeGateway()
    const { controller, socket } = await startControllerWithQueue(gateway, [])
    subtest.after(() => controller.close())
    const pending = deferred<AgentSession>()
    gateway.updateSessionMetadata = async () => pending.promise
    gateway.moveSessionPin = async () => ({ items: [await pending.promise] })
    gateway.moveSession = async () => ({ items: [await pending.promise] })
    const input = { expected_revision: 1, target_id: 'ags-target', target_expected_revision: 1, placement: 'after' as const }
    const mutation = operation === 'metadata'
      ? controller.updateSessionMetadata('ags-session', { title: '迟到标题', expected_revision: 1 })
      : operation === 'pin' ? controller.moveSessionPin('ags-session', input) : controller.moveSession('ags-session', input)
    gateway.sessionsImpl = async () => ({ items: [] })
    socket.message({ type: 'snapshot', revision: 1, sessions: [], active_runs: [] })
    pending.resolve(agentSessionFixture({ title: '迟到标题', revision: 2 }))
    await mutation
    assert.deepEqual(controller.getSnapshot().sessions, [])
    const restored = agentSessionFixture({ title: '主动恢复', revision: 4 })
    gateway.updateSessionMetadata = async () => restored
    await controller.updateSessionMetadata('ags-session', { archived: false, expected_revision: 3 })
    assert.deepEqual(controller.getSnapshot().sessions, [restored])
  })
})

test('恢复归档在途遇到重连快照时重新确认，既不复活删除实体也不丢失真实恢复', async (context) => {
  for (const stillExists of [false, true]) await context.test(String(stillExists), async (subtest) => {
    const gateway = new FakeGateway()
    const { controller, socket } = await startControllerWithQueue(gateway, [])
    subtest.after(() => controller.close())
    socket.message({ type: 'snapshot', revision: 1, sessions: [], active_runs: [] })
    const pending = deferred<AgentSession>()
    gateway.updateSessionMetadata = async () => pending.promise
    const restoring = controller.updateSessionMetadata('ags-session', { archived: false, expected_revision: 2 })
    const restored = agentSessionFixture({ title: '恢复回执', revision: 3 })
    gateway.sessionsImpl = async () => ({ items: stillExists ? [restored] : [] })
    socket.message({ type: 'snapshot', revision: 2, sessions: [], active_runs: [] })
    pending.resolve(restored)
    assert.equal(await restoring, restored)
    assert.deepEqual(controller.getSnapshot().sessions, stillExists ? [restored] : [])
  })
})

test('分组快照移除后，迟到的改名回执不能复活已解散分组', async () => {
  const gateway = new FakeGateway()
  const { controller, socket } = await startControllerWithQueue(gateway, [])
  const group: AgentSessionGroup = { id: 'asg-group', name: '分组', sort_order: 0, revision: 1, created_at: agentFixtureTime, updated_at: agentFixtureTime }
  socket.message({ type: 'upsert', revision: 1, session_group: group })
  const pending = deferred<AgentSessionGroup>()
  gateway.updateSessionGroup = async () => pending.promise
  const mutation = controller.updateSessionGroup(group.id, '旧回执', 1)
  socket.message({ type: 'snapshot', revision: 2, session_groups: [], sessions: [agentSessionFixture()], active_runs: [] })
  pending.resolve({ ...group, name: '旧回执', revision: 2 })
  await mutation
  assert.deepEqual(controller.getSnapshot().session_groups, [])
  controller.close()
})

test('权威分组重新出现后清除旧缺失标记，不再阻止后续正常改名回执', async (context) => {
  for (const confirmation of ['upsert', 'snapshot', 'reload'] as const) await context.test(confirmation, async (subtest) => {
    const gateway = new FakeGateway()
    const { controller, socket } = await startControllerWithQueue(gateway, [])
    subtest.after(() => controller.close())
    const group = await controller.createSessionGroup('原名称')
    socket.message({ type: 'snapshot', revision: 1, sessions: [agentSessionFixture()], session_groups: [], active_runs: [] })
    if (confirmation === 'upsert') socket.message({ type: 'upsert', revision: 2, session_group: group })
    else if (confirmation === 'snapshot') socket.message({ type: 'snapshot', revision: 2, sessions: [agentSessionFixture()], session_groups: [group], active_runs: [] })
    else await controller.reloadSessionGroups()
    assert.deepEqual(controller.getSnapshot().session_groups, [group])
    await controller.updateSessionGroup(group.id, '新名称', group.revision)
    assert.equal(controller.getSnapshot().session_groups[0]?.name, '新名称')
  })
})

test('旧分组查询不能覆盖期间由 HTTP 保存的新版本或新分组', async () => {
  const gateway = new FakeGateway()
  const { controller } = await startControllerWithQueue(gateway, [])
  await controller.createSessionGroup('原名称')
  const pending = deferred<{ items: AgentSessionGroup[] }>()
  gateway.sessionGroups = async () => pending.promise
  const reading = controller.reloadSessionGroups()
  await controller.updateSessionGroup('asg-group', '已保存名称', 1)
  pending.resolve({ items: gateway.groups })
  await reading
  assert.equal(controller.getSnapshot().session_groups[0]?.name, '已保存名称')
  assert.equal(controller.getSnapshot().session_groups[0]?.revision, 2)
  controller.close()
})

test('旧会话列表不能覆盖期间通过 HTTP 保存的元数据', async () => {
  const gateway = new FakeGateway()
  const { controller } = await startControllerWithQueue(gateway, [])
  const pending = deferred<AgentSessionPage>()
  gateway.sessionsImpl = async () => pending.promise
  const reading = controller.reload()
  await controller.updateSessionMetadata('ags-session', { title: '已保存名称', pinned: true, expected_revision: 1 })
  pending.resolve({ items: [agentSessionFixture()] })
  await reading
  assert.equal(controller.getSnapshot().sessions[0]?.title, '已保存名称')
  assert.equal(controller.getSnapshot().sessions[0]?.pinned, true)
  controller.close()
})

test('创建回执跨过已删除该组的快照时回查真实成员资格', async () => {
  const gateway = new FakeGateway()
  const { controller, socket } = await startControllerWithQueue(gateway, [])
  const pending = deferred<AgentSessionGroup>()
  gateway.createSessionGroup = async () => pending.promise
  const creating = controller.createSessionGroup('很快被另一窗口解散')
  socket.message({ type: 'snapshot', revision: 1, session_groups: [], sessions: [agentSessionFixture()], active_runs: [] })
  pending.resolve({ id: 'asg-removed', name: '很快被另一窗口解散', sort_order: 0, revision: 1, created_at: agentFixtureTime, updated_at: agentFixtureTime })
  await creating
  assert.deepEqual(controller.getSnapshot().session_groups, [])
  controller.close()
})

test('HTTP 删除先完成后，迟到的完整置顶列表不能复活已删除会话', async () => {
  const gateway = new FakeGateway()
  const { controller } = await startControllerWithQueue(gateway, [])
  const pending = deferred<{ items: AgentSession[] }>()
  gateway.moveSessionPin = async () => pending.promise
  const moving = controller.moveSessionPin('ags-other', { expected_revision: 1, target_id: 'ags-third', target_expected_revision: 1, placement: 'before' })
  gateway.sessionsImpl = async () => ({ items: [] })
  await controller.deleteSession('ags-session', 1)
  pending.resolve({ items: [agentSessionFixture({ pinned: true, pin_order: 0, revision: 2 })] })
  await moving
  assert.equal(controller.getSnapshot().sessions.length, 0)
  controller.close()
})

test('旧服务缺少持久位置时按真实活动排序，管理更新时间不影响选中会话', async () => {
  const gateway = new FakeGateway()
  const { controller, socket } = await startControllerWithQueue(gateway, [])
  const recent = agentSessionFixture({ id: 'ags-recent', last_activity_at: '2026-09-05T01:00:00Z', updated_at: '2026-09-05T01:00:00Z' })
  socket.message({ type: 'snapshot', revision: 1, sessions: [agentSessionFixture({ last_activity_at: agentFixtureTime }), recent], active_runs: [] })
  controller.selectSession('ags-session')
  socket.message({ type: 'upsert', revision: 2, session: agentSessionFixture({ title: '改名不跳位', revision: 2, last_activity_at: agentFixtureTime, updated_at: '2026-09-06T01:00:00Z' }) })
  assert.equal(controller.getSnapshot().sessions[0]?.id, 'ags-recent')
  assert.equal(controller.getSnapshot().selected_session_id, 'ags-session')
  controller.close()
})

test('会话拖动回执保留上下文与草稿，较新标题和聊天活动不会打乱持久顺序', async () => {
  const gateway = new FakeGateway()
  const { controller, socket } = await startControllerWithQueue(gateway, [])
  await controller.reloadContext('ags-session')
  controller.setContextCompressionPending('ags-session', true)
  controller.updateDraft('ags-session', '尚未发送')
  const context = controller.getSnapshot().session_contexts['ags-session']
  const pending = deferred<{ items: AgentSession[] }>()
  gateway.moveSession = async () => pending.promise
  const moving = controller.moveSession('ags-session', { expected_revision: 1, target_id: 'ags-target', target_expected_revision: 1, placement: 'after' })
  socket.message({ type: 'upsert', revision: 1, session: agentSessionFixture({ title: '最新标题', sort_order: 1, revision: 3 }) })
  pending.resolve({ items: [
    agentSessionFixture({ title: '旧移动回执', sort_order: 1, revision: 2 }),
    agentSessionFixture({ id: 'ags-target', sort_order: 2, revision: 2 }),
  ] })
  await moving
  socket.message({ type: 'upsert', revision: 2, session: agentSessionFixture({ title: '最新标题', sort_order: 1, revision: 4, last_activity_at: '2026-09-06T01:00:00Z' }) })
  assert.deepEqual(controller.getSnapshot().sessions.map(({ id }) => id), ['ags-target', 'ags-session'])
  assert.equal(controller.getSnapshot().sessions[1]?.title, '最新标题')
  assert.equal(controller.getSnapshot().drafts['ags-session']?.text, '尚未发送')
  assert.equal(controller.getSnapshot().session_contexts['ags-session'], context)
  controller.close()
})

test('分组创建已提交后补读失败仍返回成功，重试读取不会重复创建', async (context) => {
  const gateway = new FakeGateway()
  const { controller, socket } = await startControllerWithQueue(gateway, [])
  context.after(() => controller.close())
  await controller.reload()
  const pending = deferred<AgentSessionGroup>()
  const saved: AgentSessionGroup = { id: 'asg-created', name: '已保存分组', sort_order: 0, revision: 1, created_at: agentFixtureTime, updated_at: agentFixtureTime }
  let writes = 0
  let reads = 0
  gateway.createSessionGroup = async () => { writes += 1; return pending.promise }
  gateway.sessionGroups = async () => {
    reads += 1
    throw new AgentWorkspaceControllerError('AGENT_GROUP_REFRESH_FAILED')
  }

  const creating = controller.createSessionGroup(saved.name)
  socket.message({ type: 'snapshot', revision: 1, session_groups: [], sessions: [agentSessionFixture()], active_runs: [] })
  gateway.groups = [saved]
  pending.resolve(saved)

  assert.equal(await creating, saved)
  assert.equal(writes, 1)
  assert.equal(reads, 1)
  assert.deepEqual(controller.getSnapshot().session_groups, [])
  assert.equal(controller.getSnapshot().phase, 'degraded')
  assert.equal(controller.getSnapshot().error_code, 'AGENT_GROUP_REFRESH_FAILED')
  gateway.sessionGroups = async () => { reads += 1; return { items: gateway.groups } }
  await controller.reload()
  assert.equal(writes, 1)
  assert.equal(reads, 2)
  assert.deepEqual(controller.getSnapshot().session_groups, [saved])
  assert.equal(controller.getSnapshot().phase, 'ready')
  assert.equal(controller.getSnapshot().error_code, undefined)
})

test('不同会话并发删除时，较新补读取消旧补读不会误报已提交删除失败', async (context) => {
  const gateway = new FakeGateway()
  const { controller, socket } = await startControllerWithQueue(gateway, [])
  context.after(() => controller.close())
  await controller.reload()
  const other = agentSessionFixture({ id: 'ags-other' })
  socket.message({ type: 'snapshot', revision: 1, sessions: [agentSessionFixture(), other], active_runs: [] })
  const pending = deferred<AgentSessionPage>()
  let writes = 0
  let reads = 0
  let firstSignal: AbortSignal | undefined
  gateway.deleteSession = async () => { writes += 1 }
  gateway.sessionsImpl = async (options) => {
    reads += 1
    if (reads === 1) {
      firstSignal = options.signal
      return abortable(pending, options.signal)
    }
    return { items: [] }
  }

  const first = controller.deleteSession('ags-session', 1)
  await waitFor(() => reads === 1)
  const second = controller.deleteSession(other.id, other.revision)
  await Promise.all([first, second])

  assert.equal(firstSignal?.aborted, true)
  assert.equal(writes, 2)
  assert.equal(reads, 2)
  assert.deepEqual(controller.getSnapshot().sessions, [])
  assert.equal(controller.getSnapshot().phase, 'ready')
  assert.equal(controller.getSnapshot().error_code, undefined)
})

test('解散分组已提交后等待全部补读，局部失败可通过重新加载恢复', async (context) => {
  for (const failingRead of ['groups', 'sessions'] as const) await context.test(failingRead, async (subtest) => {
    const gateway = new FakeGateway()
    const { controller } = await startControllerWithQueue(gateway, [])
    subtest.after(() => controller.close())
    await controller.reload()
    const group = await controller.createSessionGroup('待解散分组')
    const member = agentSessionFixture({ group_id: group.id, revision: 2 })
    gateway.sessionsImpl = async () => ({ items: [member] })
    await controller.reload()
    const updated = { ...member, group_id: undefined, revision: 3 }
    const groupRead = deferred<{ items: AgentSessionGroup[] }>()
    const sessionRead = deferred<AgentSessionPage>()
    const failure = new AgentWorkspaceControllerError(`AGENT_${failingRead.toUpperCase()}_REFRESH_FAILED`)
    let writes = 0
    gateway.deleteSessionGroup = async () => { writes += 1; gateway.groups = [] }
    gateway.sessionGroups = async () => {
      if (failingRead === 'groups') throw failure
      return groupRead.promise
    }
    gateway.sessionsImpl = async (options) => {
      if (failingRead === 'sessions') throw failure
      return abortable(sessionRead, options.signal)
    }

    let settled = false
    const deleting = controller.deleteSessionGroup(group.id, group.revision).then(
      () => { settled = true; return undefined },
      (error: unknown) => { settled = true; return error },
    )
    await settle()
    const completedBeforeOtherRead = settled
    groupRead.resolve({ items: [] })
    sessionRead.resolve({ items: [updated] })
    const error = await deleting

    assert.equal(error, undefined)
    assert.equal(completedBeforeOtherRead, false)
    assert.equal(writes, 1)
    assert.equal(controller.getSnapshot().phase, 'degraded')
    assert.equal(controller.getSnapshot().error_code, failure.code)
    assert.equal(controller.getSnapshot().sessions[0]?.revision, failingRead === 'sessions' ? 2 : 3)
    gateway.sessionGroups = async () => ({ items: gateway.groups })
    gateway.sessionsImpl = async () => ({ items: [updated] })
    await controller.reload()
    assert.equal(writes, 1)
    assert.deepEqual(controller.getSnapshot().session_groups, [])
    assert.equal(controller.getSnapshot().sessions[0]?.group_id, undefined)
    assert.equal(controller.getSnapshot().sessions[0]?.revision, 3)
    assert.equal(controller.getSnapshot().phase, 'ready')
    assert.equal(controller.getSnapshot().error_code, undefined)
  })
})

test('会话管理写入失败仍拒绝操作，不启动写后补读', async (context) => {
  const gateway = new FakeGateway()
  const { controller } = await startControllerWithQueue(gateway, [])
  context.after(() => controller.close())
  await controller.reload()
  const failure = new AgentWorkspaceControllerError('AGENT_REVISION_CONFLICT')
  let reads = 0
  gateway.sessionGroups = async () => { reads += 1; return { items: [] } }
  gateway.sessionsImpl = async () => { reads += 1; return { items: [] } }
  gateway.createSessionGroup = async () => { throw failure }
  gateway.deleteSession = async () => { throw failure }
  gateway.deleteSessionGroup = async () => { throw failure }

  await assert.rejects(controller.createSessionGroup('未保存'), (error) => error === failure)
  await assert.rejects(controller.deleteSession('ags-session', 1), (error) => error === failure)
  await assert.rejects(controller.deleteSessionGroup('asg-group', 1), (error) => error === failure)
  assert.equal(reads, 0)
  assert.equal(controller.getSnapshot().sessions[0]?.id, 'ags-session')
  assert.equal(controller.getSnapshot().phase, 'ready')
})

class FakeGateway implements AgentWorkspaceGateway {
  conversationSupported = false
  conversation?: AgentWorkspaceGateway['conversation']
  messageProcess?: AgentWorkspaceGateway['messageProcess']
  subscribeWorkspace?: AgentWorkspaceGateway['subscribeWorkspace']
  timelineSupported = false
  navigationSupported = false
  groups: AgentSessionGroup[] = []
  sessionGroups: AgentWorkspaceGateway['sessionGroups'] = async () => ({ items: this.groups })
  createSessionGroup: AgentWorkspaceGateway['createSessionGroup'] = async (name) => {
    const group = { id: 'asg-group', name, sort_order: 0, revision: 1, created_at: agentFixtureTime, updated_at: agentFixtureTime }
    this.groups.push(group)
    return group
  }
  updateSessionGroup: AgentWorkspaceGateway['updateSessionGroup'] = async (id, input) => {
    const group = this.groups.find((value) => value.id === id)
    assert.ok(group)
    return { ...group, name: input.name, revision: input.expected_revision + 1 }
  }
  deleteSessionGroup: AgentWorkspaceGateway['deleteSessionGroup'] = async (id) => { this.groups = this.groups.filter((group) => group.id !== id) }
  moveSessionGroup: AgentWorkspaceGateway['moveSessionGroup'] = async () => ({ items: this.groups })
  moveSessionPin: AgentWorkspaceGateway['moveSessionPin'] = async () => ({ items: [] })
  moveSession: AgentWorkspaceGateway['moveSession'] = async () => ({ items: [] })
  updateSessionMetadata: AgentWorkspaceGateway['updateSessionMetadata'] = async (id, input) => {
    const session = await this.session(id)
    return { ...session, ...input, revision: input.expected_revision + 1,
      archived_at: input.archived === undefined ? session.archived_at : input.archived ? agentFixtureTime : undefined }
  }
  readonly sessionSignals: AbortSignal[] = []
  readonly messageSignals: AbortSignal[] = []
  readonly contextSignals: AbortSignal[] = []
  readonly usageSignals: AbortSignal[] = []
  readonly runSignals: Array<AbortSignal | undefined> = []
  readonly runEventRequests: AgentRunEventListOptions[] = []
  readonly started: Array<{ run_id: string; generation: number }> = []
  readonly stopped: Array<{ run_id: string; generation: number }> = []
  readonly steered: Array<{ run_id: string; generation: number; message: string }> = []
  readonly stopRequests: Array<{
    id: string
    expectedRevision: number
    expectedGeneration: number
  }> = []
  readonly createRunRequests: AgentCreateRunInput[] = []
  readonly enqueueTurnRequests: Array<{
    sessionId: string
    input: Parameters<AgentWorkspaceGateway['enqueueTurn']>[1]
  }> = []
  readonly moveQueuedTurnRequests: Array<{
    id: string
    input: Parameters<AgentWorkspaceGateway['moveQueuedTurn']>[1]
  }> = []
  createRunImpl: (sessionId: string, input: AgentCreateRunInput) => Promise<AgentRun> = async () => (
    agentRunFixture()
  )
  runCalls = 0
  contextCalls = 0
  usageCalls = 0
  queuedTurnCalls = 0
  startResult: AgentRuntimeCommandResult | Promise<AgentRuntimeCommandResult> = commandResult(true)
  stopResult: AgentRuntimeCommandResult | Promise<AgentRuntimeCommandResult> = commandResult(true)
  stopRunImpl: (
    id: string,
    expectedRevision: number,
    expectedGeneration: number,
  ) => Promise<AgentRun> = async (_id, expectedRevision) => (
    agentRunFixture({ status: 'stopping', revision: expectedRevision + 1 })
  )
  sessionsImpl: (options: AgentSessionListOptions) => Promise<AgentSessionPage> = async (options) => {
    if (options.signal) this.sessionSignals.push(options.signal)
    return { items: [agentSessionFixture()] }
  }
  sessionImpl: (id: string, signal?: AbortSignal) => Promise<AgentSession> = async () => (
    agentSessionFixture()
  )
  messagesImpl: (sessionId: string, options: AgentMessageListOptions) => Promise<AgentMessagePage> = async (sessionId, options) => {
    assert.equal(sessionId, 'ags-session')
    if (options.signal) this.messageSignals.push(options.signal)
    return { items: [agentMessageFixture()] }
  }
  runImpl: (id: string, signal?: AbortSignal) => Promise<AgentRun> = async (id, signal) => {
    assert.equal(id, 'agr-run')
    this.runSignals.push(signal)
    this.runCalls += 1
    return agentRunFixture()
  }
  contextImpl: (sessionId: string, signal?: AbortSignal) => Promise<AgentSessionContext> = async () => contextFixture()
  usageImpl: (sessionId: string, signal?: AbortSignal) => Promise<AgentSessionUsage> = async (sessionId) => (
    usageFixture({ session_id: sessionId })
  )
  queuedTurnsImpl: AgentWorkspaceGateway['queuedTurns'] = async () => ({ items: [] })
  enqueueTurnImpl: AgentWorkspaceGateway['enqueueTurn'] = async (_sessionId, input) => (
    queuedTurnFixture({ client_request_id: input.client_request_id })
  )
  moveQueuedTurnImpl: AgentWorkspaceGateway['moveQueuedTurn'] = async () => ({ items: [] })
  resumeQueueImpl: AgentWorkspaceGateway['resumeQueue'] = async (sessionId, expectedRevision) => (
    queueStateFixture({ session_id: sessionId, state: 'running', revision: expectedRevision + 1 })
  )

  sessions(options: AgentSessionListOptions = {}) {
    if (options.signal && !this.sessionSignals.includes(options.signal)) this.sessionSignals.push(options.signal)
    return this.sessionsImpl(options)
  }

  session(id: string, signal?: AbortSignal) { return this.sessionImpl(id, signal) }
  async createSession(input: Parameters<AgentWorkspaceGateway['createSession']>[0]) {
    return agentSessionFixture({
      title: input.title,
      model_id: input.model_id,
      reasoning_level: input.reasoning_level,
    })
  }
  async updateSession(_id: string, input: Parameters<AgentWorkspaceGateway['updateSession']>[1]) {
    return agentSessionFixture({
      title: input.title,
      model_id: input.model_id,
      reasoning_level: input.reasoning_level,
      archived_at: input.archived ? agentSessionFixture().updated_at : undefined,
      revision: input.expected_revision + 1,
    })
  }
  async deleteSession() {}
  async uploadAttachment(): Promise<never> { throw new Error('not implemented') }
  async attachment(): Promise<never> { throw new Error('not implemented') }
  async attachmentContent(): Promise<Blob> { throw new Error('not implemented') }
  async toolImageContent(): Promise<Blob> { throw new Error('not implemented') }
  async deleteAttachment() {}
  messages(sessionId: string, options: AgentMessageListOptions = {}) {
    if (options.signal && !this.messageSignals.includes(options.signal)) this.messageSignals.push(options.signal)
    return this.messagesImpl(sessionId, options)
  }
  context(sessionId: string, signal?: AbortSignal) {
    assert.equal(sessionId, 'ags-session')
    if (signal) this.contextSignals.push(signal)
    this.contextCalls += 1
    return this.contextImpl(sessionId, signal)
  }
  queuedTurns(sessionId: string, options: Parameters<AgentWorkspaceGateway['queuedTurns']>[1] = {}) {
    this.queuedTurnCalls += 1
    return this.queuedTurnsImpl(sessionId, options)
  }
  enqueueTurn(
    sessionId: string,
    input: Parameters<AgentWorkspaceGateway['enqueueTurn']>[1],
    signal?: AbortSignal,
  ) {
    this.enqueueTurnRequests.push({ sessionId, input })
    return this.enqueueTurnImpl(sessionId, input, signal)
  }
  async beginQueuedTurnEdit(): Promise<never> { throw new Error('not implemented') }
  async updateQueuedTurn(): Promise<never> { throw new Error('not implemented') }
  async cancelQueuedTurnEdit(): Promise<never> { throw new Error('not implemented') }
  async deleteQueuedTurn() { return queuedTurnFixture({ state: 'cancelled' }) }
  moveQueuedTurn(
    id: string,
    input: Parameters<AgentWorkspaceGateway['moveQueuedTurn']>[1],
    signal?: AbortSignal,
  ) {
    this.moveQueuedTurnRequests.push({ id, input })
    return this.moveQueuedTurnImpl(id, input, signal)
  }
  async steerQueuedTurn() { return commandResult(true) }
  resumeQueue(sessionId: string, expectedRevision: number, signal?: AbortSignal) {
    return this.resumeQueueImpl(sessionId, expectedRevision, signal)
  }
  async wakeQueue() { return commandResult(true) }
  async replaceResourceBinding() { return agentSessionFixture() }
  async removeResourceBinding() { return agentSessionFixture() }
  async recoverResourceBinding(): Promise<never> { throw new Error('测试未配置连接恢复') }
  async resourceBindingRecovery(): Promise<never> { throw new Error('测试未配置连接恢复查询') }
  async connectResourceBinding(): Promise<never> { throw new Error('测试未配置 Profile 连接受理') }
  async resourceBindingConnection(): Promise<never> { throw new Error('测试未配置 Profile 连接查询') }
  async cancelResourceBindingConnection(): Promise<never> { throw new Error('测试未配置 Profile 连接取消') }
  async cancelResourceBindingRecovery(): Promise<never> { throw new Error('测试未配置连接恢复取消') }
  usage(sessionId: string, signal?: AbortSignal) {
    if (signal) this.usageSignals.push(signal)
    this.usageCalls += 1
    return this.usageImpl(sessionId, signal)
  }
  async createRun(sessionId: string, input: AgentCreateRunInput) {
    this.createRunRequests.push(input)
    return this.createRunImpl(sessionId, input)
  }
  run(id: string, signal?: AbortSignal) { return this.runImpl(id, signal) }
  async stopRun(id: string, expectedRevision: number, expectedGeneration: number) {
    this.stopRequests.push({ id, expectedRevision, expectedGeneration })
    return this.stopRunImpl(id, expectedRevision, expectedGeneration)
  }
  async runEvents(_id: string, options: AgentRunEventListOptions): Promise<AgentRunEventPage> {
    this.runEventRequests.push(options)
    return { items: [] }
  }
  eventsUrl() { return 'ws://127.0.0.1:8122/api/v1/agent/events' }
  async runtimeStatus() { return runtimeStatus() }
  async startRuntime(run: Pick<AgentRun, 'id' | 'generation'>) {
    this.started.push({ run_id: run.id, generation: run.generation })
    return this.startResult
  }
  async stopRuntime(run: Pick<AgentRun, 'id' | 'generation'>) {
    this.stopped.push({ run_id: run.id, generation: run.generation })
    return this.stopResult
  }
  async steerRuntime(run: Pick<AgentRun, 'id' | 'generation'>, message: string) {
    this.steered.push({ run_id: run.id, generation: run.generation, message })
    return commandResult(true)
  }
  onRuntimeStatus() { return () => undefined }
  async updateMcpPolicy(): Promise<AgentMcpPolicy> {
    return {
      client_id: 'mcp-client', approval_bypass: false, scope_count: 29,
      required_scope_count: 29, scope_sync_required: false, revision: 1,
    }
  }
}

class FakeSocket extends EventTarget {
  readyState = 0
  closed = false

  open() {
    this.readyState = 1
    this.dispatchEvent(new Event('open'))
  }

  message(value: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(value) }))
  }

  close() {
    if (this.closed) return
    this.closed = true
    this.readyState = 3
    this.dispatchEvent(new Event('close'))
  }
}

function sessionInput() {
  return { title: '测试会话', model_id: 'apm-model', reasoning_level: 'medium' as const }
}

function runtimeStatus(): AgentRuntimeStatus {
  return { state: 'ready' }
}

function commandResult(accepted: boolean, errorCode?: string): AgentRuntimeCommandResult {
  return { accepted, status: runtimeStatus(), error_code: errorCode }
}

function contextFixture(overrides: Partial<AgentSessionContext> = {}): AgentSessionContext {
  return {
    session_id: 'ags-session',
    estimated_tokens: 24_000,
    context_window_tokens: 32_768,
    estimated: true,
    warning: true,
    compression_available: true,
    ...overrides,
  }
}

function queuedTurnFixture(overrides: Partial<AgentQueuedTurn> = {}): AgentQueuedTurn {
  return {
    id: 'agq-turn', session_id: 'ags-session', client_request_id: 'request-turn',
    queue_sequence: 1, prompt: '排队消息', model_id: 'apm-model', reasoning_level: 'medium',
    force_context_compression: false, state: 'queued', editing: false, revision: 1,
    created_at: agentFixtureTime, updated_at: agentFixtureTime, attachments: [],
    ...overrides,
  }
}

function queueStateFixture(overrides: Partial<AgentQueueState> = {}): AgentQueueState {
  return {
    session_id: 'ags-session', state: 'running', revision: 1,
    ...overrides,
  }
}

async function startControllerWithQueue(gateway: FakeGateway, turns: AgentQueuedTurn[]) {
  gateway.queuedTurnsImpl = async () => ({ items: turns, queue_state: queueStateFixture() })
  const socket = new FakeSocket()
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => socket as unknown as WebSocket,
  })
  controller.start()
  await waitFor(() => controller.getSnapshot().selected_session_id === 'ags-session')
  socket.open()
  socket.message({
    type: 'snapshot', revision: 0,
    sessions: [agentSessionFixture()], active_runs: [],
    queued_turns: turns, queue_state: queueStateFixture(),
  })
  await waitFor(() => controller.getSnapshot().snapshot_complete)
  await waitFor(() => (
    controller.getSnapshot().queued_turns['ags-session']?.length === turns.length
  ))
  return { controller, socket }
}

function usageFixture(overrides: Partial<AgentSessionUsage> = {}): AgentSessionUsage {
  return {
    session_id: 'ags-session',
    run_count: 2,
    input_tokens: 1_000,
    output_tokens: 240,
    cache_read_tokens: 0,
    cache_write_tokens: 0,
    reasoning_tokens: 120,
    total_tokens: 1_240,
    estimated: false,
    updated_at: agentFixtureTime,
    ...overrides,
  }
}

function usageEventResponse(
  sequence: number,
  inputTokens: number,
  outputTokens: number,
  cacheReadTokens = 0,
  cacheWriteTokens = 0,
) {
  return {
    id: `age-usage-${sequence}`,
    run_id: 'agr-run',
    generation: 1,
    sequence,
    kind: 'usage',
    payload: {
      usage: {
        input_tokens: inputTokens,
        cache_read_tokens: cacheReadTokens,
        cache_write_tokens: cacheWriteTokens,
        output_tokens: outputTokens,
        reasoning_tokens: Math.floor(outputTokens / 2),
        total_tokens: inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens,
        estimated: false,
      },
    },
    created_at: agentFixtureTime,
  }
}

function startedController(gateway: FakeGateway) {
  const controller = new AgentWorkspaceController({
    gateway,
    socketFactory: () => new FakeSocket() as unknown as WebSocket,
  })
  controller.start()
  return controller
}

function deferred<Value>() {
  let resolve!: (value: Value) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<Value>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

function abortable<Value>(pending: ReturnType<typeof deferred<Value>>, signal?: AbortSignal) {
  if (!signal) return pending.promise
  if (signal.aborted) return Promise.reject(abortError())
  signal.addEventListener('abort', () => pending.reject(abortError()), { once: true })
  return pending.promise
}

function abortError() {
  return Object.assign(new Error('请求已取消'), { code: 'REQUEST_ABORTED' })
}

async function settle() {
  await new Promise<void>((resolve) => setImmediate(resolve))
}

async function waitFor(predicate: () => boolean) {
  for (let index = 0; index < 20; index += 1) {
    if (predicate()) return
    await settle()
  }
  assert.fail('等待异步状态超时')
}
