import { FeedbackMessage } from '#shared/ui'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Button, Space } from 'antd'
import { Monitor, Settings2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CloudDevice, RemoteAccessLocation } from '#common/contracts'
import { getTermousBridge } from '#shared/bridge'
import { unwrap } from '#entities/remote-control'
import { remoteCopy, remoteErrorText } from '../model/copy'
import { PolicyEditor } from '../model/policyEditor'
import { useAccountRemoteDevices } from '../model/useAccountRemoteDevices'
import { RemoteAccessDialog } from './RemoteAccessDialog'
import { ConnectionButton, RemoteDeviceAction } from './RemoteDeviceAction'
import { HostDesktopAccesses } from './HostDesktopAccesses'
import styles from './RemoteAccountAccess.module.scss'

interface Props {
  generation: string; currentDevice: string; trusted: boolean
  active?: boolean
  accessCatalogVersion?: string
  localHostId?: string
  openLocalConnections?: () => void
  location?: RemoteAccessLocation
  children(render: (device: Pick<CloudDevice, 'id' | 'name' | 'status' | 'platform'>) => ReactNode, refresh: () => void): ReactNode
}

export function RemoteAccountAccess({ generation, currentDevice, trusted, active = true, accessCatalogVersion, localHostId, openLocalConnections, location, children }: Props) {
  const { i18n, t } = useTranslation()
  const copy = remoteCopy(i18n.language.startsWith('zh') ? 'zh-CN' : 'en-US')
  const api = getTermousBridge()?.remoteControl
  const editor = useMemo(() => new PolicyEditor(trusted ? api : undefined, generation), [api, generation, trusted])
  const state = useSyncExternalStore(editor.subscribe, editor.snapshot)
  const { directory, reload, connect, connectionError, clearError } = useAccountRemoteDevices(active && trusted ? api : undefined, generation)
  const [host, setHost] = useState<{ editor: PolicyEditor; enabled?: boolean }>()
  const hostStatus = host?.editor === editor ? host : undefined
  useEffect(() => {
    // 本机开关取自已保存的策略，不依赖在线声明，也不随设备轮询反复读取。
    if (!active || !trusted || !api || state.open || hostStatus) return
    let current = true
    const read = async () => {
      try {
        const { enabled } = unwrap(await api.policy(generation))
        if (current) setHost({ editor, enabled })
      } catch {
        if (current) setHost({ editor })
      }
    }
    void read()
    return () => { current = false }
  }, [active, api, editor, generation, trusted, state.open, hostStatus])
  const focusAccess = location?.generation === generation && location.desktopAccess ? location : undefined
  const lastFocus = useRef<RemoteAccessLocation>(undefined)
  useEffect(() => () => editor.dispose(), [editor])
  useEffect(() => {
    if (trusted && focusAccess && lastFocus.current !== focusAccess) {
      lastFocus.current = focusAccess
      void editor.open()
    }
  }, [editor, trusted, focusAccess])
  const lastCatalogVersion = useRef(accessCatalogVersion)
  const editing = state.loading || state.picking || state.pending.size > 0
  useEffect(() => {
    // 配置同步到达时，等当前授权写入或目录选择完成再补读。
    if (lastCatalogVersion.current === accessCatalogVersion || editing) return
    lastCatalogVersion.current = accessCatalogVersion
    if (state.open) void editor.refresh()
  }, [accessCatalogVersion, editing, editor, state.open])
  const closeEditor = () => {
    const { view, blocked } = editor.snapshot()
    // 有未确认的写入时编辑器不会关闭。读取异常时重新核对，避免将草稿当成实际状态。
    if (!editor.close()) return
    setHost(view && !blocked ? { editor, enabled: view.policy.enabled } : undefined)
    reload()
  }
  return <>
    {api && trusted ? <section className={styles.settings} data-tour="remote-permissions">
      <div className={styles.heading}>
        <span className={styles.icon} aria-hidden="true"><Monitor size={18} /></span>
        <div>
          <div className={styles.title}>
            <h2>{copy.hostSettings}</h2>
            {hostStatus && <span className={styles.badge} data-enabled={hostStatus.enabled}>
              {hostStatus.enabled === undefined ? copy.unknown : hostStatus.enabled ? copy.hostOn : copy.hostOff}
            </span>}
          </div>
          <p>{hostStatus?.enabled === undefined ? copy.hostUnknownHint : hostStatus.enabled ? copy.hostOnHint : copy.settingsHint}</p>
        </div>
      </div>
      <Space size="small" wrap>
        {openLocalConnections && <Button data-tour="remote-local-connections" onClick={openLocalConnections}>{t('localConnections.manage')}</Button>}
        <Button data-tour="remote-access" icon={<Settings2 size={15} />} onClick={() => void editor.open()}>{copy.configure}</Button>
      </Space>
    </section> : null}
    {children(device => {
      if (!api) return null
      const deviceState = directory?.devices.find(item => item.id === device.id)
      if (device.id === currentDevice) {
        if (!trusted || !deviceState?.local_debug) return null
        return <ConnectionButton label={copy.connectLocal} disabled={!deviceState.advertisement?.host_enabled}
          onConnect={() => void connect(device)} />
      }
      return <RemoteDeviceAction device={device} presence={deviceState} trusted={trusted} copy={copy}
        loading={trusted && !directory} error={directory?.error} onConnect={() => void connect(device)} />
    }, () => {
      if (hostStatus?.enabled === undefined) setHost(undefined)
      reload()
    })}
    {connectionError ? <FeedbackMessage type="warning" title={remoteErrorText(copy, connectionError)} onClose={clearError} /> : null}
    <RemoteAccessDialog copy={copy} state={state} localHostId={localHostId} change={change => editor.change(change)} onClose={closeEditor}
      focusDesktopAccess={focusAccess}
      onRefresh={() => void editor.refresh()} onDirectory={write => void editor.directory(write)}
      hostDesktopAccesses={state.open && api ? <HostDesktopAccesses api={api} generation={generation} focus={focusAccess} /> : undefined} />
  </>
}
