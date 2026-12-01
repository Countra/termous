import { Button, Dropdown } from 'antd'
import { AppWindow, BringToFront, Maximize2, Minus, Scaling } from 'lucide-react'
import { desktopWindowActions, type DesktopWindowAction, type DesktopWindowStatus } from '@termous/remote-protocol/desktop'

const icons = { maximize: Maximize2, minimize: Minus, restore: Scaling, activate: BringToFront }

export function DesktopWindowActions({ window, disabled, zh, onAction }: {
  window?: DesktopWindowStatus
  disabled: boolean
  zh: boolean
  onAction(action: DesktopWindowAction): void
}) {
  const title = zh ? '窗口操作' : 'Window actions'
  const labels = zh ? { maximize: '最大化', minimize: '最小化', restore: '还原', activate: '切到前台' }
    : { maximize: 'Maximize', minimize: 'Minimize', restore: 'Restore', activate: 'Bring to front' }
  return <Dropdown trigger={['click']} menu={{ items: desktopWindowActions.map(action => {
    const Icon = icons[action]
    return { key: action, label: labels[action], icon: <Icon size={15} />, disabled:
      (action === 'maximize' && window?.state === 'maximized') || (action === 'minimize' && window?.state === 'minimized') ||
      (action === 'restore' && window?.state === 'normal') || (action === 'activate' && window?.foreground) }
  }), onClick: ({ key }) => onAction(key as DesktopWindowAction) }} disabled={disabled}>
    <Button size="small" type="text" icon={<AppWindow size={16} />} aria-label={title} title={title} disabled={disabled} />
  </Dropdown>
}
