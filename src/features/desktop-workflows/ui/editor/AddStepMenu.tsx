import { Button, Dropdown } from 'antd'
import { Plus } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { StepKind } from '#entities/desktop-workflow'
import { stepGroups, stepIcons, stepLabel } from '../shared/stepPresentation'
import styles from './AddStepMenu.module.scss'

export function AddStepMenu({ onAdd, compact = false, allows = () => true }: { onAdd: (kind: StepKind) => void; compact?: boolean; allows?: (kind: StepKind) => boolean }) {
  const { t } = useTranslation()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [maxHeight, setMaxHeight] = useState<number>()

  useLayoutEffect(() => {
    const anchor = trigger.current
    const viewport = anchor?.ownerDocument.defaultView
    if (!open || !anchor || !viewport) return
    const measure = () => {
      const height = anchor.ownerDocument.documentElement.clientHeight || viewport.innerHeight
      const rect = anchor.getBoundingClientRect()
      if (rect.height > 0 && (rect.bottom <= 0 || rect.top >= height)) {
        setOpen(false)
        return
      }
      // 为浮层翻转留出间距。极矮窗口仍保留可滚动的菜单区域。
      const available = Math.max(rect.top, height - rect.bottom) - 16
      const minimum = Math.min(144, Math.max(0, height - 24))
      setMaxHeight(Math.min(420, Math.floor(Math.max(minimum, available))))
    }
    measure()
    const visibility = typeof viewport.IntersectionObserver === 'function'
      ? new viewport.IntersectionObserver(([entry]) => { if (entry && !entry.isIntersecting) setOpen(false) })
      : undefined
    visibility?.observe(anchor)
    viewport.addEventListener('resize', measure)
    anchor.ownerDocument.addEventListener('scroll', measure, true)
    return () => {
      visibility?.disconnect()
      viewport.removeEventListener('resize', measure)
      anchor.ownerDocument.removeEventListener('scroll', measure, true)
    }
  }, [open])

  const label = t('desktopWorkflow.addStep')
  const items = stepGroups.flatMap(group => {
    const children = group.kinds.filter(allows).map(kind => {
      const Icon = stepIcons[kind]
      return { key: kind, icon: <Icon size={15} />, label: stepLabel(kind, t) }
    })
    return children.length ? [{ type: 'group' as const, key: group.key, label: t(`desktopWorkflow.stepGroups.${group.key}`), children }] : []
  })

  return <Dropdown
    trigger={['click']}
    placement="bottomRight"
    align={{ htmlRegion: 'visibleFirst' }}
    getPopupContainer={anchor => anchor.ownerDocument.body}
    autoFocus
    destroyOnHidden
    open={open}
    onOpenChange={setOpen}
    classNames={{ menu: styles.menu }}
    styles={{ menu: { maxHeight } }}
    menu={{
      'aria-label': label,
      items,
      onClick: ({ key }) => onAdd(key as StepKind),
    }}
  >
    <Button ref={trigger} className={styles.trigger} size="small" type={compact ? 'text' : 'default'} icon={<Plus size={14} />}
      aria-label={label} aria-haspopup="menu" aria-expanded={open}>{!compact && label}</Button>
  </Dropdown>
}
