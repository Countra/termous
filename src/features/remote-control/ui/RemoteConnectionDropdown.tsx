import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Dropdown, Tabs, Tooltip } from 'antd'
import { ArrowDownLeft, ArrowUpRight, CircleAlert, Laptop, Link2, MonitorSmartphone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { remoteConnectionKey, type CloudStatus, type RemoteAccessLocation, type RemoteConnectionSelection, type RemoteConnectionStatusRow } from '#common/contracts'
import { getTermousBridge } from '#shared/bridge'
import { RemoteError, unwrap, useRemoteConnectionStatus } from '#entities/remote-control'
import { RemoteConnectionDevices } from './RemoteConnectionDevices'
import { RemoteConnectionRow } from './RemoteConnectionRow'
import type { DeviceDetailsMode, DeviceDetailsSelection } from './RemoteConnectionDeviceDetails'
import { useRemoteConnectionFeedback } from './useRemoteConnectionFeedback'
import { RemoteFileTransferPanel } from './direct-transfer/RemoteFileTransferPanel'
import type { RemoteTransferParent } from '#common/contracts'
import styles from './RemoteConnectionDropdown.module.scss'

const directions = ['inbound', 'outbound'] as const
const emptyRows: RemoteConnectionStatusRow[] = []

type ConnectionTab = 'connections' | 'devices'

interface Props {
  generation?: string
  account?: Pick<CloudStatus, 'authenticated' | 'device_id' | 'device_status' | 'phase'>
  onOpenAccount(): void
  onView(target: RemoteAccessLocation): void
}

export function RemoteConnectionDropdown({ generation, account, onOpenAccount, onView }: Props) {
  const { t } = useTranslation()
  const api = getTermousBridge()?.remoteControl
  const transferBridge = getTermousBridge()?.remoteFileTransfer
  const status = useRemoteConnectionStatus(!!generation && !!api?.connectionStatus)
  const snapshot = generation && status.snapshot?.generation === generation ? status.snapshot : null
  const scope = snapshot ? JSON.stringify([snapshot.instance_id, snapshot.generation]) : ''
  const [open, setOpen] = useState(false)
  const [transfer, setTransfer] = useState<{ parent: RemoteTransferParent; name: string }>()
  const [tab, setTab] = useState<ConnectionTab>('devices')
  const [stopping, setStopping] = useState<{ scope: string; key: string }>()
  const [confirmation, setConfirmation] = useState<{ key: string; target: RemoteConnectionSelection }>()
  const [details, setDetails] = useState<DeviceDetailsSelection & { scope: string; tab: ConnectionTab }>()
  const current = useRef(scope)
  current.current = scope
  const stoppingKey = stopping?.scope === scope ? stopping.key : undefined
  const trigger = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const focusRow = useRef<string>(undefined)
  const focusedRow = useRef<string>(undefined)
  const id = useId()
  const rows = snapshot?.connections ?? emptyRows
  const live = !!snapshot?.available && !status.stale
  const { show, trackClose, isClosing } = useRemoteConnectionFeedback(scope, live ? snapshot?.close_results : undefined)
  const availableRows = live ? rows.filter(row => !isClosing(remoteConnectionKey(row))) : emptyRows
  const count = availableRows.filter(row => row.phase === 'connected').length
  const pending = availableRows.filter(row => row.phase === 'connecting' || row.phase === 'recovering').length
  const detailScope = tab === 'connections' ? scope : generation
  const openDetails = open && details?.tab === tab && details.scope === detailScope ? details : undefined
  const activeDetails = openDetails && (tab === 'devices' || rows.some(row => remoteConnectionKey(row) === openDetails.key)) ? openDetails : undefined
  const connectionDetails = activeDetails?.tab === 'connections' ? activeDetails : undefined
  const confirmationKey = open && live && !stoppingKey && confirmation && confirmation.target.instance_id === snapshot?.instance_id
    && confirmation.target.generation === generation && rows.some(row =>
      remoteConnectionKey(row) === confirmation.key
      && row.connection_id === confirmation.target.connection_id
      && row.connection_generation === confirmation.target.connection_generation
      && (row.phase === 'connected' || row.phase === 'recovering')) ? confirmation.key : undefined

  const dismiss = (restore = false) => {
    setOpen(false)
    setDetails(undefined)
    setConfirmation(undefined)
    focusRow.current = undefined
    focusedRow.current = undefined
    if (restore) trigger.current?.focus({ preventScroll: true })
  }

  const showMenu = () => {
    if (!open) setTab(rows.length > 0 ? 'connections' : 'devices')
    setOpen(true)
  }

  const selectedTab = () => content.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
  const focusMenu = () => {
    if (trigger.current?.getAttribute('aria-expanded') === 'true') {
      (selectedTab() ?? content.current)?.focus({ preventScroll: true })
    }
  }

  const navigateList = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      // 下拉列表含独立按钮，内部 Tab 按文档顺序移动，边界交还顶栏焦点。
      event.stopPropagation()
      const actions = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), [role="tab"], [role="tabpanel"]'))
        .filter(element => element.tabIndex >= 0 && !element.closest('[hidden], [aria-hidden="true"]'))
      const edge = event.shiftKey ? actions[0] : actions[actions.length - 1]
      if (!edge || document.activeElement === edge || event.shiftKey && document.activeElement === event.currentTarget) {
        event.preventDefault()
        dismiss(true)
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (activeDetails) setDetails(undefined)
      else if (confirmationKey) {
        focusRow.current = confirmationKey
        setConfirmation(undefined)
      }
      else dismiss(true)
    }
  }

  useLayoutEffect(() => {
    if (!open || !content.current) return
    if (confirmation && !confirmationKey) {
      // 连接身份变化或状态失效时清除旧确认，避免恢复后重新出现。
      if (focusedRow.current === confirmation.key) focusRow.current = confirmation.key
      setConfirmation(undefined)
    }
    const focusedIsGone = focusedRow.current && !rows.some(row => remoteConnectionKey(row) === focusedRow.current)
    const lostFocus = document.activeElement === document.body && focusedRow.current !== undefined
    if (!focusRow.current && !focusedIsGone && !lostFocus) return
    const row = Array.from(content.current.querySelectorAll<HTMLElement>('[data-connection-key]'))
      .find(element => element.dataset.connectionKey === focusRow.current)
    const action = row?.querySelector<HTMLElement>('[data-stop-action]:enabled') ?? row?.querySelector<HTMLElement>('button:enabled')
    const fallback = content.current.querySelector<HTMLElement>('[role="tabpanel"][aria-hidden="false"] button:enabled')
      ?? selectedTab() ?? content.current
    focusRow.current = undefined
    const target = action ?? fallback
    target.focus({ preventScroll: true })
  }, [open, confirmation, confirmationKey, stoppingKey, rows])

  const changeDetails = useCallback((key: string, mode?: DeviceDetailsMode) => {
    if (!open || !detailScope || mode === 'hover' && confirmationKey) return
    if (mode === 'pinned' && tab === 'connections') setConfirmation(undefined)
    setDetails(previous => {
      const current = previous?.tab === tab && previous.scope === detailScope ? previous : undefined
      if (!mode) return current?.key === key ? undefined : previous
      if (mode === 'hover' && current?.mode === 'pinned') return previous
      return { scope: detailScope, tab, key, mode }
    })
  }, [open, confirmationKey, detailScope, tab])

  if (!api?.connectionStatus) return null

  const select = (row: RemoteConnectionStatusRow): RemoteConnectionSelection | undefined => {
    if (!snapshot || !live || row.phase === 'closing') return
    const key = remoteConnectionKey(row)
    if (stoppingKey === key || isClosing(key)) return
    return { generation: snapshot.generation, instance_id: snapshot.instance_id, connection_id: row.connection_id,
      connection_generation: row.connection_generation, operation_id: row.operation_id }
  }

  const changeConfirmation = (row: RemoteConnectionStatusRow, visible: boolean) => {
    const key = remoteConnectionKey(row)
    if (!visible) {
      setConfirmation(previous => previous?.key === key ? undefined : previous)
      return
    }
    const target = select(row)
    if (!target || stoppingKey || row.phase === 'connecting') return
    setDetails(undefined)
    setConfirmation({ key, target })
  }

  const view = async (row: RemoteConnectionStatusRow, name: string) => {
    const target = select(row)
    if (!target || !api.viewConnection) return
    setDetails(undefined)
    setConfirmation(undefined)
    try {
      const result = await api.viewConnection(target)
      if (current.current !== scope) return
      if (!result.ok) { show(remoteConnectionKey(row), 'viewFailed', name); return }
      dismiss(result.value === null)
      if (result.value) onView(result.value)
    } catch {
      if (current.current === scope) show(remoteConnectionKey(row), 'viewFailed', name)
    }
  }

  const viewConnection = api.viewConnection
  const focusWindow = viewConnection && (async (row: RemoteConnectionStatusRow) => {
    const target = select(row)
    if (!target) throw new RemoteError('remote_connection_unavailable')
    unwrap(await viewConnection(target))
  })

  const stop = async (row: RemoteConnectionStatusRow, name: string) => {
    const target = select(row)
    if (!target || !api.stopConnection || stoppingKey) return
    const key = remoteConnectionKey(row)
    const canceling = row.phase === 'connecting'
    const failed = canceling ? 'cancelFailed' : 'disconnectFailed'
    const uncertain = canceling ? 'cancelUncertain' : 'disconnectUncertain'
    if (confirmationKey === key || content.current?.contains(document.activeElement)) focusRow.current = key
    setDetails(undefined)
    setConfirmation(undefined)
    setStopping({ scope, key })
    try {
      const result = await api.stopConnection(target)
      if (current.current !== scope) return
      if (!result.ok) show(key, result.uncertain ? uncertain : failed, name)
      else if (result.value) trackClose(key, name, result.value)
      else show(key, 'canceled', name)
    } catch {
      if (current.current === scope) show(key, uncertain, name)
    } finally {
      if (current.current === scope) setStopping(undefined)
    }
  }

  const service = !generation ? 'signIn' : status.stale || !snapshot ? 'syncing' : !snapshot.available ? 'unavailable'
    : snapshot.signaling === 'offline' ? 'signalingOffline' : undefined
  const title = t('remoteConnections.title')
  const triggerLabel = live ? t('remoteConnections.trigger', { count }) : title

  const connectionList = <>
    {service && <div className={styles.service} role="status" data-warning={service === 'signalingOffline' || service === 'unavailable'}>
      <CircleAlert size={14} strokeWidth={1.8} aria-hidden="true" />
      <span>{t(`remoteConnections.${service}`)}</span>
    </div>}
    <div className={styles.scroll} onScroll={() => {
      const anchorKey = connectionDetails?.key ?? confirmationKey
      if (!anchorKey) return
      // 滚动会让浮层远离锚点，先把浮层内的焦点交还列表。
      const focused = document.activeElement
      if (focusedRow.current === anchorKey && focused !== document.body && !content.current?.contains(focused)) {
        content.current?.focus({ preventScroll: true })
      }
      setDetails(undefined)
      setConfirmation(undefined)
    }}>
      {rows.length === 0 && live && <div className={styles.empty}>
        <MonitorSmartphone size={22} strokeWidth={1.55} aria-hidden="true" />
        <span>{t('remoteConnections.empty')}</span>
      </div>}
      {directions.map(direction => {
        const items = rows.filter(row => row.direction === direction)
        if (!items.length) return null
        const Direction = direction === 'inbound' ? ArrowDownLeft : ArrowUpRight
        return <section key={direction} className={styles.group} aria-label={t(`remoteConnections.${direction}`)}>
          <h3><Direction size={14} strokeWidth={1.85} aria-hidden="true" />{t(`remoteConnections.${direction}`)}</h3>
          <ul>{items.map(row => {
            const key = remoteConnectionKey(row)
            return <RemoteConnectionRow key={key} row={row} active={live} busy={stoppingKey === key || isClosing(key)}
              confirming={confirmationKey === key} hoverEnabled={open && !confirmationKey} stopDisabled={!!stoppingKey}
              details={connectionDetails?.key === key ? connectionDetails.mode : undefined} onDetailsChange={mode => changeDetails(key, mode)}
              onView={name => void view(row, name)} onConfirmChange={visible => changeConfirmation(row, visible)}
              onTransfer={transferBridge && generation && row.file_transfer && row.phase === 'connected' &&
                row.connection_id && row.connection_generation ? name => {
                  setTransfer({ name, parent: { generation, connection_id: row.connection_id!, connection_generation: row.connection_generation! } })
                  dismiss()
                } : undefined}
              onStop={name => { if (row.phase === 'connecting' || confirmationKey === key) void stop(row, name) }} />
          })}</ul>
        </section>
      })}
    </div>
  </>

  return <><Tooltip title={open ? null : title} placement="bottom">
    <Dropdown open={open} trigger={['click']} placement="bottomRight" destroyOnHidden
      align={{ overflow: { shiftX: true, adjustY: true } }} classNames={{ root: styles.dropdown }}
      onOpenChange={next => { if (next) showMenu(); else dismiss() }} popupRender={() =>
        <div id={id} ref={content} className={styles.panel} role="region" aria-label={title} tabIndex={-1}
          onFocusCapture={event => {
            const key = event.target.closest<HTMLElement>('[data-connection-key]')?.dataset.connectionKey
            if (key || event.currentTarget.contains(event.target)) focusedRow.current = key
            else if (confirmationKey) focusedRow.current = confirmationKey
          }}
          onKeyDown={navigateList}>
          <header className={styles.header}>
            <strong>{title}</strong>
            {(count > 0 || pending > 0) && <div className={styles.summary}>
              {count > 0 && <span className={styles['connected-count']}>{t('remoteConnections.connectedCount', { count })}</span>}
              {pending > 0 && <span className={styles['pending-count']}>{t('remoteConnections.pendingCount', { count: pending })}</span>}
            </div>}
          </header>
          <Tabs className={styles.tabs} classNames={{ header: styles['tab-header'], body: styles['tab-body'], content: styles['tab-content'] }}
            activeKey={tab} size="small" tabBarGutter={0} animated={false} destroyOnHidden
            onChange={key => {
              setTab(key === 'devices' ? 'devices' : 'connections')
              setDetails(undefined)
              setConfirmation(undefined)
              focusedRow.current = undefined
              focusRow.current = undefined
            }}
            items={[
              {
                key: 'connections',
                label: <span className={styles['tab-label']}><Link2 size={15} aria-hidden="true" /><span>{t('remoteConnections.current')}</span></span>,
                children: connectionList,
              },
              {
                key: 'devices',
                label: <span className={styles['tab-label']}><Laptop size={15} aria-hidden="true" /><span>{t('remoteConnections.devices')}</span></span>,
                children: open && tab === 'devices' &&
                  <RemoteConnectionDevices api={api} account={account} generation={generation} focusWindow={focusWindow}
                    details={activeDetails} onDetailsChange={changeDetails}
                    connections={live ? rows.map(row => {
                      const key = remoteConnectionKey(row)
                      return stoppingKey === key || isClosing(key) ? { ...row, phase: 'closing' } : row
                    }) : emptyRows}
                    onOpenAccount={() => { dismiss(true); onOpenAccount() }} onOpened={() => dismiss(true)} />,
              },
            ]} />
        </div>}>
      <button ref={trigger} type="button" className={styles.trigger} data-tour="remote-connections" aria-label={triggerLabel} aria-expanded={open}
        aria-description={pending > 0 ? t('remoteConnections.pendingCount', { count: pending }) : undefined}
        data-count={count > 0 || undefined}
        aria-controls={open ? id : undefined} onKeyDown={event => {
          if (open && event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            dismiss(true)
          } else if (open && event.key === 'Tab') {
            event.stopPropagation()
            if (event.shiftKey) dismiss()
            else { event.preventDefault(); focusMenu() }
          } else if (event.key === 'ArrowDown' || !open && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
            if (event.repeat) return
            showMenu()
            requestAnimationFrame(focusMenu)
          }
        }}>
        <span className={styles['trigger-icon']} aria-hidden="true">
          <MonitorSmartphone size={17} strokeWidth={1.8} />
          {pending > 0 && <span className={styles.pending} />}
        </span>
        {count > 0 && <span className={styles.count} aria-hidden="true">{count}</span>}
      </button>
    </Dropdown>
  </Tooltip>
    {transferBridge && transfer?.parent.generation === generation && transfer && <RemoteFileTransferPanel
      key={JSON.stringify(transfer.parent)}
      bridge={transferBridge} parent={transfer.parent} peer={transfer.name} onClose={() => { setTransfer(undefined); trigger.current?.focus({ preventScroll: true }) }} />}
  </>
}
