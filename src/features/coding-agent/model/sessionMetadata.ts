import type { CodingAgentSession, CodingAgentUsage, CodingAgentGoalState } from '#common/coding-agent'

interface Metadata { usage?: { sequence: number; value: CodingAgentUsage }; compacting?: { sequence: number; value: boolean }; goal?: { sequence: number; value: CodingAgentGoalState } }

// 元数据可以先于详情到达，独立记录水位，不能靠状态或设置事件推断新旧。
export class CodingAgentSessionMetadata {
  private readonly entries = new Map<string, Metadata>()
  clear() { this.entries.clear() }
  remember(id: string, value: { usage?: CodingAgentUsage; compacting?: boolean; goal?: CodingAgentGoalState }, sequence: number) {
    const current = { ...this.entries.get(id) }
    if (value.usage !== undefined && sequence >= (current.usage?.sequence ?? 0)) current.usage = { sequence, value: value.usage }
    if (value.compacting !== undefined && sequence >= (current.compacting?.sequence ?? 0)) current.compacting = { sequence, value: value.compacting }
    if (value.goal !== undefined && sequence >= (current.goal?.sequence ?? 0)) {
      const goal = value.goal.error && current.goal ? { ...value.goal, value: current.goal.value.value } : value.goal
      current.goal = { sequence, value: goal }
    }
    this.entries.delete(id); this.entries.set(id, current)
    while (this.entries.size > 256) this.entries.delete(this.entries.keys().next().value!)
  }
  merge(session: CodingAgentSession, started: number): CodingAgentSession {
    const current = this.entries.get(session.id)
    let goal = session.goal
    if (current?.goal) {
      if (goal === undefined || current.goal.sequence > started) goal = current.goal.value
      else if (goal.error) goal = { ...goal, value: current.goal.value.value }
    }
    return { ...session,
      ...(current?.usage && current.usage.sequence > started ? { usage: current.usage.value } : {}),
      ...(current?.compacting && current.compacting.sequence > started ? { compacting: current.compacting.value } : {}),
      ...(goal !== undefined ? { goal } : {}),
    }
  }
}
