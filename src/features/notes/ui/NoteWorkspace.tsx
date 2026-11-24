import { Button, Drawer, Tooltip } from 'antd'
import { ArrowLeft, ChevronRight, FileText, FolderClosed, SlidersHorizontal } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useElementWidth, usePersistentBooleanState } from '#shared/hooks'
import { PanelToggleButton } from '#shared/ui'
import type { NoteSaveShortcutProps } from '../model/useNoteSaveShortcut'
import styles from './NoteWorkspace.module.scss'

const detailsDockWidth = 810

interface NoteWorkspaceProps {
  editing: boolean
  busy: boolean
  title?: string
  groupName?: string
  actions?: ReactNode
  details?: ReactNode
  detailsActions?: ReactNode
  feedback?: ReactNode
  onBack?: () => void
  shortcutProps?: NoteSaveShortcutProps
  documentKey: string
  children: ReactNode
}

export function NoteWorkspace({
  editing, busy, title, groupName, actions, details, detailsActions, feedback, onBack, shortcutProps, documentKey, children,
}: NoteWorkspaceProps) {
  const { t } = useTranslation()
  const workspace = useRef<HTMLElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const scrollPosition = useRef({key: documentKey, top: 0})
  const detailsId = useId()
  const width = useElementWidth(workspace)
  const drawerTitleId = `${detailsId}-title`
  const docked = width >= detailsDockWidth
  const hasDetails = Boolean(details)
  const [detailsCollapsed, setDetailsCollapsed] = usePersistentBooleanState('termous.notes.details-collapsed.v1', false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const detailsExpanded = hasDetails && (docked ? !detailsCollapsed : drawerOpen)
  const detailsLabel = t('notes.details')
  const toggleLabel = t(detailsExpanded ? 'notes.hideDetails' : 'notes.showDetails')
  const DetailIcon = editing ? SlidersHorizontal : FileText

  useEffect(() => {
    if (docked || !hasDetails) setDrawerOpen(false)
  }, [docked, hasDetails])
  useLayoutEffect(() => {
    if (scrollPosition.current.key !== documentKey) scrollPosition.current = {key: documentKey, top: 0}
    if (scroll.current) scroll.current.scrollTop = scrollPosition.current.top
  }, [documentKey])

  const detailContent = <>
    <div className={styles['details-scroll']}>{details}</div>
    {detailsActions && <footer className={styles['details-footer']}>{detailsActions}</footer>}
  </>

  return (
    <section ref={workspace} className={styles.workspace} data-editing={editing || undefined} {...shortcutProps}
      aria-label={t(editing ? 'notes.editing' : 'notes.reading')}>
      {title !== undefined && (
        <header className={styles.toolbar}>
          <div className={styles.location}>
            {onBack && <Button type="text" size="small" disabled={busy} aria-label={t('notes.closeNote')} title={t('notes.closeNote')}
              icon={<ArrowLeft size={17} aria-hidden="true" />} onClick={onBack} />}
            {groupName && <span className={styles.group}>
              <FolderClosed size={15} aria-hidden="true" />
              <span title={groupName}>{groupName}</span>
              <ChevronRight size={12} aria-hidden="true" />
            </span>}
            <span className={styles['location-title']} title={title}>{title}</span>
          </div>
          <div className={styles.actions}>
            {actions}
            {hasDetails && <Tooltip title={toggleLabel} placement="bottomRight">
              <PanelToggleButton side="right" expanded={detailsExpanded} aria-label={toggleLabel}
                aria-controls={docked || detailsExpanded ? detailsId : undefined}
                onClick={() => {
                  if (docked) setDetailsCollapsed(value => !value)
                  else setDrawerOpen(value => !value)
                }}>
                <span className={styles['details-label']}>{detailsLabel}</span>
              </PanelToggleButton>
            </Tooltip>}
          </div>
        </header>
      )}
      <div className={styles.layout} data-details-docked={docked && hasDetails || undefined}
        data-details-expanded={docked && detailsExpanded || undefined}>
        <div className={styles.document}>
          {feedback && <div className={styles.feedback}>{feedback}</div>}
          <div className={styles.scroll} data-note-document-scroll ref={scroll} onScroll={event => {
            scrollPosition.current.top = event.currentTarget.scrollTop
          }}>
            <div className={styles.page}>{children}</div>
          </div>
        </div>
        {docked && hasDetails && <div className={styles['details-slot']} inert={!detailsExpanded} aria-hidden={!detailsExpanded || undefined}>
          <aside id={detailsId} className={styles.details} aria-label={detailsLabel}>
            <header className={styles['details-heading']}>
              <DetailIcon size={16} strokeWidth={1.7} aria-hidden="true" />
              <h3>{detailsLabel}</h3>
            </header>
            {detailContent}
          </aside>
        </div>}
      </div>
      {!docked && hasDetails && <Drawer placement="right" size="min(340px, 100vw)" open={drawerOpen}
        title={<span id={drawerTitleId}>{detailsLabel}</span>} aria-labelledby={drawerTitleId}
        destroyOnHidden className={styles.drawer} onClose={() => setDrawerOpen(false)}>
        <div id={detailsId} className={styles['drawer-content']} {...shortcutProps}>{detailContent}</div>
      </Drawer>}
    </section>
  )
}
