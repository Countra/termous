import { App as AntdApp, Popover, type InputRef } from 'antd'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FileAccessProfile } from '#entities/file-access-profile'
import type { RemoteDesktopAccessProfile } from '#entities/remote-desktop'
import type { SSHAccessProfile } from '#entities/ssh-access-profile'
import { SessionNewTabButton, termousNotificationClassName } from '#shared/ui'
import {
  buildSessionProfileQuickConnectItems,
  filterSessionProfileQuickConnectItems,
  type SessionProfileQuickConnectHost,
} from '../model/sessionProfileQuickConnect.ts'
import { SessionProfileQuickConnectPanel } from './SessionProfileQuickConnectPanel.tsx'
import styles from './SessionQuickConnect.module.scss'

export type SessionProfileQuickConnectProps = (
  | { intent: 'terminal'; profiles?: never }
  | { intent: 'files'; profiles: FileAccessProfile[] }
  | { intent: 'remote_desktop'; profiles: RemoteDesktopAccessProfile[] }
) & {
  hosts: readonly SessionProfileQuickConnectHost[]
  localHostId?: string
  sshAccessProfiles: SSHAccessProfile[]
  triggerLabel: string
  active?: boolean
  actionBusy?: boolean
  getHostIconUrl?: (iconId: string) => string
  onConnect: (profileId: string) => Promise<unknown>
  onOpenLauncher?: () => void
}

export function SessionProfileQuickConnect(props: SessionProfileQuickConnectProps) {
  const { hosts, localHostId, sshAccessProfiles, triggerLabel, active = true, actionBusy = false, getHostIconUrl, onConnect, onOpenLauncher } = props
  const { t } = useTranslation()
  const { notification } = AntdApp.useApp()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [pendingId, setPendingId] = useState<string | null>(null)
  const pendingRef = useRef(false)
  const openCycle = useRef(0)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<InputRef>(null)
  const panelRef = useRef<HTMLElement>(null)
  const { intent, profiles } = props
  const visible = active && open
  const busy = actionBusy || pendingId !== null
  const items = useMemo(() => buildSessionProfileQuickConnectItems(
    {
      sshAccessProfiles,
      fileAccessProfiles: intent === 'files' ? profiles : [],
      remoteDesktopProfiles: intent === 'remote_desktop' ? profiles : [],
    }, intent, hosts,
  ).filter(item => !localHostId || item.profile.hostId !== localHostId), [intent, profiles, hosts, sshAccessProfiles, localHostId])
  const filteredItems = useMemo(() => filterSessionProfileQuickConnectItems(items, query), [items, query])

  useEffect(() => {
    if (active) return
    openCycle.current += 1
    setOpen(false)
    setQuery('')
  }, [active])

  const changeOpen = (next: boolean) => {
    openCycle.current += 1
    setOpen(active && next)
    if (!next) setQuery('')
  }
  const closeAndFocus = () => {
    changeOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }
  const connect = async (profileId: string) => {
    if (!visible || actionBusy || pendingRef.current) return
    if (!items.some((item) => item.profile.profileId === profileId && !item.unavailableReason)) return
    pendingRef.current = true
    setPendingId(profileId)
    const cycle = openCycle.current
    try {
      await onConnect(profileId)
      // 请求完成不能关闭用户在等待期间重新打开的菜单。
      if (openCycle.current === cycle) {
        const focused = document.activeElement
        // 仅回收菜单内部或因禁用选项丢失的焦点，保留业务层主动聚焦的工作区。
        const restoreFocus = focused === document.body || panelRef.current?.contains(focused)
        changeOpen(false)
        if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
      }
    } catch (error) {
      notification.error({
        title: t('workbench.quickConnect.profiles.connectFailed'),
        description: error instanceof Error ? error.message : t('app.error'),
        className: termousNotificationClassName,
      })
      if (openCycle.current === cycle && document.activeElement === document.body) {
        inputRef.current?.focus({ preventScroll: true })
      }
    } finally {
      pendingRef.current = false
      setPendingId(null)
    }
  }

  return (
    <Popover open={visible} trigger="click" placement="bottomLeft" arrow={false} destroyOnHidden
      classNames={{ root: styles.popover }} onOpenChange={changeOpen}
      afterOpenChange={(shown) => {
        if (!shown) return
        queueMicrotask(() => {
          const trigger = triggerRef.current
          if (trigger?.getAttribute('aria-expanded') !== 'true') return
          const focused = trigger.ownerDocument.activeElement
          if (focused === trigger || focused === trigger.ownerDocument.body) {
            inputRef.current?.focus({ preventScroll: true })
          }
        })
      }}
      content={(
        <SessionProfileQuickConnectPanel intent={intent} active={visible} inputRef={inputRef} panelRef={panelRef} items={filteredItems} totalCount={items.length}
          query={query} busy={busy} pendingId={pendingId} getHostIconUrl={getHostIconUrl}
          onQueryChange={setQuery} onConnect={(id) => { void connect(id) }} onClose={closeAndFocus}
          onOpenLauncher={onOpenLauncher ? () => { changeOpen(false); onOpenLauncher() } : undefined}
        />
      )}
    >
      <SessionNewTabButton ref={triggerRef} label={triggerLabel} active={visible} busy={pendingId !== null}
        aria-haspopup="dialog" aria-expanded={visible}
      />
    </Popover>
  )
}
