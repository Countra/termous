import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Spin } from 'antd'
import { useTranslation } from 'react-i18next'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { isTransientRemoteReadError, type RemoteClient } from '#entities/remote-control'
import type { SharedProject } from '#common/coding-workbench'
import { CodingAgentWorkspace } from '../../ui/CodingAgentWorkspace'
import { CodingAgentOperationStore } from '../../model/operation'
import { CodingAgentHost, type CodingAgentHostControls, type CodingAgentHostPick } from '../../ui/hostControls'
import { CodingAgentLocalFiles } from '../../ui/timeline/messageContext'
import { RemoteFilePreview } from '../RemoteFilePreview'
import { useWorkbenchRead } from '../useWorkbenchRead'
import { createManagementGateways } from './agentGateway'
import { hostPickerTarget } from './pickerTarget'
import { HostFilePicker } from './HostFilePicker'
import { managementSnapshot } from './transport'
import styles from '../Workbench.module.scss'

export function ManagedCodingWorkspace({ client, accountScope }: { client: RemoteClient; accountScope?: string }) {
  const { t, i18n } = useTranslation()
  const load = useCallback(async (signal: AbortSignal) => managementSnapshot(await client.coding({ action: Action.SNAPSHOT, management: {} }, signal)), [client])
  const { value, error, refresh } = useWorkbenchRead(load, 8000, true, isTransientRemoteReadError)
  if (!value && error) return <Alert type="warning" title={error} action={<Button onClick={refresh}>{t('codingAgent.retry')}</Button>} />
  if (!value) return <div className={styles.empty}><Spin /></div>
  const grant = value.full ? undefined : value.grants.find(g => g.generation && g.execute) ?? value.grants.find(g => g.execute) ?? value.grants[0]
  if (!value.full && !grant) return <div className={styles.empty}>{i18n.language.startsWith('zh') ? '暂无共享项目' : 'No shared projects'}</div>
  const accessKey = JSON.stringify([accountScope, client.connection.scope?.host_id, client.connection.scope?.controller_id,
    value.full, value.grants.map(g => [g.grant_id, g.project_id, g.role, g.execute, g.approve]).sort()])
  const key = JSON.stringify([client.connection.id, accessKey, grant?.grant_id])
  return <div className={styles.workspace}>
    {error && <Alert type="warning" title={error} action={<Button size="small" onClick={refresh}>{t('codingAgent.retry')}</Button>} />}
    <AuthorizedWorkspace key={key} client={client} accessKey={accessKey} envelope={value} grant={grant} />
  </div>
}

interface WorkspaceBinding {
  client: RemoteClient
  accessKey: string
  envelope: ReturnType<typeof managementSnapshot>
  grant?: SharedProject
}

function AuthorizedWorkspace(props: WorkspaceBinding) {
  // 主机引擎换代会重建网关，原操作回执仍属于当前远控授权。
  const [operationStore] = useState(() => new CodingAgentOperationStore())
  const { engine_id, source_id, generation } = props.envelope.snapshot.connection
  return <BoundWorkspace key={JSON.stringify([engine_id, source_id, generation])} {...props} operationStore={operationStore} />
}

function BoundWorkspace({ client, envelope, grant, accessKey, operationStore }: WorkspaceBinding & { operationStore: CodingAgentOperationStore }) {
  const [gateways] = useState(() => createManagementGateways(client, grant, envelope))
  const [settingsVersion, setSettingsVersion] = useState(0)
  const [sessionId, select] = useState('')
  const generation = envelope.snapshot.connection.generation
  // 同一项目可同时授权给多个引擎。主机只为匹配当前引擎和来源的授权填充连接代次。
  const executable = useMemo(() => envelope.grants.filter(g => g.execute && generation && g.generation === generation),
    [envelope.grants, generation])
  const [picker, setPicker] = useState<ReturnType<typeof hostPickerTarget>>()
  const resolver = useRef<((result: string[]) => void) | undefined>(undefined)
  const finish = useCallback((paths: string[]) => { resolver.current?.(paths); resolver.current = undefined; setPicker(undefined) }, [])
  const pick = useCallback((request: CodingAgentHostPick = {}) => new Promise<string[]>(resolve => {
    const target = hostPickerTarget(request, request.projectId ? executable : envelope.grants, envelope.full)
    resolver.current?.([]); resolver.current = resolve
    setPicker(target)
  }), [envelope.grants, envelope.full, executable])
  useEffect(() => () => resolver.current?.([]), [])
  useEffect(() => {
    if (picker?.sessionId && picker.sessionId !== sessionId) finish([])
  }, [picker, sessionId, finish])
  useEffect(() => { gateways.synchronize(envelope.snapshot, envelope.preferences) }, [gateways, envelope])
  useEffect(() => { setSettingsVersion(n => n + 1) }, [envelope.preferences.reasoning, envelope.preferences.fullAccess])
  const binding = useMemo(() => ({ grantId: '', generation, sessionId, management: {} }), [generation, sessionId])
  const controls = useMemo<CodingAgentHostControls>(() => ({
    full: envelope.full, create: envelope.full || executable.length > 0,
    manageProject: id => envelope.full || envelope.grants.some(g => g.project_id === id && g.role === 'manage'),
    createInProject: id => envelope.full || executable.some(g => g.project_id === id),
    createDirectories: envelope.full ? undefined : id => executable.filter(g => g.project_id === id).map(g => g.directory),
    storageKey: accessKey,
    attachments: client.connection.capabilities?.includes('coding_attachments_v1') ?? false,
    permits(id, action) {
      const rules = gateways.rules.get(id)
      if (action === 'approve') return !!rules?.approve
      if (action === 'answer') return !!rules?.answer
      return !!rules?.actions.has(action)
    },
    pick, select
  }), [client, gateways, envelope.full, envelope.grants, executable, pick, accessKey])
  return <CodingAgentHost.Provider value={controls}><CodingAgentLocalFiles.Provider value={false}><RemoteFilePreview client={client} binding={binding}>
    <CodingAgentWorkspace settingsVersion={settingsVersion} api={gateways.api} workspaceApi={gateways.workspaceApi} operationStore={operationStore} />
    {picker && <HostFilePicker call={gateways.call} {...picker} generation={generation} finish={finish} />}
  </RemoteFilePreview></CodingAgentLocalFiles.Provider></CodingAgentHost.Provider>
}
