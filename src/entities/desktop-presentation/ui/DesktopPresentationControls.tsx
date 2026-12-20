import { useState } from 'react'
import { Button, Modal, Segmented } from 'antd'
import { SelectControl } from '#shared/ui'
import { CircleCheck, Maximize2, MonitorCog, Scaling, Settings2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { DesktopResolutionState, PresentationSettings, PresentationState } from '@termous/remote-protocol/presentation'
import { sessionQualityAvailable } from '../model/sessionQuality'
import { DesktopQualityFields } from './DesktopQualityFields.tsx'
import { DesktopStabilityNotice } from './DesktopStabilityNotice.tsx'
import { DesktopConnectionDetails } from './DesktopConnectionDetails'
import { DesktopQualityField } from './DesktopQualityLayout'
import styles from './DesktopPresentationControls.module.scss'

type Translate = (cn: string, en: string) => string

function resizeMessage(status: DesktopResolutionState['status'] | undefined, text: Translate) {
  switch (status) {
    case 'timeout': return text('分辨率尚未确认，请检查远端画面。', 'Resolution not confirmed. Check the remote picture.')
    case 'failed': return text('分辨率更改失败，请重试。', 'Resolution change failed. Please retry.')
    case 'unsupported': return text('远端不支持更改分辨率。', 'Resolution changes are unsupported.')
    case 'waiting': return text('等待桌面就绪并取得控制权。', 'Waiting for the desktop and control access.')
    case 'pending': return text('正在更改分辨率…', 'Changing resolution…')
  }
}

function qualityStatus(state: PresentationState, text: Translate) {
  switch (state.status) {
    case 'failed':
      if (state.error === 'desktop_video_decode_timeout') return text('新画面确认超时，已请求恢复原画质。', 'The new picture was not confirmed in time. Restoring the previous quality.')
      if (['desktop_video_configuration_failed', 'rdp_video_reconfigure_failed'].includes(state.error ?? '')) return text('画质切换失败，已请求恢复原画质。', 'Quality switching failed. Restoring the previous quality.')
      return text('设置未生效，请重试。', 'Settings could not be applied. Please retry.')
    case 'uncertain': return text('尚未确认是否生效。', 'Settings are not yet confirmed.')
    case 'preference_sent': return text('设置已发送，以远端支持为准。', 'Settings sent; application depends on remote support.')
    case 'pending': case 'confirming': return text('正在应用设置…', 'Applying settings…')
    case 'confirmed': case 'applied': return text('设置已生效', 'Settings applied')
    default: return text('正在获取设置…', 'Loading settings…')
  }
}

export function DesktopPresentationControls({ state, sessionKey = '', onChange, resizeAvailable = false, resizeSupported = resizeAvailable, onResize, resolution, scale, onScale, disabled = false, getContainer }: {
  state?: PresentationState
  sessionKey?: string
  onChange(settings: PresentationSettings, retryTarget?: boolean): void
  resizeAvailable?: boolean
  resizeSupported?: boolean
  onResize?(width: number, height: number): void
  resolution?: DesktopResolutionState
  scale?: 'fit' | 'actual'
  onScale?(value: 'fit' | 'actual'): void
  disabled?: boolean
  getContainer?(): HTMLElement
}) {
  const [open, setOpen] = useState(false)
  // 忽略状态保留在弹窗之外，不同会话和新建议不能继承旧的选择。
  const [dismissed, setDismissed] = useState('')
  const stability = state?.stability
  const adviceKey = `${sessionKey}:${stability?.adviceRevision}:${stability?.phase}`
  const needsAttention = stability?.phase === 'attention' || Boolean(stability?.suggested)
  const showAdvice = !disabled && state?.capabilities.available && dismissed !== adviceKey && (needsAttention ||
    state?.capabilities.videoQualityVersion === 1 && Boolean(stability?.pressure))
  const { i18n } = useTranslation()
  const zh = i18n?.language?.startsWith('zh')
  const text = (cn: string, en: string) => zh ? cn : en
  const title = text('显示与画质', 'Display and quality')
  const caps = state?.capabilities, settings = state?.requested
  const available = !!caps && sessionQualityAvailable(caps) && (!settings || settings.kind === caps.kind)
  const applied = state?.status === 'confirmed' || state?.status === 'applied'
  const resize = resizeSupported ? onResize : undefined
  const resizeStatus = !disabled && resizeMessage(resolution?.status, text)
  const resizeHint = !resizeAvailable ? text('桌面就绪并取得控制权后可调整。', 'Requires a ready desktop and control.') : text('更改后可能影响远端窗口布局。', 'May rearrange remote windows.')
  const size = disabled ? undefined : resolution?.size
  const displayMode = text('显示方式', 'Display mode')
  return <>
    <Button size="small" type="text" data-tour="desktop-presentation" icon={<Settings2 size={16} />} aria-label={title} title={title} onClick={() => setOpen(true)}>{showAdvice && needsAttention ? text('画质需确认', 'Quality needs attention') : null}</Button>
    <Modal getContainer={getContainer} open={open} width={580} centered footer={null} destroyOnHidden
      rootClassName={styles.modal} onCancel={() => setOpen(false)}
      classNames={{ container: styles.container, header: styles.header, body: styles.body, close: styles.close }}
      title={<div className={styles.heading}>
        <span className={styles.mark}><MonitorCog size={18} aria-hidden /></span>
        {title}
        <span className={styles.scope}>{text('仅当前会话', 'This session only')}</span>
      </div>}>
      <div className={styles.controls} key={sessionKey}>
        {(onScale || resize) && <div className={styles.display}>
          {onScale && <div className={styles.scale}>
            <span>{displayMode}</span>
            <Segmented<'fit' | 'actual'> value={scale ?? 'fit'} aria-label={displayMode} onChange={onScale}
              options={[
                { value: 'fit', label: <span className={styles.mode}><Scaling size={14} />{text('适应窗口', 'Fit to window')}</span> },
                { value: 'actual', label: <span className={styles.mode}><Maximize2 size={14} />{text('原始大小', 'Actual size')} <small>100%</small></span> },
              ]} />
          </div>}
          {resize && <DesktopQualityField label={text('远端桌面分辨率', 'Remote desktop resolution')}
            description={resizeStatus ? <span className={styles.status} data-status={resolution?.status} role="status">{resizeStatus}</span> : resizeHint}>
            {attributes => <SelectControl<string> {...attributes} placeholder={text('选择分辨率', 'Choose resolution')}
              value={size ? `${size.width}x${size.height}` : null}
              labelRender={({ label }) => label ?? (size && `${size.width} × ${size.height}`)}
              disabled={disabled || !resizeAvailable}
              options={[{ value: '1280x720', label: '1280 × 720' }, { value: '1920x1080', label: '1920 × 1080' }]}
              onSelect={value => {
                const [width, height] = value.split('x').map(Number)
                resize(width, height)
              }} />}
          </DesktopQualityField>}
        </div>}
        <div className={styles.quality}>
          {showAdvice && <DesktopStabilityNotice state={state} onChange={onChange} onDismiss={() => setDismissed(adviceKey)} disabled={!available} zh={Boolean(zh)} />}
          {caps && !caps.available && <p className={styles.notice}>{caps.reason === 'desktop_video_reconfigure_unsupported' ? text('远端版本不支持调整，请更新远端 Termous。', 'Update Termous on the remote device to adjust these settings.') : text('暂时无法调整，请等待连接就绪。', 'Settings are unavailable until the connection is ready.')}</p>}
          {settings && caps?.available && settings.kind === caps.kind ? <>
            <DesktopQualityFields session settings={settings} capabilities={caps} disabled={disabled || !available} onChange={onChange} />
            {!available && <p className={styles.notice} role="status">{text('当前连接没有可用的画质档位。', 'No quality options are available for this connection.')}</p>}
            {available && !disabled && <div className={styles.feedback}>
              <p className={styles.status} data-status={state.status} role="status">
                {applied && <CircleCheck size={14} aria-hidden />}{qualityStatus(state, text)}
              </p>
              {caps.videoQualityVersion === 1 && applied && <span>{text('网络波动时自动调节，稳定后恢复目标画质。', 'Quality adapts to network changes and recovers automatically.')}</span>}
            </div>}
          </> : (!caps || caps.available) && <p className={styles.notice}>{text('当前连接不支持画质调整。', 'Quality adjustment is unavailable for this connection.')}</p>}
          {!disabled && state?.warning && <p className={styles.notice} role="alert">{state.warning === 'desktop_video_receiver_limited' ? text('本次观看已按接收端能力降低上限，原画质偏好仍保留。', 'This receiver requires lower limits. Your quality preference is preserved.') : text('默认设置加载失败，暂用推荐设置。', 'Could not load defaults. Using recommended settings.')}</p>}
        </div>
        {state && !disabled && <DesktopConnectionDetails state={state} zh={Boolean(zh)} />}
      </div>
    </Modal>
  </>
}
