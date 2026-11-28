import { useContext, useRef, useState, type ReactNode } from 'react'
import { App, Dropdown } from 'antd'
import { Copy, FileText, FolderOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentFileReferenceAction } from '#common/coding-agent'
import { getTermousBridge } from '#shared/bridge'
import { writeClipboardText } from '#shared/clipboard'
import { contextActionMenuPopupClassName } from '#shared/ui'
import styles from './CodingAgentAttachment.module.scss'
import { CodingAgentLocalFiles } from '../timeline/messageContext'

export function CodingAgentFileLink({ path, children, className, kind, title, preview }: {
  path: string; children: ReactNode; className?: string; kind?: 'directory'; title?: string; preview?: () => void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [keyboard, setKeyboard] = useState(false)
  const { message } = App.useApp()
  const { t } = useTranslation()
  const files = useContext(CodingAgentLocalFiles) ? getTermousBridge()?.codingAgentFiles : undefined
  const openAction = kind === 'directory' ? 'folder' : 'open'

  function closeMenu() {
    setOpen(false)
    setKeyboard(false)
    trigger.current?.focus()
  }

  async function openReference(action: CodingAgentFileReferenceAction) {
    if (action === 'open' && preview) { preview(); return }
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
      { key: 'open', icon: kind === 'directory' ? <FolderOpen size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />, label: t(kind === 'directory' ? 'codingAgent.openFolderAttachment' : 'codingAgent.openFileReference'), disabled: !files && !preview },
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
      else if (key === 'open') void openReference(openAction)
      else if (key === 'directory') void openReference(key)
    } }}>
    <button ref={trigger} type="button" className={className ?? styles['file-link']} title={title} aria-haspopup="menu" aria-expanded={open}
      onClick={() => { if (!open && (files || preview)) void openReference(openAction); else if (!open) { setKeyboard(true); setOpen(true) } }}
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
