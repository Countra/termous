import { Button } from 'antd'
import { ChevronDown, Folder, Monitor, Plus, Terminal } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { HostAccessProfileEditorIntent } from '#features/host-access'
import { ActionDropdown } from '#shared/ui'

type CreateIntent = Extract<HostAccessProfileEditorIntent, { mode: 'create' }>

const choices = [
  { kind: 'ssh', title: 'SSH', icon: Terminal },
  { kind: 'remote_desktop', titleKey: 'hosts.access.desktop.title', icon: Monitor },
  { kind: 'file', titleKey: 'hosts.access.file.title', icon: Folder },
] as const

export function LocalConnectionAddMenu({ disabled, loading, onChoose }: {
  disabled: boolean
  loading: boolean
  onChoose(intent: CreateIntent): void
}) {
  const { t } = useTranslation()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const visible = open && !disabled && !loading

  useEffect(() => {
    if (disabled || loading) setOpen(false)
  }, [disabled, loading])

  function dismissOnEscape(event: KeyboardEvent<HTMLElement>) {
    if (!visible || event.key !== 'Escape' || event.nativeEvent.isComposing) return
    event.stopPropagation()
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  return <ActionDropdown placement="bottomRight" open={visible} onOpenChange={setOpen} disabled={disabled || loading}
    menu={{
      onKeyDown: dismissOnEscape,
      items: choices.map(({ kind, icon: Icon, ...label }) => ({
        key: kind,
        icon: <Icon size={16} aria-hidden="true" />,
        label: 'title' in label ? label.title : t(label.titleKey),
        onClick: () => { if (visible) onChoose({ kind, mode: 'create' }) },
      })),
    }}>
    <Button ref={trigger} data-add-connection type="primary" icon={<Plus size={15} aria-hidden="true" />}
      disabled={disabled} loading={loading} aria-haspopup="menu" aria-expanded={visible} onKeyDown={dismissOnEscape}>
      <span>{t('localConnections.add')}</span><ChevronDown size={13} aria-hidden="true" />
    </Button>
  </ActionDropdown>
}
