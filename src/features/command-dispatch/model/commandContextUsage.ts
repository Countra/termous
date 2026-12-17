import type { CommandDispatchTask, CommandDispatchTaskInput } from '#entities/command-dispatch'
import { isCommandDispatchTaskTerminal } from './commandDispatchTaskState'

interface Usage {
  ids: Set<string>
  taskId?: string
}

function released(task: CommandDispatchTask) {
  return isCommandDispatchTaskTerminal(task.status) || (task.targets.length > 0 &&
    task.targets.every(target => target.command_committed || target.preparation_stage === 'aborted'))
}

// 发送后切换会话或收起命令台，不能使已入队批次在放行前的复核失效。
// 生命周期跟随窗口运行时。仅自动回收等待，主动关闭和撤权直接交给 Core。
export class CommandContextUsage {
  private readonly uses = new Set<Usage>()
  private readonly waiting = new Map<string, () => void>()

  hold(input: CommandDispatchTaskInput) {
    const ids = new Set(input.target_contexts?.map(target => target.context_id))
    if (input.context_id) ids.add(input.context_id)
    if (!ids.size) return
    const use: Usage = { ids }
    this.uses.add(use)
    return (task?: CommandDispatchTask) => {
      if (!task || released(task)) this.release(use)
      else use.taskId = task.id
    }
  }

  observe(task: CommandDispatchTask) {
    if (released(task)) this.releaseTask(task.id)
  }

  releaseTask(taskId: string) {
    for (const use of this.uses) {
      if (use.taskId === taskId) this.release(use)
    }
  }

  // 集合缺项仅以受理后发起的完整 GET 为准，避免迟到的集合推送抢先释放。
  reconcile(tasks: CommandDispatchTask[]) {
    for (const use of this.uses) {
      if (use.taskId && !tasks.some(task => task.id === use.taskId)) this.release(use)
    }
  }

  retire(id: string, close: () => void) {
    if (this.inUse(id)) this.waiting.set(id, close)
    else close()
  }

  dispose() {
    for (const use of this.uses) this.release(use)
  }

  private inUse(id: string) {
    for (const use of this.uses) if (use.ids.has(id)) return true
    return false
  }

  private release(use: Usage) {
    this.uses.delete(use)
    for (const id of use.ids) {
      const close = this.waiting.get(id)
      if (!close || this.inUse(id)) continue
      this.waiting.delete(id)
      close()
    }
  }
}
