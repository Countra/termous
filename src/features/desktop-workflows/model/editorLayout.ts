import { workflowPanelLimits, type WorkflowEditorPanels } from '#common/contracts'

export const editorSeparatorWidth = 8
export const editorCompactWidth = 860
// 旧的宽度偏好仍可读取，显示时为缩进和步骤操作保留足够宽度。
export const editorChainMinWidth = 248
// 双栏至少容纳步骤和预览工具，常驻属性栏还需为画面留出完整的工具行。
export const remoteSplitWidth = workflowPanelLimits.chain.min + editorSeparatorWidth + 240
const remoteCanvasWidth = 420
const remoteDockWidth = editorChainMinWidth + workflowPanelLimits.details.min + 2 * editorSeparatorWidth + remoteCanvasWidth
export type EditorPanel = 'chain' | 'canvas' | 'details'
export const defaultEditorPanels: WorkflowEditorPanels = { chainWidth: workflowPanelLimits.chain.default, detailsWidth: workflowPanelLimits.details.default }

export function editorLayout(width: number, preferred: WorkflowEditorPanels, chainCollapsed: boolean, detailsVisible: boolean, selected: EditorPanel = 'canvas', remote = false) {
  const compact = width < (remote ? remoteSplitWidth : editorCompactWidth)
  const floatingProperties = remote && width < remoteDockWidth
  const chainMin = floatingProperties ? workflowPanelLimits.chain.min : editorChainMinWidth
  const chainDocked = compact && !remote ? selected === 'chain' : !chainCollapsed
  const detailsDocked = !floatingProperties && (compact ? selected === 'details' : detailsVisible)
  const separatorCount = compact ? 0 : Number(chainDocked) + Number(detailsDocked)
  const available = Math.max(1, width - editorSeparatorWidth * separatorCount)
  if (compact) return { compact, floatingProperties, chainMin, chainDocked, detailsDocked, available, separatorCount, centerMin: 0,
    chainWidth: chainDocked ? available : 0, detailsWidth: detailsDocked ? available : 0,
    sizes: { chain: chainDocked ? 100 : 0, canvas: chainDocked || detailsDocked ? 0 : 100, details: detailsDocked ? 100 : 0 } }
  const minimumChain = chainDocked ? chainMin : 0
  const minimumDetails = detailsDocked ? workflowPanelLimits.details.min : 0
  const chain = chainDocked ? Math.min(workflowPanelLimits.chain.max, Math.max(minimumChain, preferred.chainWidth)) : 0
  const details = detailsDocked ? Math.min(workflowPanelLimits.details.max, Math.max(minimumDetails, preferred.detailsWidth)) : 0
  // 临时压缩仅适应当前窗口，不覆盖用户保存的展开宽度。
  const centerMin = Math.min(remote && detailsDocked ? remoteCanvasWidth : 320, Math.max(0, available - minimumChain - minimumDetails))
  const spare = Math.max(0, available - centerMin - minimumChain - minimumDetails)
  const wanted = chain + details - minimumChain - minimumDetails
  const ratio = wanted > spare ? spare / wanted : 1
  const chainWidth = minimumChain + (chain - minimumChain) * ratio
  const detailsWidth = minimumDetails + (details - minimumDetails) * ratio
  return { compact, floatingProperties, chainMin, chainDocked, detailsDocked, available, separatorCount, chainWidth, detailsWidth, centerMin,
    sizes: { chain: chainWidth / available * 100, canvas: Math.max(0, available - chainWidth - detailsWidth) / available * 100, details: detailsWidth / available * 100 } }
}
