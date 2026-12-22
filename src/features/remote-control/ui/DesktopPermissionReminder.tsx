import { App, Button } from 'antd'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DesktopPermission, RemotePolicy } from '#common/contracts'
import { unwrap, useRemoteConnectionStatus } from '#entities/remote-control'
import { getTermousBridge } from '#shared/bridge'
import { termousNotificationClassName } from '#shared/ui'
import { checkDesktopPermissions, missingPermission, onDesktopPolicySaved, sharedDesktopPermissions } from '../model/desktopPermissions'

interface Props {
  generation: string
  blocked: boolean
  onOpen(): void
}

const reminderKey = 'mac-desktop-permissions'

export function DesktopPermissionReminder(props: Props) {
  const { snapshot, stale } = useRemoteConnectionStatus()
  const shown = useRef(new Set<DesktopPermission>())
  if (!snapshot?.available || !snapshot.instance_id || stale || snapshot.generation !== props.generation) return null
  return <PermissionCheck key={snapshot.instance_id} {...props} shown={shown.current} />
}

function PermissionCheck({ generation, blocked, onOpen, shown }: Props & { shown: Set<DesktopPermission> }) {
  const { notification } = App.useApp()
  const { i18n } = useTranslation()
  const [policy, setPolicy] = useState<RemotePolicy>()
  const checked = useRef<RemotePolicy>(undefined)
  const [visible, setVisible] = useState(() => !document.hidden && document.hasFocus())

  useEffect(() => onDesktopPolicySaved((id, value) => {
    if (id !== generation) return
    setPolicy(previous => previous && previous.revision >= value.revision ? previous : value)
  }), [generation])

  useEffect(() => {
    const bridge = getTermousBridge()?.remoteControl
    if (!visible || policy || !bridge?.policy) return
    let current = true
    // 等待本机策略确认即可，信令离线不影响本机权限。
    void bridge.policy(generation).then(result => unwrap(result)).catch(() => undefined).then(value => {
      // 未取得策略时不猜测授权范围，下一次回到前台重试。
      if (current && value) setPolicy(previous => previous && previous.revision >= value.revision ? previous : value)
    })
    return () => { current = false }
  }, [generation, policy, visible])

  useEffect(() => {
    const refresh = () => setVisible(!document.hidden && document.hasFocus())
    window.addEventListener('focus', refresh)
    window.addEventListener('blur', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('blur', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  const remind = useEffectEvent((permission: DesktopPermission, rejected = false) => {
    const zh = i18n.language.startsWith('zh')
    notification.warning({
      key: reminderKey, title: zh ? 'Mac 桌面共享' : 'Mac desktop sharing',
      description: rejected ? (zh ? '系统拒绝了画面采集，请检查这台 Mac 的隐私设置。' : 'Capture was denied. Check privacy settings on this Mac.')
        : permission === 'screen'
        ? (zh ? '要共享这台 Mac 的画面，请允许屏幕录制。' : 'Allow Screen Recording to share this Mac’s desktop.')
        : (zh ? '可以观看。控制鼠标和键盘还需允许辅助功能。' : 'Viewing is available. Allow Accessibility for mouse and keyboard control.'),
      role: 'status', duration: 9, className: termousNotificationClassName,
      actions: <Button size="small" color="primary" variant="filled" onClick={() => {
        notification.destroy(reminderKey)
        onOpen()
      }}>{zh ? '检查权限' : 'Review permissions'}</Button>,
    })
  })
  useEffect(() => {
    const bridge = getTermousBridge()?.desktopPermissions
    if (!bridge || !policy || !visible || blocked || checked.current === policy) return
    const grant = sharedDesktopPermissions(policy)
    if (!grant.screen) return
    let active = true
    void checkDesktopPermissions(bridge, grant.input).then(result => {
      if (!active) return
      // 已完成的检查按策略复用，临时故障留给下一次进入前台，不定时轮询。
      if (!result.error || result.error === 'unsupported') checked.current = policy
      const missing = missingPermission(result, grant.input)
      if (!missing || shown.has(missing)) return
      shown.add(missing)
      remind(missing, result.captureDenied)
    })
    return () => {
      active = false
      notification.destroy(reminderKey)
    }
  }, [policy, blocked, notification, shown, visible])
  return null
}
