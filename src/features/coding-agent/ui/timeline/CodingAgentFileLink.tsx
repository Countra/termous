import { useRef, useState, type ReactNode } from 'react'
import { App, Dropdown } from 'antd'
import { Copy, FileText, FolderOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentFileReferenceAction } from '#common/coding-agent'
import { getTermousBridge } from '#shared/bridge'
import { writeClipboardText } from '#shared/clipboard'
import { contextActionMenuPopupClassName } from '#shared/ui'
import styles from './CodingAgentTimeline.module.scss'

export function CodingAgentFileLink({ path, children }: { path: string; children: ReactNode }) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [keyboard, setKeyboard] = useState(false)
  const { message } = App.useApp()
  const { t } = useTranslation()
  const files = getTermousBridge()?.codingAgentFiles

  function closeMenu() {
    setOpen(false)
    setKeyboard(false)
    trigger.current?.focus()
  }

  async function openReference(action: CodingAgentFileReferenceAction) {
    if (!files) return
    try {
      const result = await files.openReference(action, path)
      if (!result.ok) void message.error(t(`codingAgent.fileLinkError.${result.error}`))
    } catch {
      void message.error(t('codingAgent.fileLinkError.failed'))
    }
  }

  async function copyPath() {
    try { await writeClipboardText(path) } catch { void message.error(t('codingAgent.fileLinkCopyFailed')) }
  }

  return <Dropdown open={open} trigger={keyboard ? ['click'] : ['contextMenu']} autoFocus destroyOnHidden
    classNames={{ root: contextActionMenuPopupClassName }}
    onOpenChange={value => { setOpen(value); if (!value) setKeyboard(false) }}
    menu={{ rootClassName: contextActionMenuPopupClassName, items: [
      { key: 'open', icon: <FileText size={15} aria-hidden="true" />, label: t('codingAgent.openFileReference'), disabled: !files },
      { key: 'directory', icon: <FolderOpen size={15} aria-hidden="true" />, label: t('codingAgent.openFileReferenceDirectory'), disabled: !files },
      { key: 'copy', icon: <Copy size={15} aria-hidden="true" />, label: t('codingAgent.copyFileReferencePath') },
    ], onKeyDown: event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeMenu()
      }
    }, onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation()
      closeMenu()
      if (key === 'copy') void copyPath()
      else if (key === 'open' || key === 'directory') void openReference(key)
    } }}>
    <button ref={trigger} type="button" className={styles['file-link']} aria-haspopup="menu" aria-expanded={open}
      onClick={() => { if (!open && files) void openReference('open'); else if (!open) { setKeyboard(true); setOpen(true) } }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
        if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
          event.preventDefault()
          event.stopPropagation()
          setKeyboard(true)
          setOpen(true)
        }
      }}>{children}</button>
  </Dropdown>
}
