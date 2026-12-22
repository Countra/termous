import { isWorkflowDetachedCommand, isWorkflowDetachedMedia, workflowDetachedInputs, type DetachedPacket, type WorkflowDetachedAction } from '#common/contracts'
import type { WorkflowController } from '../workspace/WorkflowController'
import { workflowFailure, type WorkflowMediaGateway } from '../workspace/types'
import { WorkflowMediaHost } from './WorkflowMediaHost'
import { WorkflowPreviewHandoff } from './WorkflowPreviewHandoff'
import type { ExchangeCommand } from '../exchange/types'

const draftActions = new Set(['change', 'selectStep', 'windowSelection', 'save', 'validate', 'history', 'historyCommand', 'remove', 'copy', 'openRun'])

export class WorkflowSurfaceAdapter {
  inputSequence = 0
  readonly media: WorkflowMediaHost
  readonly previews: WorkflowPreviewHandoff
  readonly embedded: WorkflowMediaGateway
  constructor(private readonly controller: WorkflowController) {
    this.previews = new WorkflowPreviewHandoff(controller)
    this.embedded = this.previews.gateway('embedded')
    this.media = new WorkflowMediaHost(this.previews.gateway('detached'), controller)
  }
  retainResponse(packet: DetachedPacket) {
    if (packet.operation === 'binary' && isWorkflowDetachedMedia(packet.payload)) return ['open', 'close', 'upload', 'execute-step'].includes(packet.payload.kind)
    return packet.operation !== 'command' || !isWorkflowDetachedCommand(packet.payload)
      || !(workflowDetachedInputs as readonly string[]).includes(packet.payload.name)
  }
  async handle(packet: DetachedPacket) {
    try {
      if (packet.operation === 'binary' && isWorkflowDetachedMedia(packet.payload)) return { ok: true, value: await this.media.handle(packet.payload) }
      if (packet.operation !== 'command' || !isWorkflowDetachedCommand(packet.payload)) throw new Error('workflow_command_invalid')
      const command = packet.payload
      if (command.name === 'exchange') {
        const input = command.args[0] as ExchangeCommand
        if ((input.kind === 'export' || input.kind === 'commit') && command.owner !== this.controller.getSnapshot().state.draft?.editingID) throw new Error('workflow_editor_changed')
        await this.controller.exchange.dispatch(input, packet.connection)
        return { ok: true }
      }
      // 已确认的输入只补回执，不能在切换脚本后再次应用旧草稿。
      if (command.inputSequence !== undefined && command.inputSequence <= this.inputSequence) return { ok: true }
      if (draftActions.has(command.name) && command.owner !== this.controller.getSnapshot().state.draft?.editingID) throw new Error('workflow_editor_changed')
      if (command.name === 'control' && command.owner !== this.controller.getSnapshot().execution.report.value?.run.id) throw new Error('workflow_report_unavailable')
      const actions = this.controller.actions as unknown as Record<WorkflowDetachedAction, (...args: unknown[]) => unknown>
      const value = actions[command.name](...command.args)
      if (command.inputSequence !== undefined) this.inputSequence = command.inputSequence
      return { ok: true, value: await value }
    } catch (reason) { return { ok: false, error: workflowFailure(reason) } }
  }
}
