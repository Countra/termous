import { Button, Tooltip } from 'antd'
import { NotebookPen } from 'lucide-react'
import { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { NoteNavigation } from '../model/noteNavigation'
import type { NoteReference } from '../model/types'

export function RelatedNotesButton({ target, disabled }: {target: NoteReference; disabled?: boolean}) {
  const open = useContext(NoteNavigation)
  const { t } = useTranslation()
  if (!open || !target.id) return null
  return <Tooltip title={t('notes.related')}><Button type="text" size="small" disabled={disabled}
    aria-label={t('notes.related')} icon={<NotebookPen size={15} />} onClick={() => open(target)} /></Tooltip>
}
