import { Button, Drawer, theme, Tooltip } from 'antd'
import { PanelRight, SlidersHorizontal } from 'lucide-react'
import { PanelToggleButton } from '#shared/ui'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Group, Panel, Separator, useGroupRef, type Layout } from 'react-resizable-panels'
import { workflowPanelLimits, type WorkflowEditorPanels } from '#common/contracts'
import { defaultEditorPanels, editorLayout, editorSeparatorWidth, type EditorPanel } from '../../model/editorLayout'
import type { LayoutPreferences } from '../../model/workspace/workflowLayoutPreferences'
import styles from './WorkflowEditorLayout.module.scss'

interface Props {
  remote?: boolean
  width: number; busy: boolean; presentation: LayoutPreferences
  onPresentation: (patch: Partial<LayoutPreferences>) => void
  chain: (collapseControl: ReactNode, onSelected: () => void) => ReactNode
  properties: ReactNode
  children: (openProperties: () => void, canvas: WorkflowCanvasControls) => ReactNode
}

export interface WorkflowCanvasControls {
  start?: ReactNode
  end?: ReactNode
  visible: boolean
}

type SidePanel = 'chain' | 'details'
type PanelMotion = { width: number; groupWidth: number; chainWidth: number; detailsWidth: number }
type ResizedLayout = { width: number; preferred: WorkflowEditorPanels; sizes: Layout }

const panelMotionDuration = 220

export function WorkflowEditorLayout({ width, busy, remote, presentation, onPresentation, chain, properties, children }: Props) {
  const { t } = useTranslation()
  const { token } = theme.useToken()
  const group = useGroupRef()
  const element = useRef<HTMLDivElement>(null)
  const layoutRoot = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<string>(undefined)
  const previousSizes = useRef<Layout>(undefined)
  const [selected, setSelected] = useState<EditorPanel>('canvas')
  const [panelMotion, setPanelMotion] = useState<PanelMotion>()
  const [resized, setResized] = useState<ResizedLayout>()
  const preferred = presentation.editorPanels ?? defaultEditorPanels
  const [propertiesOpen, setPropertiesOpen] = useState(false)
  // 抽屉编辑中跨过宽屏断点时保留原表单和焦点，等用户关闭后再恢复停靠偏好。
  const layout = editorLayout(width, preferred, !!presentation.chainCollapsed, presentation.propertiesVisible && !propertiesOpen, selected, remote)
  const { chainDocked, detailsDocked, compact, centerMin, chainMin } = layout
  const floatingProperties = layout.floatingProperties || propertiesOpen
  const canvasVisible = layout.sizes.canvas > 0
  const motion = token.motion && panelMotion?.width === width ? panelMotion : undefined
  const motionStyle = motion ? {
    '--workflow-panel-duration': `${panelMotionDuration}ms`,
    '--workflow-panel-easing': token.motionEaseInOut,
    '--workflow-group-width': `${motion.groupWidth}px`,
  } as CSSProperties : undefined
  // 同一视口中保留松手时的实际分栏。重新按偏好压缩会让未拖动的一侧突然跳变。
  const useResized = !compact && resized?.width === width &&
    resized.preferred.chainWidth === preferred.chainWidth && resized.preferred.detailsWidth === preferred.detailsWidth &&
    (resized.sizes.chain > 0) === chainDocked && (resized.sizes.details > 0) === detailsDocked
  const sizes = useResized ? resized.sizes : layout.sizes
  const { chain: chainSize, canvas: canvasSize, details: detailsSize } = sizes
  const chainWidth = layout.available * chainSize / 100
  const detailsWidth = layout.available * detailsSize / 100
  useEffect(() => {
    if (!panelMotion) return
    // 留出一帧应用约束，再等宽度过渡结束后卸载已收起的内容。
    const finish = window.setTimeout(() => setPanelMotion(undefined), panelMotionDuration + 48)
    return () => window.clearTimeout(finish)
  }, [panelMotion])
  useEffect(() => {
    // 等待分栏库完成约束更新后恢复尺寸；隐藏画布只改变可见性，不销毁预览租约。
    const frame = requestAnimationFrame(() => {
      const current = group.current
      if (current) {
        const sizes: Record<string, number> = { chain: chainSize, canvas: canvasSize, details: detailsSize }
        // 零宽面板重新注册后顺序可能变化；库按键顺序套用约束，必须沿用当前布局顺序。
        const ids = Object.keys(current.getLayout())
        if (ids.length === 3 && ids.every(id => id in sizes)) current.setLayout(Object.fromEntries(ids.map(id => [id, sizes[id]])))
      }
      if (pendingFocus.current) {
        layoutRoot.current?.querySelector<HTMLElement>(`[data-panel-focus="${pendingFocus.current}"]`)?.focus({ preventScroll: true })
        pendingFocus.current = undefined
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [group, chainSize, canvasSize, detailsSize])
  const startMotion = () => {
    if (!token.motion || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return
    setPanelMotion({
      width,
      groupWidth: element.current?.clientWidth || width,
      chainWidth: chainWidth || motion?.chainWidth || 0,
      detailsWidth: detailsWidth || motion?.detailsWidth || 0,
    })
  }
  const setPanelOpen = (side: SidePanel, open: boolean) => {
    startMotion()
    pendingFocus.current = open ? side : `open-${side}`
    if (compact && !remote) {
      setSelected(open ? side : 'canvas')
    } else {
      onPresentation(side === 'chain' ? { chainCollapsed: !open } : { propertiesVisible: open })
    }
  }
  const selectStep = () => {
    if (!compact || canvasVisible) return
    startMotion()
    pendingFocus.current = 'canvas'
    if (remote) onPresentation({ chainCollapsed: true })
    else setSelected('canvas')
  }
  const openProperties = () => {
    if (floatingProperties) setPropertiesOpen(true)
    else if (!detailsDocked) setPanelOpen('details', true)
  }
  const panelToggle = (side: SidePanel, expanded: boolean) => {
    const label = t(expanded && compact ? 'desktopWorkflow.backToCanvas' : side === 'chain'
      ? expanded ? 'desktopWorkflow.collapseChain' : 'desktopWorkflow.expandChain'
      : expanded ? 'desktopWorkflow.collapseProperties' : 'desktopWorkflow.expandProperties')
    return <Tooltip title={label}>
      <PanelToggleButton side={side === 'chain' ? 'left' : 'right'} expanded={expanded} iconSize={16}
        size="small" className={styles.toggle} aria-label={label} aria-controls={side}
        data-panel-focus={expanded ? undefined : `open-${side}`} onClick={() => setPanelOpen(side, !expanded)} />
    </Tooltip>
  }
  const reset = (side: SidePanel) => {
    setResized(undefined)
    onPresentation({ editorPanels: { ...preferred, [`${side}Width`]: workflowPanelLimits[side].default } })
  }
  const separator = (side: SidePanel, visible: boolean) => <Separator className={styles.separator} data-hidden={compact || !visible || undefined} disabled={compact || !visible || !!motion} disableDoubleClick
    aria-label={t(side === 'chain' ? 'desktopWorkflow.resizeChain' : 'desktopWorkflow.resizeProperties')} title={t('desktopWorkflow.resizePanelHint')} onDoubleClick={() => reset(side)} />
  return <div ref={layoutRoot} className={styles.layout} inert={busy} data-workflow-editor-layout data-compact={compact || undefined}>
    <Group groupRef={group} elementRef={element} defaultLayout={sizes} className={styles.group} style={motionStyle} data-panel-motion={!!motion || undefined} data-compact={compact || undefined}
      disabled={busy || compact} resizeTargetMinimumSize={{ fine: 8, coarse: 20 }} onLayoutChanged={(nextSizes, meta) => {
      const previous = previousSizes.current
      previousSizes.current = nextSizes
      if (!meta.isUserInteraction || compact || !element.current || !previous) return
      const available = element.current.getBoundingClientRect().width - editorSeparatorWidth * layout.separatorCount
      if (available <= 0) return
      const preference = (side: SidePanel) => {
        const before = Math.round(previous[side] / 100 * available)
        const after = Math.round(nextSizes[side] / 100 * available)
        if (before === after || !after) return preferred[`${side}Width`]
        const minimum = side === 'chain' ? chainMin : workflowPanelLimits.details.min
        return Math.min(workflowPanelLimits[side].max, Math.max(minimum, after))
      }
      const next = { chainWidth: preference('chain'), detailsWidth: preference('details') }
      setResized({ width, preferred: next, sizes: nextSizes })
      if (next.chainWidth !== preferred.chainWidth || next.detailsWidth !== preferred.detailsWidth) onPresentation({ editorPanels: next })
    }}>
      <Panel id="chain" minSize={compact ? chainDocked ? '100%' : 0 : chainDocked ? chainMin : 0} maxSize={compact ? chainDocked ? '100%' : 0 : chainDocked ? workflowPanelLimits.chain.max : 0}
        className={`${styles.panel} ${styles['side-panel']}`} style={{ overflow: 'clip' }} inert={!chainDocked} aria-hidden={!chainDocked}>
        {(remote || chainDocked || !!motion?.chainWidth) && <div tabIndex={-1} data-panel-focus="chain" data-panel-anchor="left" className={styles.content}
          style={motion && { width: compact ? motion.groupWidth : chainWidth || motion.chainWidth }}>
          {chain(panelToggle('chain', true), selectStep)}
        </div>}
      </Panel>
      {separator('chain', chainDocked)}
      <Panel id="canvas" minSize={compact ? canvasVisible ? '100%' : 0 : centerMin} maxSize={canvasVisible ? '100%' : 0} className={`${styles.panel} ${styles.canvas}`}
        style={motion && compact ? { overflow: 'clip' } : undefined} inert={!canvasVisible} aria-hidden={!canvasVisible}
        role="region" aria-label={t('desktopWorkflow.editorCanvas')} tabIndex={-1} data-panel-focus="canvas">
        {children(openProperties, {
          start: !chainDocked ? panelToggle('chain', false) : undefined,
          end: floatingProperties ? <Tooltip title={t(properties ? 'desktopWorkflow.expandProperties' : 'desktopWorkflow.selectStep')}>
            <Button type="text" aria-label={t('desktopWorkflow.expandProperties')} aria-haspopup="dialog" disabled={!properties}
              icon={<SlidersHorizontal size={16} />} onClick={openProperties} />
          </Tooltip> : !detailsDocked ? panelToggle('details', false) : undefined,
          visible: canvasVisible,
        })}
      </Panel>
      {separator('details', detailsDocked)}
      <Panel id="details" minSize={compact ? detailsDocked ? '100%' : 0 : detailsDocked ? workflowPanelLimits.details.min : 0} maxSize={compact ? detailsDocked ? '100%' : 0 : detailsDocked ? workflowPanelLimits.details.max : 0}
        className={`${styles.panel} ${styles['side-panel']}`} style={{ overflow: 'clip' }} inert={!detailsDocked} aria-hidden={!detailsDocked}>
        {(detailsDocked || !!motion?.detailsWidth) && <aside tabIndex={-1} data-panel-focus="details" data-panel-anchor="right" className={styles.properties} aria-label={t('desktopWorkflow.properties')}
          style={motion && { width: compact ? motion.groupWidth : detailsWidth || motion.detailsWidth }}><header className={styles.header}>
          <PanelRight size={14} aria-hidden /><strong>{t('desktopWorkflow.properties')}</strong>{panelToggle('details', true)}
        </header><div className={styles['property-content']}>{properties || <p className={styles.hint}>{t('desktopWorkflow.selectStep')}</p>}</div></aside>}
      </Panel>
    </Group>
    {floatingProperties && <Drawer open={propertiesOpen} onClose={() => setPropertiesOpen(false)}
      title={t('desktopWorkflow.properties')} size={360} destroyOnHidden styles={{ body: { padding: 0 } }}>
      {properties || <p className={styles.hint}>{t('desktopWorkflow.selectStep')}</p>}
    </Drawer>}
  </div>
}
