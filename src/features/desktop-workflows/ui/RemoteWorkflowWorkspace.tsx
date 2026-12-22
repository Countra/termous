import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Alert, Button, Tooltip } from 'antd'
import { useTranslation } from 'react-i18next'
import styles from './WorkflowWorkspace.module.scss'
import type { Inventory, RemoteClient } from '#entities/remote-control'
import { createRemoteWorkflow, workflowCapabilities, workflowReceipt, type RemoteWorkflowCapabilities } from '../api/remoteWorkflow'
import { useRemoteWorkflowData } from '../model/useRemoteWorkflowData'
import { useWorkflowHostSources } from '../model/useWorkflowHostSources'
import { WorkflowController } from '../model/workspace/WorkflowController'
import type { WorkflowDraft, WorkflowProfile } from '../model/workspace/types'
import { WorkflowWorkspaceView } from './WorkflowWorkspaceView'
import { RemoteWorkflowLoading } from './RemoteWorkflowLoading'

export interface RemoteWorkflowMemory { draft?: WorkflowDraft; run?: string; pending?: string }

interface Props {
  client: RemoteClient
  inventory: Inventory
  deviceName: string
  memory: RemoteWorkflowMemory
  onDirtyChange?: (dirty: boolean) => void
  onViewDesktop: (id: string) => void
}

export function RemoteWorkflowWorkspace(props: Props) {
  const { t } = useTranslation()
  const { client, inventory, memory } = props
  const [capabilities, setCapabilities] = useState<RemoteWorkflowCapabilities>()
  const [retry, setRetry] = useState(0)
  const [failed, setFailed] = useState(false)
  const [unconfirmed, setUnconfirmed] = useState(false)
  const [visible, setVisible] = useState(!document.hidden)
  useEffect(() => {
    const update = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    setFailed(false)
    setUnconfirmed(false)
    void workflowCapabilities(client, controller.signal).then(async value => {
      if (controller.signal.aborted) return
      if (value?.access !== inventory.automation || value.access === 'off' ||
        !Number.isSafeInteger(value.revision) || value.revision < 0 || BigInt(value.revision) !== inventory.revision) {
        setFailed(true)
        return
      }
      if (memory.pending) {
        try {
          const run = await workflowReceipt(client, memory.pending, controller.signal)
          if (controller.signal.aborted) return
          memory.run = run.id
          memory.pending = undefined
        } catch {
          if (controller.signal.aborted) return
          setUnconfirmed(true)
        }
      }
      setCapabilities(value)
    }, () => { if (!controller.signal.aborted) setFailed(true) })
    return () => { controller.abort(); setCapabilities(undefined) }
  }, [client, visible, retry, inventory.automation, inventory.revision, memory])
  if (!visible) return null
  if (failed) return <Alert type="warning" title={t('desktopWorkflow.remote.unavailable')}
    action={<Button onClick={() => setRetry(value => value + 1)}>{t('app.retry')}</Button>} />
  if (unconfirmed) return <Alert type="warning" title={t('desktopWorkflow.remote.startUnknown')}
    action={<>
      <Button type="text" onClick={() => { memory.pending = undefined; setUnconfirmed(false) }}>{t('desktopWorkflow.remote.back')}</Button>
      <Button onClick={() => setRetry(value => value + 1)}>{t('desktopWorkflow.remote.receipt')}</Button>
    </>} />
  // 离开时销毁截图、验证码及预览租约，运行本身由被控端继续持有。
  return capabilities ? <Surface {...props} capabilities={capabilities} /> : <RemoteWorkflowLoading />
}

function Surface({ client, inventory, deviceName, memory, onDirtyChange, onViewDesktop, capabilities }: Props & { capabilities: RemoteWorkflowCapabilities }) {
  const manage = inventory.automation === 'manage'
  const remote = useMemo(() => createRemoteWorkflow(client, capabilities), [client, capabilities])
  const controller = useMemo(() => {
    const files = manage && capabilities.exchange && client.bridge.workflowFiles
    const owner = new WorkflowController(remote.gateway, manage ? remote.exchange : undefined, files ? {
      ...files, run: request => files.run(request, client.connection.id),
    } : undefined)
    owner.restoreRemoteDraft(memory.draft)
    if (memory.run) owner.actions.showRun(memory.run)
    return owner
  }, [client, manage, remote, memory, capabilities.exchange])
  const { data, sessionStatus, reload, pagination } = useRemoteWorkflowData(remote, client)
  const model = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const { view, selectedRun } = model.state
  const { sources: hostSources, status: hostSourceStatus } = useWorkflowHostSources(remote.gateway, view === 'scripts' && (manage || !!model.execution.launch))
  const profiles = useMemo(() => {
    const result: WorkflowProfile[] = []
    for (const host of inventory.hosts) for (const profile of host.connections) {
      if (profile.available && profile.kind === 'desktop' && (profile.engine === 'rdp' || profile.engine === 'vnc')) {
        result.push({ id: profile.id, name: host.name + ' · ' + profile.name, protocol: profile.engine })
      }
    }
    return result
  }, [inventory.hosts])
  useLayoutEffect(() => {
    controller.reload = reload
    controller.onViewDesktop = onViewDesktop
    controller.configure({ sessions: data.sessions, sessionStatus, hostSources, hostSourceStatus, profiles }, data)
  }, [controller, data, sessionStatus, hostSources, hostSourceStatus, profiles, reload, onViewDesktop])
  const selected = data.runs.find(item => item.id === selectedRun)
  useEffect(() => {
    controller.execution.selectReport(selectedRun, view === 'runs')
  }, [controller, view, selectedRun, selected?.revision, selected?.control_revision, selected?.pending?.revision, selected?.state])
  useLayoutEffect(() => {
    // 切换工具时草稿仍在工作台，不在编辑器卸载时清除未保存标记。
    onDirtyChange?.(manage && model.state.dirty)
  }, [manage, model.state.dirty, onDirtyChange])
  useLayoutEffect(() => {
    remote.activate()
    controller.activate()
    return () => {
      const { state, execution } = controller.getSnapshot()
      // 断线前已提交的启动操作只保留回执编号，不跨连接保留启动参数或凭据。
      memory.pending = execution.launch?.request?.request_id
      memory.draft = manage && state.dirty ? state.draft : undefined
      memory.run = state.view === 'runs' ? state.selectedRun : undefined
      controller.dispose()
      remote.dispose()
    }
  }, [controller, memory, manage, remote])
  return <WorkflowWorkspaceView model={model} gateway={controller.media} remote={remote} pagination={pagination} onMediaTask={controller.trackMediaTask}
    headerActions={<Tooltip title={deviceName}><span className={styles['remote-device']}>{deviceName}</span></Tooltip>} />
}
