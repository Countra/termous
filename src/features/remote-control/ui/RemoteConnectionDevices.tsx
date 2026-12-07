import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, Tooltip } from 'antd'
import { ArrowUpRight, ChevronRight, CircleAlert, LoaderCircle, LogIn, MonitorSmartphone, RefreshCw, ShieldCheck, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CloudStatus, RemoteConnectionStatusRow, RemoteDevice, RemoteLauncher } from '#common/contracts'
import { unwrap } from '#entities/remote-control'
import { WorkspaceEmptyState } from '#shared/ui'
import { remoteCopy, remoteErrorText } from '../model/copy'
import { RemoteConnectionDeviceDetails, type DeviceDetailsMode, type DeviceDetailsSelection } from './RemoteConnectionDeviceDetails'
import styles from './RemoteConnectionDevices.module.scss'

type Account = Pick<CloudStatus, 'authenticated' | 'device_id' | 'device_status' | 'phase'>

interface Props {
  account?: Account
  generation?: string
  api: Pick<RemoteLauncher, 'devices' | 'open'>
  connections: readonly RemoteConnectionStatusRow[]
  details?: DeviceDetailsSelection
  onDetailsChange(key: string, mode?: DeviceDetailsMode): void
  focusWindow?(row: RemoteConnectionStatusRow): Promise<void>
  onOpenAccount(): void
  onOpened(): void
}

interface Directory {
  devices?: RemoteDevice[]
  loading: boolean
  error?: { cause: unknown }
}

const presenceRefreshMs = 15_000

export function RemoteConnectionDevices({ account, generation, api, connections, details, onDetailsChange, focusWindow, onOpenAccount, onOpened }: Props) {
  const { t } = useTranslation()
  const unavailable = account?.phase === 'unconfigured' || account?.phase === 'unavailable'
  if (!unavailable && generation && typeof api.devices === 'function' && typeof api.open === 'function') {
    return <OnlineDevices key={generation} api={api} generation={generation} localDeviceId={account?.device_id}
      connections={connections} details={details} onDetailsChange={onDetailsChange}
      focusWindow={focusWindow} onOpenAccount={onOpenAccount} onOpened={onOpened} />
  }

  if (!account && !generation) {
    return <div className={styles.loading} role="status"><LoaderCircle size={17} className={styles.spinner} aria-hidden="true" />
      {t('remoteConnections.devicesPanel.checkingAccount')}</div>
  }

  const signedOut = !unavailable && account?.authenticated === false
  const needsAuthorization = !unavailable && account?.authenticated && account.device_status !== 'active'
  const Icon = signedOut ? UserRound : needsAuthorization ? ShieldCheck : CircleAlert
  const title = signedOut ? 'remoteConnections.devicesPanel.signIn' : needsAuthorization
    ? account.device_status === 'revoked' ? 'remoteConnections.devicesPanel.revoked' : 'remoteConnections.devicesPanel.pending'
    : 'remoteConnections.unavailable'

  return <div className={styles.body}><WorkspaceEmptyState className={styles.empty} icon={<Icon size={19} aria-hidden="true" />}
    title={t(title)} description={signedOut ? t('remoteConnections.devicesPanel.signInHint') : undefined}
    action={(signedOut || needsAuthorization) && <Button className={styles['empty-action']} color="primary"
      variant={signedOut ? 'solid' : 'filled'} size="small" icon={signedOut ? <LogIn size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
      iconPlacement={signedOut ? 'start' : 'end'} onClick={onOpenAccount}>
      {t(signedOut ? 'remoteConnections.devicesPanel.login' : 'remoteConnections.devicesPanel.manage')}
    </Button>} /></div>
}

function OnlineDevices({ api, generation, localDeviceId, connections, details, onDetailsChange, focusWindow, onOpenAccount, onOpened }: Omit<Props, 'account' | 'generation'> & {
  generation: string
  localDeviceId?: string
}) {
  const { t, i18n } = useTranslation()
  const copy = remoteCopy(i18n.language.startsWith('zh') ? 'zh-CN' : 'en-US')
  const [directory, setDirectory] = useState<Directory>({ loading: true })
  const [opening, setOpening] = useState<string>()
  const [openError, setOpenError] = useState<{ cause: unknown }>()
  const scope = useRef<{ reading: boolean; opening: boolean }>(undefined)
  const refreshButton = useRef<HTMLButtonElement>(null)
  const focusedAction = useRef<HTMLElement>(undefined)

  const refresh = useCallback(async () => {
    const request = scope.current
    if (!request || request.reading) return
    request.reading = true
    setDirectory(previous => ({ ...previous, loading: true }))
    try {
      const devices = unwrap(await api.devices(generation))
      if (scope.current === request) setDirectory({ devices, loading: false })
    } catch (error) {
      if (scope.current === request) setDirectory(previous => ({ ...previous, loading: false, error: { cause: error } }))
    } finally {
      request.reading = false
    }
  }, [api, generation])

  useEffect(() => {
    scope.current = { reading: false, opening: false }
    // 仅在设备标签可见时读取在线状态。IPC 返回后需校验当前标签和账号。
    const refreshVisible = () => { if (!document.hidden) void refresh() }
    refreshVisible()
    const timer = window.setInterval(refreshVisible, presenceRefreshMs)
    document.addEventListener('visibilitychange', refreshVisible)
    return () => {
      scope.current = undefined
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshVisible)
    }
  }, [refresh])

  async function openDevice(device: RemoteDevice, name: string, existing?: RemoteConnectionStatusRow) {
    const request = scope.current
    if (!request || request.opening) return
    request.opening = true
    setOpening(device.id)
    setOpenError(undefined)
    try {
      if (existing && focusWindow) await focusWindow(existing)
      else unwrap(await api.open(generation, device.id, name))
      if (scope.current === request) onOpened()
    } catch (error) {
      if (scope.current !== request) return
      setOpenError({ cause: error })
      void refresh()
    } finally {
      request.opening = false
      if (scope.current === request) setOpening(undefined)
    }
  }

  const { devices, loading, error } = directory
  const language = i18n.resolvedLanguage ?? i18n.language
  const unknownDevice = t('remoteConnections.unknownDevice')
  const targets = useMemo(() => {
    const names = new Intl.Collator(language)
    return (devices ?? []).filter(device => device.id !== localDeviceId && !device.local_debug
      && device.trust === 'active' && device.online === 'online'
      && device.advertisement?.host_enabled === true && device.advertisement.protocol === 'termous-remote-v1')
      .map(device => ({ device, name: device.name?.trim() || unknownDevice }))
      .sort((left, right) => names.compare(left.name, right.name) || left.device.id.localeCompare(right.device.id))
  }, [devices, language, localDeviceId, unknownDevice])
  const activeDetails = details && targets.some(({ device }) => device.id === details.key) ? details : undefined

  useLayoutEffect(() => {
    if (details && !activeDetails) onDetailsChange(details.key)
    if (focusedAction.current && !focusedAction.current.isConnected && document.activeElement === document.body) {
      refreshButton.current?.focus({ preventScroll: true })
    }
  }, [targets, activeDetails, details, onDetailsChange])

  const outbound = new Map<string, RemoteConnectionStatusRow>()
  for (const row of connections) {
    if (row.direction === 'outbound' && !outbound.has(row.device.id)) outbound.set(row.device.id, row)
  }
  const unknownPlatform = t('cloud.unknownPlatform')
  const refreshLabel = t('remoteConnections.devicesPanel.refresh')
  const refreshIcon = <RefreshCw size={14} className={loading ? styles.spinner : undefined} aria-hidden="true" />
  const refreshEmpty = <Button ref={refreshButton} className={styles['empty-action']} size="small" icon={refreshIcon}
    aria-label={error ? undefined : refreshLabel} aria-disabled={loading} aria-busy={loading || undefined} onClick={() => void refresh()}>
    {t(error ? 'cloud.retry' : 'cloud.refresh')}
  </Button>

  return <div className={styles.panel} onFocusCapture={event => { focusedAction.current = event.target }}>
    {targets.length > 0 && <div className={styles.toolbar}>
      <span className={styles['directory-status']} role="status">
        {error && <CircleAlert size={13} aria-hidden="true" />}
        {error ? t('remoteConnections.devicesPanel.refreshFailed') : t('remoteConnections.devicesPanel.count', { count: targets.length })}
      </span>
      <Tooltip title={refreshLabel}>
        <button ref={refreshButton} type="button" className={styles.refresh} aria-label={refreshLabel}
          aria-disabled={loading} aria-busy={loading || undefined} onClick={() => void refresh()}>
          {refreshIcon}
        </button>
      </Tooltip>
    </div>}
    {openError && <div className={styles.notice} role="alert"><CircleAlert size={15} aria-hidden="true" />
      <span>{remoteErrorText(copy, openError.cause)}</span></div>}
    <div className={styles.body} onScroll={event => {
      if (!activeDetails) return
      const focused = document.activeElement
      if (focused === focusedAction.current && !event.currentTarget.contains(focused)) {
        refreshButton.current?.focus({ preventScroll: true })
      }
      onDetailsChange(activeDetails.key)
    }}>
      {targets.length > 0 ? <ul className={styles.list}>{targets.map(({ device, name }) => {
        const platform = device.advertisement.platform
        const platformLabel = platform ? t(`remoteConnections.platforms.${platform}`, { defaultValue: unknownPlatform }) : unknownPlatform
        const existing = outbound.get(device.id)
        const focusable = existing?.can_focus && focusWindow ? existing : undefined
        const pending = opening === device.id
        const waiting = existing?.phase === 'closing' || (existing?.phase === 'connecting' || existing?.phase === 'recovering') && !focusable
        const action = pending ? t('remoteConnections.devicesPanel.opening')
          : waiting ? t(`remoteConnections.${existing.phase}`)
          : focusable ? t('remoteConnections.devicesPanel.openWindow') : t('remoteConnections.devicesPanel.connect')
        const unavailable = Boolean(opening || error && !focusable) || waiting
        return <RemoteConnectionDeviceDetails key={device.id} rowClassName={styles.row} device={{ id: device.id, platform }}
          name={name} platform={platformLabel} presence={error ? 'unknown' : 'online'} hoverEnabled
          mode={activeDetails?.key === device.id ? activeDetails.mode : undefined}
          onModeChange={mode => onDetailsChange(device.id, mode)}
          caption={<small className={styles.caption}>{platformLabel}
            {existing && !waiting && <> · {t(`remoteConnections.${existing.phase}`)}</>}</small>}>
          <button type="button" className={styles.action} aria-label={`${action} · ${name}`}
            aria-disabled={unavailable} aria-busy={pending || undefined}
            onClick={() => { if (!unavailable) void openDevice(device, name, focusable) }}>
            {action}{pending ? <LoaderCircle size={15} className={styles.spinner} aria-hidden="true" /> : <ArrowUpRight size={15} aria-hidden="true" />}
          </button>
        </RemoteConnectionDeviceDetails>
      })}</ul> : error ? <WorkspaceEmptyState className={styles.empty} icon={<CircleAlert size={19} aria-hidden="true" />}
        title={t('remoteConnections.devicesPanel.readFailed')} description={remoteErrorText(copy, error.cause)}
        action={refreshEmpty} />
        : !devices ? <div className={styles.loading} role="status"><LoaderCircle size={17} className={styles.spinner} aria-hidden="true" />
          {t('remoteConnections.devicesPanel.loading')}</div>
          : <WorkspaceEmptyState className={styles.empty} icon={<MonitorSmartphone size={21} aria-hidden="true" />}
            title={<span role="status">{t('remoteConnections.devicesPanel.empty')}</span>} description={t('remoteConnections.devicesPanel.emptyHint')}
            action={<>
              <Button className={styles['empty-action']} color="primary" variant="filled" size="small"
                icon={<ChevronRight size={14} aria-hidden="true" />} iconPlacement="end" onClick={onOpenAccount}>
                {t('remoteConnections.devicesPanel.manage')}
              </Button>
              {refreshEmpty}
            </>} />}
    </div>
  </div>
}
