import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Table, Tag, Tooltip } from 'antd'
import { Clock3, Laptop, RefreshCw, ShieldCheck, ShieldMinus, ShieldOff, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CloudDevice, CloudManagedDevice, CloudStatus } from '#common/contracts'
import { DevicePlatformIcon, type CloudGateway } from '#entities/cloud'
import { FeedbackMessage, ManagementFilterTabs, WorkspaceEmptyState } from '#shared/ui'
import { useRevokedDevices } from '../model/useRevokedDevices'
import { AccountDeviceName } from './AccountDeviceName'
import { AccountLoading, AccountSection } from './AccountSection'
import styles from './CloudAccount.module.scss'

interface Props {
  api: CloudGateway
  status: CloudStatus
  registered: { items: CloudDevice[]; loading: boolean; error: boolean; load(): void }
  refreshRevision: number
  membershipInitialized: boolean
  busy: boolean
  focusDevice?: { deviceId: string }
  renderDeviceActions?(device: CloudDevice): ReactNode
  run: <T>(action: () => Promise<T>) => Promise<T | undefined>
  onRemove(device: CloudManagedDevice, action: 'revoke' | 'delete', trigger: HTMLElement): void
}

export function DeviceTrustStatus({ status }: { status: CloudDevice['status'] }) {
  const { t } = useTranslation()
  const Icon = status === 'active' ? ShieldCheck : status === 'pending' ? Clock3 : ShieldOff
  return <span className={styles['device-trust']} data-status={status}>
    <Icon size={13} aria-hidden="true" />{t(`cloud.deviceStates.${status}`)}
  </span>
}

export function AccountDeviceList({
  api, status, registered, refreshRevision, membershipInitialized, busy, focusDevice, renderDeviceActions, run, onRemove,
}: Props) {
  const { t, i18n } = useTranslation()
  const [view, setView] = useState<'registered' | 'revoked'>('registered')
  const canManage = status.device_status === 'active'
  const showingRevoked = canManage && view === 'revoked'
  const revoked = useRevokedDevices(api, status.generation, showingRevoked, refreshRevision)
  const currentList = showingRevoked ? revoked : registered
  const localIndex = registered.items.findIndex(device => device.id === status.device_id)
  const registeredDevices = localIndex > 0
    ? [registered.items[localIndex], ...registered.items.slice(0, localIndex), ...registered.items.slice(localIndex + 1)]
    : registered.items
  const devices = showingRevoked ? revoked.page?.items ?? [] : registeredDevices
  const { loading, error, load } = currentList
  const deviceFocus = useRef<HTMLDivElement>(null)
  const requestedFocus = useRef<Props['focusDevice']>(undefined)
  const focused = useRef<Props['focusDevice']>(undefined)

  useEffect(() => {
    if (!focusDevice || requestedFocus.current === focusDevice) return
    requestedFocus.current = focusDevice
    setView('registered')
  }, [focusDevice])
  useEffect(() => {
    if (showingRevoked || !focusDevice || focused.current === focusDevice || !deviceFocus.current) return
    focused.current = focusDevice
    deviceFocus.current.scrollIntoView?.({ block: 'nearest' })
    deviceFocus.current.focus({ preventScroll: true })
  }, [registered.items, focusDevice, showingRevoked])

  const formatDate = (value?: string) => {
    if (!value) return '—'
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(i18n.resolvedLanguage)
  }

  return <AccountSection title={t('cloud.deviceList')} icon={<Laptop size={18} />} extra={<>
    {canManage && <ManagementFilterTabs className={styles['device-filters']} activeKey={view} aria-label={t('cloud.deviceFilter')}
      items={[{ key: 'registered', label: t('cloud.deviceViews.registered') }, { key: 'revoked', label: t('cloud.deviceViews.revoked') }]}
      onChange={key => setView(key === 'revoked' ? 'revoked' : 'registered')} />}
    <Button icon={<RefreshCw size={15} />} loading={loading} disabled={busy || loading} onClick={() => void load()}>{t('cloud.refresh')}</Button>
  </>}>
    {error && <FeedbackMessage type="warning" title={t('cloud.devicesLoadFailed')}
      action={<Button disabled={busy || loading} onClick={() => void load()}>{t('cloud.retry')}</Button>} />}
    {devices.length > 0 ? <Table<CloudDevice | CloudManagedDevice> key={view} className={styles.table} size="small" rowKey="id"
      pagination={false} dataSource={devices} tableLayout="auto" scroll={{ x: 820 }} aria-busy={loading || undefined}
      styles={{ content: { borderRadius: 0 }, header: { cell: { borderRadius: 0 } } }}
      columns={[
        {
          title: t('cloud.deviceColumns.name'), key: 'device', minWidth: 220,
          render: (_, device) => {
            const local = !showingRevoked && device.id === status.device_id
            const shouldFocus = !showingRevoked && device.id === focusDevice?.deviceId
            return <div className={styles['list-identity']} ref={shouldFocus ? deviceFocus : undefined} tabIndex={shouldFocus ? -1 : undefined}>
              <span className={styles['list-icon']}><DevicePlatformIcon platform={device.platform} /></span>
              <div className={`${styles.identity} ${styles['device-name']}`}>
                <div className={styles['device-title']}>
                  {local && 'user_id' in device
                    ? <AccountDeviceName api={api} generation={status.generation} device={device} busy={busy} run={run} onChanged={registered.load} />
                    : <Tooltip title={device.name}><strong>{device.name}</strong></Tooltip>}
                  {local && <Tag className={styles['local-device']}>{t('cloud.localDevice')}</Tag>}
                </div>
                <small><Tooltip title={device.id}><span className={styles.identifier}>{device.id}</span></Tooltip></small>
              </div>
            </div>
          },
        },
        {
          title: t('cloud.deviceColumns.authorization'), key: 'status', width: 104,
          render: (_, device) => <DeviceTrustStatus status={device.status} />,
        },
        {
          title: t('cloud.deviceColumns.created'), key: 'created', width: 136,
          render: (_, device) => <span className={styles['table-date']}>{formatDate(device.created_at)}</span>,
        },
        {
          title: t('cloud.deviceColumns.lastActive'), key: 'lastActive', width: 136,
          render: (_, device) => <span className={styles['table-date']}>{formatDate(device.last_active_at)}</span>,
        },
        {
          // 自动表格布局保留操作所需的最小宽度，剩余空间分给设备名称。
          title: t('cloud.deviceColumns.actions'), key: 'actions', width: 1, align: showingRevoked ? 'center' : undefined,
          render: (_, device) => <div className={styles['device-actions']}>
            {!showingRevoked && 'user_id' in device && renderDeviceActions?.(device)}
            {device.id !== status.device_id && <span className={styles['device-management']}>
              {!showingRevoked && <Button size="small" type="text" className={styles['device-action']} data-device-action="revoke"
                icon={<ShieldMinus size={14} aria-hidden="true" />}
                disabled={busy || device.status !== 'active' || !membershipInitialized || !canManage}
                onClick={event => onRemove(device, 'revoke', event.currentTarget)}>{t('cloud.revoke')}</Button>}
              {canManage && <Tooltip title={t('cloud.deleteDevice')} trigger={['hover', 'focus']}>
                <Button size="small" type="text" className={styles['device-action']} data-device-action="delete"
                  icon={<Trash2 size={15} aria-hidden="true" />} aria-label={t('app.delete')} aria-description={device.name}
                  disabled={busy || showingRevoked && loading} onClick={event => onRemove(device, 'delete', event.currentTarget)} />
              </Tooltip>}
            </span>}
          </div>,
        },
      ]} />
      : loading ? <AccountLoading />
        : !error && <WorkspaceEmptyState className={styles.empty} icon={<Laptop size={20} />}
          title={t(!showingRevoked ? 'cloud.noDevices' : revoked.hasPrevious ? 'cloud.noDevicesOnPage' : 'cloud.noRevokedDevices')} />}
    {showingRevoked && (revoked.hasPrevious || revoked.hasNext) && <div className={styles['device-pagination']}>
      <Button size="small" disabled={!revoked.hasPrevious || busy} onClick={() => revoked.move('previous')}>{t('cloud.devicePrevious')}</Button>
      <Button size="small" disabled={!revoked.hasNext || loading || busy} onClick={() => revoked.move('next')}>{t('cloud.deviceNext')}</Button>
    </div>}
  </AccountSection>
}
