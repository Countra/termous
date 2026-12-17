import assert from 'node:assert/strict'
import test from 'node:test'
import {
  mergeInventoryResponse,
  mergeSessionSnapshot,
  mergeTerminalState,
  normalizeSessionResponse,
  sessionCommandMode,
  sessionInventoryDetails,
  sessionInventorySignature,
  supportsSessionTool,
  type Session,
} from '#entities/session'
import { isWorkbenchDetailsTabAvailable } from '../widgets/workbench/model/workbenchDetails.ts'
import {
  mergeSessionReloadSnapshot,
  shouldApplySessionInventoryResponse,
} from '../app/data-runtime/model/sessionInventoryState.ts'
import {
  canRefreshSessionInventory,
  canRetrySessionInventory,
  getAutomaticSessionInventoryDemand,
  getSessionInventoryVisibleScope,
  isSessionInventoryRequestCurrent,
} from '../widgets/workbench/model/sessionInventoryDemand.ts'

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: 'session-1',
    kind: 'ssh',
    origin: 'app',
    host_id: 'host-1',
    status: 'connected',
    inventory_status: 'idle',
    started_at: '2026-07-22T00:00:00Z',
    pty_cols: 120,
    pty_rows: 32,
    ...overrides,
  }
}

test('仅为展开且可见的系统信息与系统监控页建立 inventory scope', () => {
  const connected = session()
  assert.equal(getSessionInventoryVisibleScope(connected, 'system', false), connected.id)
  assert.equal(getSessionInventoryVisibleScope(connected, 'monitor', false), connected.id)
  assert.equal(getSessionInventoryVisibleScope(connected, 'overview', false), '')
  assert.equal(getSessionInventoryVisibleScope(connected, 'system', true), '')
  assert.equal(getSessionInventoryVisibleScope(session({ kind: 'local' }), 'system', false), '')
  assert.equal(getSessionInventoryVisibleScope(session({ status: 'disconnected' }), 'system', false), '')
})

test('自动 inventory demand 只接受 idle 状态', () => {
  assert.equal(getAutomaticSessionInventoryDemand(session(), 'system', false), 'session-1')
  assert.equal(getAutomaticSessionInventoryDemand(session({ inventory_status: undefined }), 'system', false), 'session-1')
  for (const inventoryStatus of ['collecting', 'ready', 'failed', 'unsupported'] as const) {
    assert.equal(
      getAutomaticSessionInventoryDemand(session({ inventory_status: inventoryStatus }), 'system', false),
      '',
    )
  }
})

test('仅已连接 SSH 会话的失败状态允许显式重试', () => {
  assert.equal(canRetrySessionInventory(session({ inventory_status: 'failed' })), true)
  assert.equal(canRetrySessionInventory(session({ inventory_status: 'ready' })), false)
  assert.equal(canRetrySessionInventory(session({ inventory_status: 'failed', status: 'disconnected' })), false)
  assert.equal(canRetrySessionInventory(session({ inventory_status: 'failed', kind: 'local' })), false)
})

test('仅采集成功的已连接会话可主动刷新，不改变按需采集条件', () => {
  const ready = session({ inventory_status: 'ready' })
  assert.equal(canRefreshSessionInventory(ready), true)
  assert.equal(getAutomaticSessionInventoryDemand(ready, 'system', false), '')
  assert.equal(canRefreshSessionInventory({ ...ready, status: 'disconnected' }), false)
  assert.equal(canRefreshSessionInventory({ ...ready, kind: 'local' }), false)
  for (const status of ['idle', 'collecting', 'failed', 'unsupported'] as const) {
    assert.equal(canRefreshSessionInventory({ ...ready, inventory_status: status }), false)
  }
})

test('网络及 CPU 型号在两个平台走同一入口，旧版 Windows 仍可缺省明细', () => {
  const details = { cpu_model: 'Example CPU', network: { status: 'partial' as const, interfaces: [] } }
  const windows = {
    hostname: 'test', os_name: 'Windows', os_version: '10', build: '1', logical_processors: 2,
    architecture: 'x64', memory_total_bytes: 1024, collected_at: '2026-07-22T00:01:00Z',
  }
  const expected = { cpuModel: details.cpu_model, network: details.network }
  assert.deepEqual(sessionInventoryDetails(session({ linux_system_info: details })), expected)
  assert.deepEqual(sessionInventoryDetails(session({ windows_system_info: { ...windows, ...details } })), expected)
  assert.deepEqual(sessionInventoryDetails(session({ windows_system_info: windows })), { cpuModel: undefined, network: undefined })
})

test('请求结果必须同时匹配会话、代际和当前可见 scope', () => {
  const request = { sessionId: 'session-1', revision: 3 }
  assert.equal(isSessionInventoryRequestCurrent(request, request, 'session-1', false), true)
  assert.equal(isSessionInventoryRequestCurrent(request, { ...request, revision: 4 }, 'session-1', false), false)
  assert.equal(isSessionInventoryRequestCurrent(request, request, 'session-2', false), false)
  assert.equal(isSessionInventoryRequestCurrent(request, request, '', false), false)
  assert.equal(isSessionInventoryRequestCurrent(request, request, 'session-1', true), false)
  assert.equal(isSessionInventoryRequestCurrent(request, null, 'session-1', false), false)
})

test('REST 响应不得覆盖更新代请求或更新的 WebSocket 会话事件', () => {
  const current = {
    sessionId: 'session-1',
    responseSessionId: 'session-1',
    requestRevision: 4,
    latestRequestRevision: 4,
    baselineEventRevision: 7,
    latestEventRevision: 7,
    aborted: false,
  }
  assert.equal(shouldApplySessionInventoryResponse(current), true)
  assert.equal(shouldApplySessionInventoryResponse({ ...current, responseSessionId: 'session-2' }), false)
  assert.equal(shouldApplySessionInventoryResponse({ ...current, latestRequestRevision: 5 }), false)
  assert.equal(shouldApplySessionInventoryResponse({ ...current, latestEventRevision: 8 }), false)
  const collecting = { ...current, latestEventRevision: 8, currentObservationRevision: 2 }
  assert.equal(shouldApplySessionInventoryResponse({ ...collecting, responseObservationRevision: 3 }), true)
  assert.equal(shouldApplySessionInventoryResponse({ ...collecting, responseObservationRevision: 1 }), false)
  assert.equal(shouldApplySessionInventoryResponse({ ...collecting, responseObservationRevision: 3, latestRequestRevision: 5 }), false)
  assert.equal(shouldApplySessionInventoryResponse({ ...current, aborted: true }), false)
})

test('观测修订只覆盖系统信息及能力，终端和快照其他字段仍能更新', () => {
  const current = session({
    observation_revision: 5,
    inventory_status: 'ready',
    system_info: {
      hostname: 'test', os_name: 'Example OS', os_version: '1', logical_processors: 2,
      architecture: 'arm64', memory_total_bytes: 1024, collected_at: '2026-07-22T00:01:00Z',
    },
  })
  const old = session({ observation_revision: 4, inventory_status: 'collecting', pty_cols: 100 })
  for (const merged of [mergeSessionSnapshot(current, old), mergeTerminalState(current, old)]) {
    assert.equal(merged.system_info, current.system_info)
    assert.equal(merged.inventory_status, 'ready')
    assert.equal(merged.pty_cols, 100)
  }
  const fresh = { ...old, observation_revision: 6 }
  const inventory = mergeInventoryResponse(current, fresh)
  assert.equal(inventory.pty_cols, current.pty_cols)
  assert.equal(inventory.inventory_status, 'collecting')
  assert.equal(inventory.system_info, undefined)
  assert.equal(mergeTerminalState(current, fresh).system_info, undefined)
  assert.equal(mergeInventoryResponse(current, old), current)
  const closed = mergeTerminalState(current, { status: 'disconnected' })
  assert.equal(mergeInventoryResponse(closed, fresh), closed)
  assert.equal(mergeTerminalState(closed, old), closed)
  assert.equal(mergeSessionSnapshot(closed, old), closed)
  const restarted = { ...old, started_at: '2026-07-22T00:02:00Z' }
  assert.equal(mergeSessionSnapshot(current, restarted), restarted)
  assert.equal(mergeInventoryResponse(current, restarted), current)
  assert.throws(() => normalizeSessionResponse({ ...current, observation_revision: -1 }), /修订号/)
})

test('能力合同独立于平台，缺失的工具不会从旧版布尔值补回', () => {
  const runtime: NonNullable<Session['ssh_runtime']> = {
    platform: 'other', status: 'ready', linux_tools: true, directory_follow: false, isolated_command: false,
    tools: {
      aliases: true, inventory: false, crontab: false, services: false, docker: false,
      firewall: false, command_mode: 'isolated',
    },
    observability: {
      monitor: { cpu_cores: false, load_average: false, swap: false, disk_io: false, minimum_interval_seconds: 5 },
    },
  }
  assert.equal(sessionCommandMode(runtime), 'isolated')
  const future = normalizeSessionResponse({
    ...session(), ssh_runtime: { ...runtime, tools: { ...runtime.tools, command_mode: 'future' } },
  })
  assert.equal(sessionCommandMode(future.ssh_runtime), 'unsupported')
  assert.equal(isWorkbenchDetailsTabAvailable('monitor', runtime), true)
  assert.equal(isWorkbenchDetailsTabAvailable('processes', runtime), false)
  assert.equal(isWorkbenchDetailsTabAvailable('aliases', runtime), true)
  assert.equal(isWorkbenchDetailsTabAvailable('services', runtime), false)
  assert.equal(isWorkbenchDetailsTabAvailable('system', runtime), false)
  assert.equal(getAutomaticSessionInventoryDemand(session({ ssh_runtime: runtime }), 'monitor', false), '')
  assert.equal(canRefreshSessionInventory(session({ ssh_runtime: runtime, inventory_status: 'ready' })), false)
  const unknown = { ...runtime, status: 'unknown' as const }
  assert.equal(isWorkbenchDetailsTabAvailable('system', unknown), true)
  assert.equal(supportsSessionTool(unknown, 'monitor'), false)
  assert.equal(canRetrySessionInventory(session({ ssh_runtime: unknown })), true)
})

test('旧版 Windows 会话使用兼容能力，采集时间变化可使此前的错误提示失效', () => {
  const runtime: NonNullable<Session['ssh_runtime']> = {
    platform: 'windows', status: 'ready', linux_tools: false, directory_follow: false, isolated_command: true,
  }
  assert.equal(supportsSessionTool(runtime, 'monitor'), true)
  assert.equal(supportsSessionTool(runtime, 'docker'), false)
  assert.equal(sessionCommandMode(runtime), 'isolated')
  const windows = {
    hostname: 'test', os_name: 'Windows', os_version: '10', build: '1', logical_processors: 2,
    architecture: 'x64', memory_total_bytes: 1024, collected_at: '2026-07-22T00:01:00Z',
  }
  assert.notEqual(
    sessionInventorySignature({ windows_system_info: windows }),
    sessionInventorySignature({ windows_system_info: { ...windows, collected_at: '2026-07-22T00:02:00Z' } }),
  )
})

test('全量会话刷新保留请求期间到达的实时 inventory 状态', () => {
  const baseline = new Map([['session-1', 3]])
  const latest = new Map([['session-1', 4]])
  const current = session({ inventory_status: 'ready', inventory_message: '系统信息已更新' })
  const stale = session({ inventory_status: 'collecting', inventory_message: '正在读取 Linux 系统信息' })

  assert.deepEqual(mergeSessionReloadSnapshot([current], [stale], baseline, latest), [current])
})

test('刷新时终端尺寸和系统信息分别更新，禁止跨会话实例合并', () => {
  const baseline = new Map([['session-1', 3]])
  const latest = new Map([['session-1', 4]])
  const live = session({ observation_revision: 4, pty_cols: 160, inventory_status: 'collecting' })
  const ready = session({ observation_revision: 5, pty_cols: 120, inventory_status: 'ready' })
  const [merged] = mergeSessionReloadSnapshot([live], [ready], baseline, latest)
  assert.equal(merged.pty_cols, 160)
  assert.equal(merged.observation_revision, 5)
  assert.equal(merged.inventory_status, 'ready')
  const previous = { ...ready, started_at: '2026-07-21T00:00:00Z' }
  assert.equal(mergeSessionReloadSnapshot([live], [previous], baseline, latest)[0], live)
})

test('全量会话刷新不会复活期间关闭的会话并会保留期间创建的会话', () => {
  const baseline = new Map<string, number>()
  const latest = new Map([
    ['closed-session', 1],
    ['new-session', 1],
  ])
  const closedSnapshot = session({ id: 'closed-session' })
  const created = session({ id: 'new-session' })

  assert.deepEqual(
    mergeSessionReloadSnapshot([created], [closedSnapshot], baseline, latest),
    [created],
  )
})

test('全量会话刷新正常采用请求期间未变化的服务端快照', () => {
  const current = session({ inventory_status: 'collecting' })
  const ready = session({ inventory_status: 'ready' })

  assert.deepEqual(
    mergeSessionReloadSnapshot([current], [ready], new Map(), new Map()),
    [ready],
  )
})
