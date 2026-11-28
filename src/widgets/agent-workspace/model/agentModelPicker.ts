import type { AgentWorkspaceModelOption, AgentWorkspaceModelUnavailableReason } from './types.ts'

export type AgentModelUnavailableReason = AgentWorkspaceModelUnavailableReason | 'configuration_missing' | 'unknown'

export interface AgentModelPickerItem {
  id: string
  name: string
  alias?: string
  providerName?: string
  model?: AgentWorkspaceModelOption
  unavailableReason?: AgentModelUnavailableReason
}

export function agentModelPickerItem(model: AgentWorkspaceModelOption): AgentModelPickerItem {
  return {
    id: model.id,
    name: model.remote_model_id,
    alias: model.display_name,
    providerName: model.provider_name,
    model,
    unavailableReason: model.runnable ? undefined : model.unavailable_reason ?? 'unknown',
  }
}

export function projectAgentModelPicker(
  models: AgentWorkspaceModelOption[],
  selectedModelId: string | undefined,
  fallback: { name?: string; alias?: string; providerName?: string },
) {
  const options = models.filter(model => model.unavailable_reason !== 'removed')
  const selectedModel = models.find(model => model.id === selectedModelId)
  const selected: AgentModelPickerItem | undefined = !selectedModelId ? undefined
    : selectedModel ? agentModelPickerItem(selectedModel)
      : {
        id: selectedModelId,
        name: fallback.name || fallback.alias || selectedModelId,
        alias: fallback.alias,
        providerName: fallback.providerName,
        unavailableReason: 'configuration_missing',
      }
  // 当前选择可以继续解释旧会话，但移除记录和历史名称都不能充当可选目录。
  const retainedSelection = selected?.unavailableReason === 'removed'
    || selected?.unavailableReason === 'configuration_missing' ? selected : undefined
  return { options, selected, retainedSelection, hasRunnableModel: options.some(model => model.runnable) }
}

export type AgentModelPickerState = ReturnType<typeof projectAgentModelPicker>
