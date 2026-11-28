import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Collapse, Space, Table } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CloudDeviceManagementPage, CloudManagedDevice } from '#common/contracts'
import { DevicePlatformIcon, type CloudGateway } from '#entities/cloud'
import { FeedbackMessage } from '#shared/ui'
import { useCloudChanges } from '../model/useCloudChanges'
import { useCloudReconnect } from '../model/useCloudReconnect'
import styles from './CloudAccount.module.scss'

interface Props {
  api: CloudGateway
  generation: string
  refreshRevision: number
  busy: boolean
  onDelete: (device: CloudManagedDevice) => void
}

export function AccountRevokedDevices({ api, generation, refreshRevision, busy, onDelete }: Props) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const [cursors, setCursors] = useState([''])
  const [page, setPage] = useState<CloudDeviceManagementPage>()
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(false)
  const request = useRef<AbortController | null>(null)
  const after = cursors[cursors.length - 1]
  const load = useCallback(async () => {
    if (!open) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    try {
      const page = await api.managedDevices(generation, 'revoked', after, controller.signal)
      if (!controller.signal.aborted && api.getStatus()?.generation === generation) {
        setPage(page)
        setError(false)
      }
    } catch { if (!controller.signal.aborted) setError(true) }
    finally { if (!controller.signal.aborted) setLoading(false) }
  }, [api, generation, open, after])
  useEffect(() => {
    void load()
    return () => request.current?.abort()
  }, [load, refreshRevision])
  useCloudReconnect(api, generation, load)
  useCloudChanges(api, generation, ['devices'], load)
  const date = (value?: string) => value ? new Date(value).toLocaleString(i18n.resolvedLanguage) : '—'
  return <Collapse ghost activeKey={open ? ['revoked'] : []} onChange={keys => setOpen(keys.length > 0)} items={[{
    key: 'revoked', label: t('cloud.revokedDevices'), children: <>
      {error ? <FeedbackMessage type="warning" title={t('cloud.devicesLoadFailed')} action={<Button onClick={() => void load()}>{t('cloud.retry')}</Button>} /> : null}
      <Table<CloudManagedDevice> className={styles.table} size="small" rowKey="id" loading={loading} pagination={false} dataSource={page?.items ?? []}
        scroll={{ x: 700 }} locale={{ emptyText: loading || error ? null : t('cloud.noDevices') }} columns={[
          { title: t('cloud.deviceColumns.name'), key: 'name', render: (_, device) => <Space><DevicePlatformIcon platform={device.platform} />{device.name}</Space> },
          { title: t('cloud.deviceColumns.created'), key: 'created', render: (_, device) => date(device.created_at) },
          { title: t('cloud.deviceColumns.lastActive'), key: 'lastActive', render: (_, device) => date(device.last_active_at) },
          { title: t('cloud.deviceColumns.actions'), key: 'actions', render: (_, device) => <Button size="small" type="text" danger disabled={busy || loading} onClick={() => onDelete(device)}>{t('cloud.deleteDevice')}</Button> },
        ]} />
      {cursors.length > 1 || page?.has_more ? <Space>
        <Button disabled={cursors.length === 1 || loading} onClick={() => { setPage(undefined); setCursors(value => value.slice(0, -1)) }}>{t('cloud.devicePrevious')}</Button>
        <Button disabled={!page?.has_more || !page.next || loading} onClick={() => { if (page?.next) { setPage(undefined); setCursors(value => [...value, page.next]) } }}>{t('cloud.deviceNext')}</Button>
      </Space> : null}
    </>,
  }]} />
}
