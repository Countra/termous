import { emptyCodingAgentDraft, type CodingAgentDraft } from './draft'
import type { CodingAgentOperation, CodingAgentOptions } from '#common/coding-agent'
import { parseCodingAgentCommand } from './commands'

function messageText(text: string) {
  const command = parseCodingAgentCommand(text)
  return (command?.name === 'persistent' || command?.name === 'plan') && command.argument ? command.argument : text
}

type DraftSubmission = 'send' | 'steer' | 'queue-add' | 'command'

interface DraftSnapshot {
  draft: CodingAgentDraft
  submission?: DraftSubmission
  pending?: { id: string; submitted: CodingAgentDraft }
}
const emptySnapshot: DraftSnapshot = { draft: emptyCodingAgentDraft }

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
      if (id !== key && !entry.submission) this.entries.delete(id)
    }
    this.listeners.forEach((listener) => listener())
  }

  update(key: string, update: (draft: CodingAgentDraft) => CodingAgentDraft) {
    const entry = this.get(key)
    this.save(key, { ...entry, draft: update(entry.draft) })
  }

  begin(key: string, submission: DraftSubmission = 'command'): CodingAgentDraft | undefined {
    const entry = this.get(key)
    if (entry.submission) return
    this.save(key, { ...entry, submission })
    return entry.draft
  }

  // 原请求未知时，调整模型或收到原生事件都不能把同一内容当作新消息再发一次。
  awaitingReceipt(key: string) {
    const { pending, draft } = this.get(key)
    const sent = pending?.submitted
    if (!sent || messageText(sent.text) !== messageText(draft.text)) return false
    // 增删同一个附件或技能后数组会重建，按实际提交的标识和顺序核对。
    return sent.images.length === draft.images.length && sent.images.every((image, i) => image.id === draft.images[i].id) &&
      sent.skillIds.length === draft.skillIds.length && sent.skillIds.every((id, i) => id === draft.skillIds[i]) &&
      sent.fileRefs.length === draft.fileRefs.length && sent.fileRefs.every((file, i) => {
        const current = draft.fileRefs[i]
        return file.path === current.path && file.kind === current.kind && file.text?.content === current.text?.content &&
          file.text?.truncated === current.text?.truncated
      })
  }

  pending(key: string, id: string, submitted: CodingAgentDraft) {
    const entry = this.entries.get(key)
    if (entry) this.save(key, { draft: entry.draft, pending: { id, submitted } })
  }

  reconcile(operation: CodingAgentOperation) {
    if (!['send', 'steer', 'queue-add'].includes(operation.action) || !['completed', 'failed'].includes(operation.state)) return
    for (const [key, entry] of this.entries) {
      if (entry.pending?.id !== operation.id) continue
      if (operation.state === 'completed' && !entry.submission) this.finish(key, entry.pending.submitted, operation.action === 'send')
      else this.save(key, { ...entry, pending: undefined })
      return
    }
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
          if ((field === 'model' || field === 'effort') && draft.reasoning && draft.reasoning !== submitted.reasoning) continue
          if (options[field] === submitted.options[field]) delete options[field]
        }
      }
      draft = {
        ...draft,
        options,
        reasoning: options.model || options.effort ? draft.reasoning : undefined,
        text: draft.text === submitted.text ? '' : draft.text,
        images: draft.images.filter((image) => !submitted.images.some((sent) => sent.id === image.id)),
        fileRefs: draft.fileRefs.filter(file => !submitted.fileRefs.includes(file)),
        skillIds: draft.skillIds.filter(id => !submitted.skillIds.includes(id)),
      }
    }
    this.save(key, { draft, pending: submitted ? undefined : entry.pending })
  }

  delete(key: string) {
    if (this.entries.delete(key)) this.listeners.forEach((listener) => listener())
  }
}
