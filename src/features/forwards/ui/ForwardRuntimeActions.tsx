import { RefreshCw, Square } from 'lucide-react'
import { Button, Tooltip } from 'antd'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ForwardInstance } from '#entities/forward'
import {
  forwardRuntimeActionAvailability,
  type ForwardRuntimeAction,
} from '../model/forwardRestart'
import styles from './ForwardManagement.module.scss'

const scopedClassName = (...classNames: string[]) => classNames
  .flatMap((className) => [className, styles[className]])
  .filter(Boolean)
  .join(' ')

interface ForwardRuntimeActionsProps {
  forward: ForwardInstance
  disabled?: boolean
  showLabels?: boolean
  onRestart: () => Promise<void>
  onStop: () => Promise<void>
}

export function ForwardRuntimeActions({
  forward,
  disabled = false,
  showLabels = false,
  onRestart,
  onStop,
}: ForwardRuntimeActionsProps) {
  const { t } = useTranslation()
  const [pendingAction, setPendingAction] = useState<ForwardRuntimeAction | null>(null)
  const pendingActionRef = useRef<ForwardRuntimeAction | null>(null)
  const availability = forwardRuntimeActionAvailability(forward.status)
  const busy = disabled || pendingAction !== null
  const restartLabel = t('forwards.restartForward')
  const stopLabel = t('forwards.stopForward')

  const runAction = async (
    action: ForwardRuntimeAction,
    operation: () => Promise<void>,
  ) => {
    if (disabled || pendingActionRef.current !== null || !availability[action]) {
      return
    }
    pendingActionRef.current = action
    setPendingAction(action)
    try {
      await operation()
    } finally {
      pendingActionRef.current = null
      setPendingAction(null)
    }
  }

  return (
    <div
      className={showLabels ? styles['forward-runtime-labeled-actions'] : scopedClassName('forward-runtime-actions')}
      role="group"
      aria-label={t('forwards.runtimeActions')}
      aria-busy={pendingAction !== null}
    >
      <Tooltip
        title={showLabels ? undefined : restartLabel}
        mouseEnterDelay={0.3}
        classNames={{ root: scopedClassName('forward-route-tooltip') }}
      >
        <span className={showLabels ? undefined : scopedClassName('forward-runtime-action-trigger')}>
          <Button
            type={showLabels ? 'default' : 'text'}
            className={showLabels ? undefined : scopedClassName('forward-runtime-action', 'is-restart')}
            aria-label={restartLabel}
            disabled={busy || !availability.restart}
            loading={pendingAction === 'restart'}
            icon={<RefreshCw size={13} />}
            onClick={() => void runAction('restart', onRestart)}
          >{showLabels && restartLabel}</Button>
        </span>
      </Tooltip>
      {!showLabels && <span className={scopedClassName('forward-runtime-action-divider')} aria-hidden="true" />}
      <Tooltip
        title={showLabels ? undefined : stopLabel}
        mouseEnterDelay={0.3}
        classNames={{ root: scopedClassName('forward-route-tooltip') }}
      >
        <span className={showLabels ? undefined : scopedClassName('forward-runtime-action-trigger')}>
          <Button
            type={showLabels ? 'default' : 'text'}
            danger={showLabels}
            className={showLabels ? undefined : scopedClassName('forward-runtime-action', 'is-stop')}
            aria-label={stopLabel}
            disabled={busy || !availability.stop}
            loading={pendingAction === 'stop'}
            icon={<Square size={12} />}
            onClick={() => void runAction('stop', onStop)}
          >{showLabels && stopLabel}</Button>
        </span>
      </Tooltip>
    </div>
  )
}
