import { useEffect, useRef, useState } from 'react'
import { workflowCatalogWidthLimits } from '#common/contracts'
import { useElementWidth, useResizablePanelWidth } from '#shared/hooks'
import { remoteSplitWidth } from '../model/editorLayout'
import type { WorkflowSurfaceModel } from '../model/workspace/types'
import type { LayoutPreferences } from '../model/workspace/workflowLayoutPreferences'

interface RemotePanels {
  editingID?: string
  catalogCollapsed?: boolean
  chainCollapsed?: boolean
  singleCanvas?: boolean
}

export function useWorkflowWorkspaceLayout(model: WorkflowSurfaceModel, { remoteEditor, runOnly, resizable }: {
  remoteEditor: boolean; runOnly: boolean; resizable: boolean
}) {
  const root = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLElement>(null)
  const width = useElementWidth(root) || 1400
  const mainWidth = useElementWidth(main)
  const compact = width < 700
  const { draft, presentation } = model.state

  // 只有切换草稿成功才重置面板，加载失败仍能在原列表重试。
  const editingID = draft?.editingID
  const [panels, setPanels] = useState<RemotePanels>({})
  const current = panels.editingID === editingID ? panels : undefined
  useEffect(() => {
    if (!remoteEditor) setPanels(previous => previous.catalogCollapsed === false && previous.editingID
      ? { ...previous, catalogCollapsed: true } : previous)
  }, [remoteEditor])
  const empty = (model.catalogStatus ? model.catalogStatus.scripts === 'ready' : !model.loading) && !model.scripts.length
  const pickingRun = runOnly && model.state.view === 'scripts' && !draft
  const catalogCollapsed = remoteEditor ? current?.catalogCollapsed ?? (!!draft || compact && empty)
    : presentation.catalogCollapsed ?? (width < 1100 && !pickingRun)
  const setCatalogPreference = (collapsed: boolean) => {
    if (remoteEditor) setPanels({ ...current, editingID, catalogCollapsed: collapsed })
    else model.actions.presentation({ catalogCollapsed: collapsed })
  }
  const revealSteps = () => setPanels({ editingID, catalogCollapsed: true })
  // 编辑中临时展开流程库不参与分栏计算，避免画布缩放和步骤属性反复切换。
  const catalogOverlay = (compact || remoteEditor && !!draft) && !catalogCollapsed
  const libraryOnly = catalogOverlay && (remoteEditor && !draft || pickingRun)
  const { min, max, default: defaultWidth } = workflowCatalogWidthLimits
  const catalogSpace = width - (catalogOverlay ? 48 : 480)
  const maxWidth = Math.min(max, Math.max(min, Math.floor(catalogSpace)))
  const resizeCatalog = resizable && !catalogCollapsed && !libraryOnly && maxWidth > min
  const catalogResize = useResizablePanelWidth({
    defaultWidth, minWidth: min, maxWidth, enabled: resizeCatalog,
    side: 'left', targetRef: body, cssVariableName: '--workspace-sidebar-width',
    preferredWidth: presentation.catalogWidth,
    onWidthChange: value => model.actions.presentation({ catalogWidth: Math.round(value ?? defaultWidth) }),
  })
  const editorWidth = (mainWidth || width - (catalogCollapsed || catalogOverlay ? 48 : catalogResize.width)) - 24
  // 单栏中选中步骤会切到画面，不应改变双栏下用户手动收放的状态。
  const chainKey = editorWidth < remoteSplitWidth ? 'singleCanvas' : 'chainCollapsed'
  const layout = remoteEditor ? { ...presentation, chainCollapsed: current?.[chainKey] ?? false } : presentation
  const changeLayout = (patch: Partial<LayoutPreferences>) => {
    if (!remoteEditor || patch.chainCollapsed === undefined) return model.actions.presentation(patch)
    const { chainCollapsed, ...rest } = patch
    setPanels({ ...current, editingID, [chainKey]: chainCollapsed })
    if (Object.keys(rest).length) model.actions.presentation(rest)
  }
  return { root, body, main, compact, layout, changeLayout, revealSteps, editorWidth, catalogCollapsed, setCatalogPreference,
    catalogOverlay, libraryOnly, resizeCatalog, catalogResize }
}
