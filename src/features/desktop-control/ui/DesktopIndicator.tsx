import { useState } from 'react'
import { LoaderCircle, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { DesktopControlPoint, DesktopIndicatorBridge, DesktopIndicatorState } from '#common/contracts'
import { DesktopControlMark, desktopControlBadgeLabel, desktopControlLabel, desktopControlStyles } from '#entities/desktop-control'
import styles from './DesktopIndicator.module.scss'

export function DesktopIndicator({ state, bridge }: { state: DesktopIndicatorState; bridge: DesktopIndicatorBridge }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const control = state.control
  if (state.role === 'cursor') return state.windowPointer ? <WindowControlPointer point={state.windowPointer} /> : null
  if (!control) return null
  const device = control.source === 'remote' ? control.remote_device : undefined
  const name = device?.name?.trim()
  const deviceName = name === device?.id ? undefined : name
  if (state.role === 'badge' || state.role === 'window') {
    const badge = <div className={`${desktopControlStyles.accent} ${styles.badge}`} data-on-left={state.badgeOnLeft}>
      <DesktopControlMark source={control.source} size={15} />
      <span>{deviceName || t(desktopControlBadgeLabel(control.source))}</span>
    </div>
    if (state.role === 'badge') return badge
    return <div className={styles['window-overlay']} aria-hidden="true">
      <div className={`${desktopControlStyles.accent} ${styles['window-outline']}`}>{badge}</div>
      {state.windowPointer && <WindowControlPointer point={state.windowPointer} />}
    </div>
  }
  const label = t(desktopControlLabel(control.source, control.active))
  const deviceLabel = device ? [deviceName, device.id].filter(Boolean).join(' · ') : ''
  const target = control.target.kind === 'host_desktop'
    ? control.target.host.title || t('hostDesktop.localDesktop') : ''
  const detail = [deviceLabel || (control.source === 'agent' && control.target.kind === 'host_desktop' ? t('hostDesktop.localDesktop') : control.name), target]
    .filter((value, index, values) => value && values.indexOf(value) === index).join(' · ')
  const reclaim = async () => {
    if (busy) return
    setBusy(true)
    try { await bridge.reclaim({ instance_id: state.instance_id, target: control.target, reference: control.reference }) }
    // 原生主进程负责显示操作失败通知，浮层失效后仍能向用户反馈。
    catch { /* 失败反馈不依赖浮层继续可见。 */ }
    finally { setBusy(false) }
  }
  return <div className={`${desktopControlStyles.accent} ${desktopControlStyles.bar} ${styles.bar}`} role="status">
    <span className={desktopControlStyles.emblem}><DesktopControlMark source={control.source} size={20} /></span>
    <div className={styles.description}><strong title={label}>{label}</strong>{detail && <span title={detail}>{detail}</span>}</div>
    <button className={desktopControlStyles.reclaim} type="button" disabled={busy} aria-busy={busy} onClick={() => void reclaim()}>
      {busy ? <LoaderCircle className={styles.spinner} size={16} aria-hidden="true" /> : <Undo2 size={16} aria-hidden="true" />}
      {t('remoteDesktop.automation.reclaim')}
    </button>
  </div>
}

// 与移动端 desktop_cursor.dart 的箭头轮廓和热点对齐。
const pointerHotspot = 2
const pointerPath = [
  'M2 2 C2.7 1.7 3.4 2 4.2 2.6 L22 18.3 C23.4 19.5 22.8 21.4 21 21.5',
  'L13.4 21.7 C12.2 21.7 11.3 22.1 10.4 22.9 L5.3 27 C3.8 28.2 1.7 27.3 1.7 25.3',
  'L1.5 4.4 C1.5 3.2 1.6 2.4 2 2 Z',
].join(' ')

function WindowControlPointer({ point }: { point: DesktopControlPoint }) {
  return <svg className={styles['virtual-pointer']} data-window-control-pointer="" focusable="false"
    width={26} height={30} viewBox="0 0 26 30"
    style={{ left: point.x - pointerHotspot, top: point.y - pointerHotspot }}>
    <path d={pointerPath} />
  </svg>
}
