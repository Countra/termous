import type { Preview } from '#entities/desktop-workflow'
import { isTargetAvailable } from '../target'
import type { WorkflowController } from '../workspace/WorkflowController'
import type { EditorPreview, WorkflowMediaGateway } from '../workspace/types'

type Surface = 'embedded' | 'detached'
interface EditorSession {
  preview: Preview
  session: string
  generation: number
  editor: string
  owners: Set<Surface>
}

// 仅在两个窗口完成交接握手时留用原预览。普通卸载、画面分析和更换来源仍独立关闭。
export class WorkflowPreviewHandoff {
  private readonly sessions = new Map<string, EditorSession>()
  private pending?: { to: Surface; entry: EditorSession; timer: ReturnType<typeof setTimeout> }

  constructor(private readonly controller: WorkflowController) {}

  gateway(surface: Surface): WorkflowMediaGateway {
    return {
      ...this.controller.media,
      openEditorPreview: (session, generation, editor) => this.open(surface, session, generation, editor),
      closePreview: id => {
        const entry = this.sessions.get(id)
        if (!entry) return this.controller.media.closePreview(id)
        entry.owners.delete(surface)
        return this.closeUnused(entry)
      },
    }
  }

  private trial(entry: EditorSession) {
    const { state, target, environment } = this.controller.getSnapshot()
    if (state.view !== 'scripts' || state.draft?.editingID !== entry.editor || target.mode !== 'session'
      || target.id !== entry.session || target.connectionGeneration !== entry.generation
      || !isTargetAvailable(target, environment.sessions)) return
    return this.controller.transferableTrial(entry.preview.id)
  }

  offer(to: Surface) {
    this.cancel()
    for (const entry of this.sessions.values()) {
      if (entry.owners.has(to)) continue
      const hold = this.trial(entry)
      if (!hold) continue
      // 接收窗口已就绪，若画布未挂载或进程失联，不能一直占用控制权。
      const timer = setTimeout(() => this.cancel(), Math.min(10_000, hold.until - Date.now()))
      this.pending = { to, entry, timer }
      return
    }
  }

  private async open(surface: Surface, session: string, generation: number, editor: string): Promise<EditorPreview> {
    if (this.pending?.to === surface) {
      const { entry } = this.pending
      const hold = this.trial(entry)
      if (hold && entry.editor === editor && entry.session === session && entry.generation === generation) {
        // 返回过渡期间新旧视图可能短暂共存，旧视图退出时只释放自己的引用。
        entry.owners.add(surface)
        this.cancel()
        return { ...entry.preview, hold }
      }
      this.cancel()
    }
    const preview = await this.controller.media.openPreview(session, generation)
    this.sessions.set(preview.id, { preview, session, generation, editor, owners: new Set([surface]) })
    return preview
  }

  cancel(to?: Surface) {
    if (!this.pending || to && this.pending.to !== to) return
    const { entry, timer } = this.pending
    clearTimeout(timer)
    this.pending = undefined
    void this.closeUnused(entry).catch(() => {
      console.warn('[termous:workflow] 未接收的预览清理失败，将由预览租约回收')
    })
  }

  private async closeUnused(entry: EditorSession) {
    if (entry.owners.size || this.pending?.entry === entry) return
    this.sessions.delete(entry.preview.id)
    await this.controller.media.closePreview(entry.preview.id)
  }
}
