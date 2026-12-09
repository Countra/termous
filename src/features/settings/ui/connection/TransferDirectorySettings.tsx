import { Button, Space } from 'antd'
import { FolderOpen, HardDrive } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RemoteTransferDirectory } from '#common/contracts'
import { getTermousBridge } from '#shared/bridge'
import { FeedbackMessage } from '#shared/ui'
import { SettingsField, SettingsGroup } from '../controls/SettingsGroup'

export function TransferDirectorySettings({ generation }: { generation: string }) {
  const { t } = useTranslation()
  const id = useId()
  const bridge = getTermousBridge()?.remoteFileTransfer
  const [directory, setDirectory] = useState<RemoteTransferDirectory>()
  const [available, setAvailable] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!bridge) return
    let active = true
    void bridge.directory(generation).then(value => {
      if (!active) return
      if (value.ok) {
        setAvailable(true)
        setDirectory(value.value)
      } else if (value.code === 'remote_file_transfer_directory_unavailable') {
        setAvailable(true)
        setDirectory(undefined)
      }
    }).catch(() => { if (active) setAvailable(false) })
    return () => { active = false }
  }, [bridge, generation])

  if (!bridge || !available) return null
  const update = async (mode: 'choose' | 'default' | 'open') => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      const value = mode === 'open' ? await bridge.openDirectory(generation) : await bridge.changeDirectory(generation, mode)
      if (!value.ok) setFailed(true)
      else if (value.value && 'path' in value.value) setDirectory(value.value)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return <SettingsGroup title={t('remoteFileTransfer.title')} icon={<HardDrive size={16} aria-hidden="true" />}>
    <SettingsField label={t('remoteFileTransfer.directory')} htmlFor={id} descriptionId={`${id}-hint`}
      description={directory?.path ?? t('remoteFileTransfer.directoryUnavailable')}
      control={<Space wrap>
        <Button id={id} size="small" disabled={busy} onClick={() => void update('choose')}>{t('remoteFileTransfer.chooseDirectory')}</Button>
        {!directory?.default && <Button size="small" disabled={busy} onClick={() => void update('default')}>{t('remoteFileTransfer.restoreDirectory')}</Button>}
        {directory && <Button size="small" disabled={busy} icon={<FolderOpen size={15} />} aria-label={t('remoteFileTransfer.openDirectory')}
          onClick={() => void update('open')} />}
      </Space>} />
    {failed && <FeedbackMessage type="error" title={t('remoteFileTransfer.directoryUnavailable')} duration={5} onClose={() => setFailed(false)} />}
  </SettingsGroup>
}
