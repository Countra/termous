import { Button, Tooltip } from 'antd'
import { NotebookPen } from 'lucide-react'
import { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { NoteNavigation } from '../model/noteNavigation'
import type { NoteReference } from '../model/types'

export function RelatedNotesButton({ target, disabled, className }: {
  target: NoteReference
  disabled?: boolean
  className?: string
}) {
  const open = useContext(NoteNavigation)
  const { t } = useTranslation()
  if (!open || !target.id) return null
  const label = t('notes.related')
  return (
    <Tooltip title={label} trigger={['hover', 'focus']}>
      <Button
        type="text"
        size="small"
        className={className}
        disabled={disabled}
        aria-label={label}
        icon={<NotebookPen size={14} aria-hidden="true" />}
        onClick={() => open(target)}
      />
    </Tooltip>
  )
}
