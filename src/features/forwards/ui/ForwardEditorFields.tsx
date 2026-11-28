import { Network } from 'lucide-react'
import { Input, InputNumber } from 'antd'
import { useTranslation } from 'react-i18next'
import type { ForwardMode } from '#entities/forward'
import { uiStyles } from '#shared/ui'
import styles from './ForwardManagement.module.scss'

const scopedClassName = (...classNames: string[]) => classNames
  .flatMap((className) => [className, styles[className]])
  .filter(Boolean)
  .join(' ')

export interface ForwardEndpointDraft {
  bind_host: string
  bind_port: number | null
  target_host: string
  target_port: number | null
}

interface ForwardEditorFieldsProps extends ForwardEndpointDraft {
  mode: ForwardMode
  disabled?: boolean
  compact?: boolean
  idPrefix?: string
  labels?: Partial<{ listen: string; bindHost: string; bindPort: string; target: string; dynamicHint: string }>
  onChange: (patch: Partial<ForwardEndpointDraft>) => void
}

export function ForwardEditorFields({
  mode,
  bind_host,
  bind_port,
  target_host,
  target_port,
  disabled = false,
  compact = false,
  idPrefix = 'forward',
  labels,
  onChange,
}: ForwardEditorFieldsProps) {
  const { t } = useTranslation()

  return (
    <div className={[
      scopedClassName('forward-editor-fields'),
      scopedClassName(`is-${mode}`),
      compact ? scopedClassName('is-compact') : '',
    ].filter(Boolean).join(' ')}>
      <div className={scopedClassName('forward-editor-endpoint-group')}>
        <span className={scopedClassName('forward-editor-group-label')}>
          {labels?.listen ?? t(mode === 'remote' ? 'forwards.route.remoteListen' : 'forwards.route.localListen')}
        </span>
        <div className={scopedClassName('forward-editor-field-grid')}>
          <label className={scopedClassName('forward-field')}>
            <span className={`${uiStyles['field-label']} ${scopedClassName('field-label')}`}>
              {labels?.bindHost ?? t(mode === 'remote' ? 'forwards.remoteBindHost' : 'forwards.localBindHost')}
            </span>
            <Input
              id={`${idPrefix}-bind-host`}
              name={`${idPrefix}-bind-host`}
              disabled={disabled}
              value={bind_host}
              onChange={(event) => onChange({ bind_host: event.target.value })}
            />
          </label>
          <label className={`${scopedClassName('forward-field')} ${scopedClassName('is-port')}`}>
            <span id={`${idPrefix}-bind-port-label`} className={`${uiStyles['field-label']} ${scopedClassName('field-label')}`}>
              {labels?.bindPort ?? t(mode === 'remote' ? 'forwards.remoteBindPort' : 'forwards.localBindPort')}
            </span>
            <InputNumber
              id={`${idPrefix}-bind-port`}
              name={`${idPrefix}-bind-port`}
              aria-labelledby={`${idPrefix}-bind-port-label`}
              min={1}
              max={65535}
              disabled={disabled}
              value={bind_port}
              onChange={(value) => onChange({ bind_port: value })}
            />
          </label>
        </div>
      </div>

      {mode === 'dynamic' ? (
        <div className={scopedClassName('forwarding-socks-hint')}>
          <Network size={15} aria-hidden="true" />
          <span>{labels?.dynamicHint ?? t('forwards.dynamicHint')}</span>
        </div>
      ) : (
        <div className={scopedClassName('forward-editor-endpoint-group')}>
          <span className={scopedClassName('forward-editor-group-label')}>
            {labels?.target ?? t(mode === 'remote' ? 'forwards.route.localTarget' : 'forwards.route.remoteTarget')}
          </span>
          <div className={scopedClassName('forward-editor-field-grid')}>
            <label className={scopedClassName('forward-field')}>
              <span className={`${uiStyles['field-label']} ${scopedClassName('field-label')}`}>{t('forwards.targetHost')}</span>
              <Input
                id={`${idPrefix}-target-host`}
                name={`${idPrefix}-target-host`}
                disabled={disabled}
                value={target_host}
                onChange={(event) => onChange({ target_host: event.target.value })}
              />
            </label>
            <label className={`${scopedClassName('forward-field')} ${scopedClassName('is-port')}`}>
              <span id={`${idPrefix}-target-port-label`} className={`${uiStyles['field-label']} ${scopedClassName('field-label')}`}>{t('forwards.targetPort')}</span>
              <InputNumber
                id={`${idPrefix}-target-port`}
                name={`${idPrefix}-target-port`}
                aria-labelledby={`${idPrefix}-target-port-label`}
                min={1}
                max={65535}
                disabled={disabled}
                value={target_port}
                onChange={(value) => onChange({ target_port: value })}
              />
            </label>
          </div>
        </div>
      )}
    </div>
  )
}
