import { emptyCodingAgentDraft, type CodingAgentDraft } from './draft'
import type { CodingAgentOptions } from '#common/coding-agent'

interface DraftSnapshot { draft: CodingAgentDraft; submitting: boolean }
const emptySnapshot: DraftSnapshot = { draft: emptyCodingAgentDraft, submitting: false }

// 草稿属于会话展示生命周期；切页卸载输入框后，异步回执仍更新同一份草稿。
export class CodingAgentDraftStore {
  private readonly entries = new Map<string, DraftSnapshot>()
  private readonly listeners = new Set<() => void>()

  get = (key: string): DraftSnapshot => this.entries.get(key) ?? emptySnapshot
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }

  private save(key: string, value: DraftSnapshot) {
    this.entries.delete(key)
    this.entries.set(key, value)
    // 正在提交的草稿保留到回执落定，其余窗口维持原来的二十项预算。
    for (const [id, entry] of this.entries) {
      if (this.entries.size <= 20) break
      if (id !== key && !entry.submitting) this.entries.delete(id)
    }
    this.listeners.forEach((listener) => listener())
  }

  update(key: string, update: (draft: CodingAgentDraft) => CodingAgentDraft) {
    const entry = this.get(key)
    this.save(key, { ...entry, draft: update(entry.draft) })
  }

  begin(key: string): CodingAgentDraft | undefined {
    const entry = this.get(key)
    if (entry.submitting) return
    this.save(key, { ...entry, submitting: true })
    return entry.draft
  }

  finish(key: string, submitted?: CodingAgentDraft, optionsApplied = false) {
    const entry = this.entries.get(key)
    if (!entry) return
    let draft = entry.draft
    if (submitted) {
      const options = { ...draft.options }
      // 仅成功发送会应用选项；保留提交期间的新编辑，补充或排队不消耗选项。
      if (optionsApplied) {
        for (const field of Object.keys(submitted.options) as (keyof CodingAgentOptions)[]) {
          if (options[field] === submitted.options[field]) delete options[field]
        }
      }
      draft = {
        ...draft,
        options,
        text: draft.text === submitted.text ? '' : draft.text,
        images: draft.images.filter((image) => !submitted.images.some((sent) => sent.id === image.id)),
        fileRefs: draft.fileRefs.filter(file => !submitted.fileRefs.includes(file)),
        skillIds: draft.skillIds.filter(id => !submitted.skillIds.includes(id)),
      }
    }
    this.save(key, { draft, submitting: false })
  }

  delete(key: string) {
    if (this.entries.delete(key)) this.listeners.forEach((listener) => listener())
  }
}
