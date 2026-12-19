import { Button } from 'antd'
import { Monitor, MousePointer2, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DesktopPermission, DesktopPermissionResult, DesktopPermissionsBridge } from '#common/contracts'
import { getTermousBridge } from '#shared/bridge'
import { checkDesktopPermissions } from '../model/desktopPermissions'
import styles from './RemoteAccessPanels.module.scss'

export function DesktopPermissions() {
  const bridge = getTermousBridge()
  if (bridge?.platform !== 'darwin' || !bridge.desktopPermissions) return null
  return <PermissionPanel bridge={bridge.desktopPermissions} />
}

function PermissionPanel({ bridge }: { bridge: DesktopPermissionsBridge }) {
  const { i18n } = useTranslation()
  const zh = i18n.language.startsWith('zh')
  const [value, setValue] = useState<DesktopPermissionResult>()
  const [busy, setBusy] = useState<DesktopPermission | 'check' | 'recheck'>()
  const [rechecked, setRechecked] = useState(false)
  const [requested, setRequested] = useState<Partial<Record<DesktopPermission, boolean>>>({})
  const [settingsError, setSettingsError] = useState(false)
  const operation = useRef({ revision: 0, busy: false, refresh: false })

  const inspect = useCallback(async (kind: DesktopPermission | 'check' | 'recheck') => {
    const task = operation.current
    if (task.busy) {
      if (kind === 'check') task.refresh = true
      return
    }
    const current = ++task.revision
    task.busy = true
    task.refresh = false
    setBusy(kind)
    setSettingsError(false)
    try {
      const result = await (kind === 'check' ? checkDesktopPermissions(bridge, true)
        : kind === 'recheck' ? bridge.recheck() : bridge.request(kind))
      if (current !== task.revision) return
      const requesting = kind === 'screen' || kind === 'input'
      if (requesting && (!result.error || result.error === 'timeout')) {
        setRequested(old => ({ ...old, [kind]: true }))
      }
      // 系统面板可能在申请回执到达前就归还焦点。只补一次静默检查，绝不重放申请。
      const latest = requesting && !result.error && task.refresh && !document.hidden
        ? await checkDesktopPermissions(bridge, true) : result
      if (current !== task.revision) return
      setValue(latest)
      setRechecked(kind === 'recheck' && !latest.error && latest.screen === 'allowed')
    } catch {
      if (current === task.revision) setValue({ screen: 'unavailable', input: 'unavailable', error: 'unavailable' })
    } finally {
      if (current === task.revision) {
        task.busy = false
        setBusy(undefined)
      }
    }
  }, [bridge])

  useEffect(() => {
    const task = operation.current
    const refresh = () => { if (!document.hidden) void inspect('check') }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      ++task.revision
      task.busy = false
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [inspect])

  async function openSettings(kind: DesktopPermission) {
    const current = operation.current.revision
    const opened = await bridge.openSettings(kind).catch(() => false)
    if (current === operation.current.revision) setSettingsError(!opened)
  }

  const title = zh ? '这台 Mac 的系统权限' : 'Permissions on this Mac'
  return <section className={`${styles.panel} ${styles['mac-permissions']}`} aria-label={title}>
    <header className={styles.heading}>
      <h3>{title}</h3>
      <Button size="small" type="text" icon={<RefreshCw size={14} />} disabled={!!busy}
        loading={busy === 'check' || busy === 'recheck'} onClick={() => void inspect('recheck')}>{zh ? '重新检查' : 'Check again'}</Button>
    </header>
    <div className={styles['permission-group']}>
      {(['screen', 'input'] as const).map(kind => {
        const screen = kind === 'screen'
        const status = value?.[kind]
        const rejected = screen && value?.captureDenied
        const canAsk = status === 'denied' && !requested[kind] && !rejected
        const Icon = screen ? Monitor : MousePointer2
        const label = screen ? (zh ? '屏幕录制' : 'Screen Recording') : (zh ? '辅助功能' : 'Accessibility')
        const message = !value ? (zh ? '正在检查…' : 'Checking…')
          : value.error === 'unsupported' ? (zh ? '此版本不支持检查，请前往系统设置' : 'Checking is not supported. Use System Settings.')
          : (value.error === 'timeout' || value.error === 'busy') && requested[kind]
            ? (zh ? '请完成系统授权后重新检查' : 'Finish the system prompt, then check again')
          : rejected ? (zh ? '系统拒绝了采集。请在“隐私与安全性”中检查屏幕录制和远程桌面（如有）。'
            : 'Capture was denied. Check Screen Recording and Remote Desktop (if available) in Privacy & Security.')
          : screen && rechecked && status === 'allowed' ? (zh ? '预检通过，实际采集将在下次共享时验证' : 'Preflight passed. Capture will be verified on the next share.')
          : status === 'allowed' ? (zh ? '检查通过' : 'Check passed')
          : status !== 'denied' ? (zh ? '暂时无法检查' : 'Check unavailable')
          : requested[kind] ? (zh ? '请在系统设置中允许，然后重新检查' : 'Allow access in System Settings, then check again')
          : screen ? (zh ? '共享显示器和窗口需要此权限' : 'Required to share displays and windows')
          : (zh ? '控制鼠标和键盘需要此权限' : 'Required for mouse and keyboard control')
        const action = canAsk ? (zh ? '申请权限' : 'Request access') : (zh ? '打开系统设置' : 'Open System Settings')
        return <div key={kind} className={styles['permission-row']}>
          <span className={styles['resource-icon']}><Icon size={18} aria-hidden="true" /></span>
          <div><h4>{label}</h4><p role="status">{message}</p></div>
          {value && (status !== 'allowed' || rejected) && <Button size="small" loading={busy === kind} disabled={!!busy}
            aria-label={label + ' · ' + action} onClick={() => void (canAsk ? inspect(kind) : openSettings(kind))}>{action}</Button>}
        </div>
      })}
    </div>
    {settingsError && <div role="alert" className={styles.hint}>{zh
      ? '请手动打开“系统设置 → 隐私与安全性”。' : 'Open System Settings → Privacy & Security manually.'}</div>}
  </section>
}
