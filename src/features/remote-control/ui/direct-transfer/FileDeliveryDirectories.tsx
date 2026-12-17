import { Button } from 'antd'
import { Folder, FolderOpen, Folders, Monitor, RotateCcw } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RemoteFileTransferBridge, RemoteResult, RemoteTransferDestination, RemoteTransferDirectory, RemoteTransferParent } from '#common/contracts'
import { ShareOverflowMenu } from '#features/device-sharing'
import { DisclosureIcon } from '#shared/ui'
import { useFileDeliveryDirectoriesCollapsed } from '../../model/directTransfer'
import styles from './FileDeliveryDirectories.module.scss'

const destinationRefreshMs = 15_000
const unsupported = 'remote_file_transfer_destination_unsupported'

interface Props {
  bridge: RemoteFileTransferBridge
  parent: RemoteTransferParent
  peerReachable: boolean
  local?: RemoteTransferDirectory | null
  busy: boolean
  onChange(mode: 'choose' | 'default'): void
  onOpen(): void
}

export function FileDeliveryDirectories({ bridge, parent, peerReachable, local, busy, onChange, onOpen }: Props) {
  const { t } = useTranslation()
  const [collapsed, setCollapsed] = useFileDeliveryDirectoriesCollapsed()
  const directoryId = useId()
  return <div className={styles.panel}>
    <button type="button" className={styles.toggle} aria-expanded={!collapsed} aria-controls={directoryId}
      onClick={() => setCollapsed(!collapsed)}>
      <Folders size={16} aria-hidden="true" />
      <span>{t('remoteFileTransfer.directories')}</span>
      <DisclosureIcon direction="down" expanded={!collapsed} size={16} />
    </button>
    <div id={directoryId} className={styles.directories} hidden={collapsed}>
      {!collapsed && <>
        <section className={styles.remote} aria-label={t('remoteFileTransfer.remoteDestination')}>
          <div className={styles.label}><Monitor size={15} aria-hidden="true" />{t('remoteFileTransfer.remoteDestination')}</div>
          {peerReachable
            ? <PeerDirectory key={JSON.stringify(parent)} bridge={bridge} parent={parent} />
            : <span className={styles.status}>{t('remoteFileTransfer.remoteDestinationUnavailable')}</span>}
        </section>
        <section className={styles.local} aria-label={t('remoteFileTransfer.localDirectory')}>
          <div className={styles['local-header']}>
            <div className={styles.label}><Folder size={15} aria-hidden="true" />{t('remoteFileTransfer.localDirectory')}</div>
            <div className={styles.actions}>
              <Button size="small" type="text" disabled={busy || local === undefined} onClick={() => onChange('choose')}>{t('remoteFileTransfer.chooseDirectory')}</Button>
              <ShareOverflowMenu label={t('remoteFileTransfer.directoryActions')} disabled={busy || local === undefined} items={[
                { key: 'open', icon: <FolderOpen size={15} />, label: t('remoteFileTransfer.openDirectory'), disabled: !local, onClick: onOpen },
                ...(!local?.default ? [
                  { key: 'default', icon: <RotateCcw size={15} />, label: t('remoteFileTransfer.restoreDirectory'), onClick: () => onChange('default') },
                ] : []),
              ]} />
            </div>
          </div>
          {local?.path ? <bdi className={styles.path}>{local.path}</bdi>
            : <span className={styles.status}>{t(local === null ? 'remoteFileTransfer.localDirectoryUnavailable' : 'remoteFileTransfer.loadingDirectory')}</span>}
        </section>
      </>}
    </div>
  </div>
}

function PeerDirectory({ bridge, parent }: { bridge: RemoteFileTransferBridge; parent: RemoteTransferParent }) {
  const { t } = useTranslation()
  const [result, setResult] = useState<RemoteResult<RemoteTransferDestination>>()
  const { generation, connection_id, connection_generation } = parent
  useEffect(() => {
    const scope = { generation, connection_id, connection_generation }
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const refresh = async () => {
      let response: RemoteResult<RemoteTransferDestination>
      try {
        response = await bridge.destination(scope)
      } catch {
        response = { ok: false, code: 'remote_request_failed' }
      }
      if (!active) return
      setResult(response)
      if (response.ok || response.code !== unsupported) timer = setTimeout(() => void refresh(), destinationRefreshMs)
    }
    void refresh()
    return () => { active = false; clearTimeout(timer) }
  }, [bridge, generation, connection_id, connection_generation])

  if (result?.ok && result.value.path) return <bdi className={styles.path}>{result.value.path}</bdi>
  if (result?.ok && result.value.name) return <>
    <bdi className={styles.path}>{result.value.name}</bdi>
    <span className={styles.status}>{t('remoteFileTransfer.remoteDestinationNameOnly')}</span>
  </>
  const status = !result ? 'loadingDirectory'
    : !result.ok && result.code === unsupported ? 'remoteDestinationUnsupported' : 'remoteDestinationUnavailable'
  return <span className={styles.status}>{t(`remoteFileTransfer.${status}`)}</span>
}
