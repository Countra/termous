import { Popover } from 'antd'
import { Bot, CopyPlus, Monitor, RefreshCw } from 'lucide-react'
import { useEffect, useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { connectionReferenceMenuProps, type AgentConnectionReferenceProps } from '#entities/agent'
import type { FileSession } from '#entities/file'
import { SessionTabButton, SessionTargetDropdown, type SessionSwitcherItem } from '#shared/ui'
import {
  buildSessionTabAppearanceItems,
  SessionTabColorPanel,
  SessionTabMenuItem,
  sessionTabStyles as styles,
  type SessionTabPreference,
} from '#features/session-tabs'

export type FileSessionTabAction = 'duplicate' | 'restart' | 'rename' | 'pin' | 'reset'

interface FileSessionTabProps extends AgentConnectionReferenceProps {
  fileSession: FileSession
  item: SessionSwitcherItem
  active: boolean
  busy?: boolean
  preference?: SessionTabPreference
  onMenuAction: (action: FileSessionTabAction) => void
  onColorChange: (color?: string) => void
  onSelect: (fileSessionId: string) => void
  onAuxClose: (event: MouseEvent<HTMLElement>, fileSessionId: string) => void
  onClose: (fileSessionId: string) => void
}

export function FileSessionTab({
  fileSession,
  item,
  active,
  busy = false,
  preference,
  onMenuAction,
  onColorChange,
  onSelect,
  onAuxClose,
  onClose,
  getAgentConnectionReferenceSnapshot,
  onReferenceAgentConnection,
}: FileSessionTabProps) {
  const { t } = useTranslation()
  const { title: label, icon, detail, status, statusLabel } = item
  const closing = status === 'closing'
  const [colorOpen, setColorOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    if (closing) setColorOpen(false)
  }, [closing])
  const closingLabel = t('files.sessionStatus.closing')
  const externalOrigin = fileSession.origin === 'mcp' || fileSession.origin === 'remote' ? fileSession.origin : undefined
  const originLabel = externalOrigin ? item.context : undefined
  const accessibleLabel = externalOrigin
    ? `${label} · ${originLabel} · ${closing ? closingLabel : statusLabel}`
    : undefined
  const tooltipTitle = [label, detail === label ? undefined : detail, originLabel, closing ? undefined : statusLabel]
    .filter(Boolean).join(' · ')

  return (
    <SessionTargetDropdown disabled={closing}
      onOpenChange={setMenuOpen}
      popupClassName={styles['terminal-tab-dropdown']}
      items={[
        {
          key: 'duplicate',
          disabled: busy || !fileSession.file_access_profile_id,
          label: <SessionTabMenuItem icon={<CopyPlus size={15} />} title={t('terminal.tabMenu.duplicate')} />,
        },
        {
          key: 'restart',
          disabled: busy || !fileSession.file_access_profile_id
            || fileSession.status === 'connecting' || fileSession.status === 'waiting_trust',
          label: <SessionTabMenuItem icon={<RefreshCw size={15} />} title={t('terminal.tabMenu.restart')} />,
        },
        ...buildSessionTabAppearanceItems(preference, t),
      ]}
      onMenuClick={({ key, domEvent }) => {
        domEvent.stopPropagation()
        if (closing) return
        if (key === 'color') setColorOpen(true)
        else {
          setColorOpen(false)
          onMenuAction(key as FileSessionTabAction)
        }
      }}
      {...connectionReferenceMenuProps(fileSession.file_access_profile_id ? { kind: 'file_profile', file_access_profile_id: fileSession.file_access_profile_id } : undefined, { getAgentConnectionReferenceSnapshot, onReferenceAgentConnection })}>
      <span className={styles['session-tab-trigger']}>
        <Popover
          open={colorOpen && !closing}
          destroyOnHidden
          placement="bottomLeft"
          arrow={false}
          trigger="click"
          classNames={{ root: styles['session-tab-color-popover'] }}
          onOpenChange={(open) => { if (!open) setColorOpen(false) }}
          content={(
            <SessionTabColorPanel color={preference?.color}
              onSelect={(color, options) => {
                if (closing) return
                onColorChange(color)
                if (!options?.keepOpen) setColorOpen(false)
              }}
              onReset={() => { if (!closing) onColorChange(); setColorOpen(false) }}
            />
          )}
        >
          <SessionTabButton
            active={active}
            role="tab"
            aria-selected={active}
            aria-label={accessibleLabel}
            data-session-tab-id={fileSession.id}
            data-session-origin={externalOrigin}
            onClick={() => { if (!closing) onSelect(fileSession.id) }}
            onMouseDown={(event) => {
              if (event.button === 1) {
                event.preventDefault()
              }
            }}
            onAuxClick={(event) => onAuxClose(event, fileSession.id)}
            icon={icon}
            sourceIndicator={externalOrigin === 'remote' ? <Monitor size={12} strokeWidth={2} /> : externalOrigin === 'mcp' ? <Bot size={12} strokeWidth={2} /> : undefined}
            label={label}
            status={status}
            statusLabel={statusLabel}
            closing={closing}
            closingLabel={closingLabel}
            tooltipTitle={tooltipTitle}
            tooltipDisabled={menuOpen || colorOpen}
            pinned={preference?.pinned}
            pinLabel={t('terminal.tabMenu.pinned')}
            accentColor={preference?.color}
            closeLabel={`${t('app.close')} ${label}`}
            onClose={() => onClose(fileSession.id)}
          />
        </Popover>
      </span>
    </SessionTargetDropdown>
  )
}
