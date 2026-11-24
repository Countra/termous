import type { ReactNode } from 'react'
import { Button, Tooltip } from 'antd'
import { ChevronLeft, Plus, RotateCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import styles from './InboxHeader.module.scss'

export function InboxHeader({ title, tabs, projectPicker, sessionPicker, refresh, onBack, task }: {
  title: string
  tabs: ReactNode
  projectPicker?: ReactNode
  sessionPicker?: ReactNode
  refresh: () => void
  onBack?: () => void
  task?: { open: boolean; toggle: () => void }
}) {
  const { t } = useTranslation()
  const backLabel = t('codingAgent.workbench.back')
  const refreshLabel = t('codingAgent.refresh')
  const taskLabel = t('codingAgent.workbench.newTask')

  return <header className={styles.header}>
    <div className={styles.location}>
      {onBack && <Tooltip title={backLabel} placement="bottomLeft" trigger={['hover', 'focus']}>
        <button type="button" className={styles.back} aria-label={backLabel} onClick={event => {
          // 在工作台隐藏前收起焦点提示，避免在恢复本机焦点时同步更新浮层。
          event.currentTarget.blur()
          onBack()
        }}>
          <ChevronLeft size={16} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </Tooltip>}
      <h1 title={title}>{title}</h1>
    </div>
    <div className={styles.navigation}>{tabs}</div>
    {(projectPicker || sessionPicker) && <div className={styles.filters} data-session={!!sessionPicker || undefined}>
      {projectPicker && <div className={styles['project-picker']}>{projectPicker}</div>}
      {sessionPicker && <div className={styles['session-picker']}>{sessionPicker}</div>}
    </div>}
    <div className={styles.actions}>
      <Tooltip title={refreshLabel} placement="bottom">
        <Button type="text" className={styles.refresh} aria-label={refreshLabel}
          icon={<RotateCw size={16} aria-hidden="true" />} onClick={refresh} />
      </Tooltip>
      {task && <Button className={styles['new-task']} aria-label={taskLabel} title={taskLabel} aria-expanded={task.open}
        icon={<Plus size={15} aria-hidden="true" />} onClick={task.toggle}>
        <span className={styles['task-label']}>{taskLabel}</span>
      </Button>}
    </div>
  </header>
}
