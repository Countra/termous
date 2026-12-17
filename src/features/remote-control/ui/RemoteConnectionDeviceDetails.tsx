import { useId, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { Popover } from 'antd'
import { Check, Copy } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RemoteDeviceIdentity } from '#common/contracts'
import { DevicePlatformIcon } from '#entities/cloud'
import { writeClipboardText } from '#shared/clipboard'
import { termousPopupProps } from '#shared/ui'
import styles from './RemoteConnectionDeviceDetails.module.scss'

export type DeviceDetailsMode = 'hover' | 'pinned'
export interface DeviceDetailsSelection {
  key: string
  mode: DeviceDetailsMode
}

const cardWidth = 292
const popupStyles = { root: { width: `min(${cardWidth}px, calc(100vw - 24px))` } }
const classNames = {
  root: `${termousPopupProps.classNames.root} ${styles.popup}`,
  container: `${termousPopupProps.classNames.container} ${styles.surface}`,
}

interface Props {
  connectionKey?: string
  rowClassName: string
  device: RemoteDeviceIdentity
  name: string
  platform?: string
  presence?: 'online' | 'unknown'
  caption?: ReactNode
  hoverEnabled: boolean
  confirming?: boolean
  mode?: DeviceDetailsMode
  onModeChange(mode?: DeviceDetailsMode): void
  children?: ReactNode
}

export function RemoteConnectionDeviceDetails({
  connectionKey, rowClassName, device, name, platform, presence, caption, hoverEnabled, confirming, mode, onModeChange, children,
}: Props) {
  const { t } = useTranslation()
  const cardId = useId()
  const row = useRef<HTMLLIElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const copy = useRef<HTMLButtonElement>(null)
  const focusOnOpen = useRef(false)
  const [placement, setPlacement] = useState<'leftTop' | 'bottom'>('leftTop')
  const platformIcon = device.platform === 'ios' ? 'darwin' : device.platform

  const placeCard = () => {
    const left = row.current?.getBoundingClientRect().left ?? 0
    // 下拉靠近视口边缘时，让 Ant Design 沿当前行的上下方避让。
    setPlacement(left >= cardWidth + 12 ? 'leftTop' : 'bottom')
  }

  const focusCard = () => {
    if (!focusOnOpen.current || !copy.current) return
    copy.current.focus({ preventScroll: true })
    if (document.activeElement === copy.current) focusOnOpen.current = false
  }

  const closeCard = () => {
    focusOnOpen.current = false
    // 浮层卸载前交还仍停在复制按钮上的焦点。
    if (copy.current && copy.current === document.activeElement) trigger.current?.focus({ preventScroll: true })
    onModeChange()
  }

  return <Popover open={!!mode} trigger={mode === 'pinned' ? 'click' : 'hover'} placement={placement} arrow={false}
    classNames={classNames} styles={popupStyles} destroyOnHidden mouseEnterDelay={0.25} mouseLeaveDelay={0.22}
    afterOpenChange={opened => { if (opened && mode === 'pinned') focusCard() }}
    onOpenChange={opened => {
      // 确认期间只拦截打开请求，保持浮层事件监听，避免重新引用已卸载的详情卡。
      if (!hoverEnabled) return
      if (opened) {
        placeCard()
        onModeChange('hover')
      } else closeCard()
    }}
    content={<DeviceDetailsCard key={device.id} id={cardId} connectionKey={connectionKey} deviceId={device.id}
      name={name} platform={platform} platformIcon={platformIcon} copyRef={copy} onKeyDown={event => {
        if (event.key !== 'Escape' && event.key !== 'Tab') return
        event.preventDefault()
        event.stopPropagation()
        closeCard()
      }} />}>
    <li ref={row} className={rowClassName} data-connection-key={connectionKey} data-confirming={confirming || undefined}>
      <button type="button" ref={trigger} className={styles.device} aria-label={t('remoteConnections.detailsFor', { name })}
        aria-controls={mode ? cardId : undefined} aria-expanded={!!mode}
        onClick={event => {
          if (mode === 'pinned') return
          focusOnOpen.current = event.detail === 0
          placeCard()
          onModeChange('pinned')
          if (mode) focusCard()
        }}>
        <span className={styles['platform-icon']} data-presence={presence}><DevicePlatformIcon platform={platformIcon} size={16} decorative /></span>
        <span className={styles.identity}><strong>{name}</strong>{caption}</span>
      </button>
      {children}
    </li>
  </Popover>
}

function DeviceDetailsCard({ id, connectionKey, deviceId, name, platform, platformIcon, copyRef, onKeyDown }: {
  id: string
  connectionKey?: string
  deviceId: string
  name: string
  platform?: string
  platformIcon?: string
  copyRef: Ref<HTMLButtonElement>
  onKeyDown(event: KeyboardEvent): void
}) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState<'copied' | 'copyFailed'>()
  const copyId = async () => {
    try {
      await writeClipboardText(deviceId)
      setCopied('copied')
    } catch {
      setCopied('copyFailed')
    }
  }
  return <section id={id} className={styles.card} data-connection-key={connectionKey}
    aria-label={t('remoteConnections.detailsFor', { name })} onKeyDown={onKeyDown}>
    <header className={styles['card-header']}>
      <span className={styles['platform-icon']}><DevicePlatformIcon platform={platformIcon} size={16} decorative /></span>
      <div><strong>{name}</strong><span>{platform ?? t('cloud.unknownPlatform')}</span></div>
    </header>
    <div className={styles.identifier}>
      <div className={styles['identifier-heading']}>
        <span>{t('remoteConnections.deviceId')}</span>
        <button type="button" ref={copyRef} className={styles.copy} aria-label={t('remoteConnections.copyDeviceId')} onClick={() => void copyId()}>
          {copied === 'copied' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          <span aria-live="polite">{t(copied === 'copied' ? 'remoteConnections.copied' : 'app.copy')}</span>
        </button>
      </div>
      <code>{deviceId}</code>
      {copied === 'copyFailed' && <span className={styles['copy-error']} role="status">{t('remoteConnections.copyFailed')}</span>}
    </div>
  </section>
}
