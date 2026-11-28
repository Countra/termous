import { Alert, Button } from 'antd'
import { CircuitBoard, Cpu, Download, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { analysisDevice, analysisPhase, useAIRuntime, type AIRuntimeStatus } from '#entities/ai-runtime'
import { SettingsGroup } from '../controls/SettingsGroup'
import { AIRuntimeTaskProgress } from './AIRuntimeTaskProgress'
import styles from './AIRuntimeSetting.module.scss'

const downloadErrors: Record<string, string> = {
  runtime_download_timeout: 'settings.aiRuntime.downloadTimeout',
  runtime_download_network: 'settings.aiRuntime.downloadNetwork',
  runtime_download_settings: 'settings.aiRuntime.downloadSettings',
  runtime_download_redirect: 'settings.aiRuntime.downloadRedirect',
}

function maintenance(status: AIRuntimeStatus, device: ReturnType<typeof analysisDevice>): {
  title: string; description?: string; action?: 'download' | 'check'; warning?: boolean
} | undefined {
  if (status.state === 'development') return { title: 'developmentTitle', description: 'development' }
  if (status.state === 'unavailable') return { title: 'maintenanceUnavailable' }
  if (status.state !== 'complete' || !status.managed) return
  if (status.profile === 'cuda') {
    // 安装记录决定维护入口，推理设备由当前服务确认。
    const checkFailed = device !== 'cuda' && status.check?.gpu_available === false
    const description = checkFailed ? 'fallback' : device === 'cpu' ? 'gpuUsingCpu'
      : status.check?.gpu_available ? 'checkPassed' : undefined
    return {
      title: 'gpuInstalled', action: status.capabilities.gpu_check ? 'check' : undefined, warning: checkFailed,
      description,
    }
  }
  if (status.profile !== 'cpu' || device === 'cuda' || !status.capabilities.gpu_install) return
  if (!status.device.eligible) return { title: 'gpuIneligible', description: 'requirements' }
  return { title: 'gpuAcceleration', description: status.download_size > 0 ? 'description' : 'downloadHint', action: 'download' }
}

export function AIRuntimeSetting({ disabled, active: visible = true }: { disabled: boolean; active?: boolean }) {
  const { t } = useTranslation()
  const { available, status, error, statusUnavailable, pending, active, act } = useAIRuntime(visible)
  if (!available) return <SettingsGroup title={t('settings.aiRuntime.title')} icon={<Cpu size={16} aria-hidden="true" />}>
    <p className={styles.notice} role="status">{t('settings.screenAnalysis.runtimeUnavailable')}</p>
  </SettingsGroup>
  const current = statusUnavailable ? undefined : status
  const task = status?.task
  const device = analysisDevice(current)
  const deviceName = current?.service?.device_name || (device === 'cuda' ? current?.device.name : undefined)
  const phase = analysisPhase(current?.service)
  const option = current && !active ? maintenance(current, device) : undefined
  const action = option?.action
  const size = current ? (current.download_size / 1024 ** 3).toFixed(2) : ''
  const repair = current?.state === 'incomplete' && !active
  const failed = !statusUnavailable && (error || task?.phase === 'failed' || repair)
  const failureDescription = repair ? 'settings.aiRuntime.repair'
    : !error && task?.phase === 'failed' ? downloadErrors[task.error ?? ''] ?? 'settings.aiRuntime.retry' : 'settings.aiRuntime.retry'
  const serviceHint = phase === 'failed' ? t('settings.aiRuntime.serviceFailed')
    : phase === 'ready' ? undefined : t(`settings.aiRuntime.serviceStates.${phase}`)

  return <SettingsGroup title={t('settings.aiRuntime.title')} icon={<Cpu size={16} aria-hidden="true" />}>
    <div className={styles.runtime}>
      {current ? <dl className={styles.overview}>
        <div className={styles.metric}>
          <dt>{t('settings.screenAnalysis.device')}</dt>
          <dd>
            <span className={styles.device} data-device={device}>
              {device === 'cuda' ? <CircuitBoard size={15} aria-hidden="true" /> : <Cpu size={15} aria-hidden="true" />}
              <strong>{t(device === 'unknown' ? 'settings.aiRuntime.unknown' : device === 'cuda' ? 'settings.aiRuntime.gpu' : 'settings.aiRuntime.cpu')}</strong>
            </span>
            {device !== 'unknown' && deviceName && <span className={styles.detail}>{deviceName}</span>}
          </dd>
        </div>
        <div className={styles.metric}>
          <dt>{t('settings.screenAnalysis.service')}</dt>
          <dd>
            <strong className={styles.state} data-phase={phase} role="status">{t(`settings.aiRuntime.serviceShortStates.${phase}`)}</strong>
            {serviceHint && <span className={styles.detail}>{serviceHint}</span>}
          </dd>
        </div>
      </dl> : <p className={styles.reading} role="status">{t(statusUnavailable ? 'settings.aiRuntime.statusReadFailed' : 'settings.aiRuntime.loadingStatus')}</p>}
      {current && <p className={styles.shared}>{t('settings.screenAnalysis.runtimeHint')}</p>}
      {option && <div className={styles.maintenance} data-warning={option.warning || undefined}>
        <CircuitBoard className={styles['maintenance-icon']} size={17} aria-hidden="true" />
        <div className={styles.copy}>
          <strong>{t(`settings.aiRuntime.${option.title}`)}</strong>
          {option.description && <p className={styles.detail}>{t(`settings.aiRuntime.${option.description}`, { size })}</p>}
        </div>
        {action && <Button className={styles.action} type={action === 'download' ? 'primary' : 'default'}
          icon={action === 'download' ? <Download size={15} aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
          loading={pending} disabled={disabled || pending} onClick={() => void act(action)}>{t(`settings.aiRuntime.${action}`)}</Button>}
      </div>}
      {active && status && task && <div className={styles.task}>
        <AIRuntimeTaskProgress task={task} downloadSize={status.download_size} statusUnavailable={statusUnavailable} />
        <div className={styles['task-actions']}>
          <Button size="small" disabled={disabled || pending || statusUnavailable || !task.cancellable} onClick={() => void act('cancel')}>{t('app.cancel')}</Button>
        </div>
      </div>}
      {failed ? <Alert type="error" showIcon title={t('settings.aiRuntime.failed')} description={t(failureDescription)} /> : null}
    </div>
  </SettingsGroup>
}
