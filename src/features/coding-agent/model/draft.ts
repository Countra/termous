import type { CodingAgentOptions, CodingAgentResource } from '#common/coding-agent'

export interface CodingAgentDraft {
  text: string
  images: CodingAgentResource[]
  options: CodingAgentOptions
  skillIds: string[]
}
export const emptyCodingAgentDraft: CodingAgentDraft = { text: '', images: [], options: {}, skillIds: [] }
