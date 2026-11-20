import type { CodingAgentFileReference, CodingAgentOptions, CodingAgentResource } from '#common/coding-agent'

export type CodingAgentDraftImage = CodingAgentResource & { blob: Blob; text?: string }

export interface CodingAgentDraft {
  text: string
  images: CodingAgentDraftImage[]
  fileRefs: CodingAgentFileReference[]
  options: CodingAgentOptions
  skillIds: string[]
  // Goal 输入意图属于本机草稿，不伪装成原生 collaboration mode。
  goalMode?: boolean
  dismissedPlan?: string
}
export const emptyCodingAgentDraft: CodingAgentDraft = { text: '', images: [], fileRefs: [], options: {}, skillIds: [] }
