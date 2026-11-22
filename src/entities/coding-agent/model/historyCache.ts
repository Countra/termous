import { codingAgentSourceKey, type CodingAgentScope } from '#common/coding-agent'
import { itemSize, type CodingAgentHistoryWindow } from './history.ts'

export function transcriptKey(scope: CodingAgentScope, id: string) {
  return `${codingAgentSourceKey(scope)}\0${scope.generation}\0${id}`
}

// 正在阅读的窗口保留整段往返路径。离开后，按最近访问顺序和正文体积回收会话。
export class TranscriptCache {
  private readonly entries = new Map<string, CodingAgentHistoryWindow>()
  private readonly pinned = new Map<string, number>()
  private readonly parents = new Map<string, string>()
  private readonly sizes = new WeakMap<CodingAgentHistoryWindow['items'], number>()
  get(key: string) { return this.entries.get(key) }
  delete(key: string) {
    this.entries.delete(key)
    this.parents.delete(key)
    for (const [child, parent] of this.parents) if (parent === key) {
      this.entries.delete(child)
      this.parents.delete(child)
    }
  }
  clear() { this.entries.clear(); this.parents.clear() }
  ownedBy(key: string, parent: string) { return this.parents.get(key) === parent }
  values() { return this.entries.values() }
  set(key: string, history: CodingAgentHistoryWindow) {
    if (this.pinned.has(key)) this.entries.delete(key)
    this.entries.set(key, history)
    this.trim()
  }
  retain(key: string, parent?: string) {
    if (parent) this.parents.set(key, parent)
    this.pinned.set(key, (this.pinned.get(key) ?? 0) + 1)
    const value = this.get(key)
    if (value) this.set(key, value)
    return () => {
      const count = this.pinned.get(key) ?? 0
      if (count > 1) this.pinned.set(key, count - 1)
      else this.pinned.delete(key)
      this.trim()
      if (!this.entries.has(key) && !this.pinned.has(key)) this.parents.delete(key)
    }
  }
  private trim() {
    let count = this.pinned.size, chars = 0, items = 0
    for (const [key, history] of [...this.entries].reverse()) {
      if (this.pinned.has(key)) continue
      let size = 0, length = 0
      for (const part of [history, ...(history.paging?.older ?? []), ...(history.paging?.newer ?? [])]) {
        let weight = this.sizes.get(part.items)
        if (weight === undefined) {
          weight = part.items.reduce((sum, item) => sum + itemSize(item), 0)
          this.sizes.set(part.items, weight)
        }
        size += weight
        length += part.items.length
      }
      if (count >= 6 || chars + size > 16 * 1024 * 1024 || items + length > 2400) {
        this.entries.delete(key)
        this.parents.delete(key)
      }
      else { count++; chars += size; items += length }
    }
  }
}
