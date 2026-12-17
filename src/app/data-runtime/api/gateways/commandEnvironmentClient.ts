import type {
  CommandBindingChange, CommandBindingList, CommandContextInput, CommandEnvironmentCatalog,
  CommandEnvironmentPreset, CommandEnvironmentValues, CommandExecutionContext, CommandPresetInput,
  CommandTemplateDetail, CommandTemplateInfo, CommandTemplateInput,
} from '#entities/command-dispatch'
import { TermousApiTransport } from '#shared/api'
import { bindingList, contextSummary, environmentContent, presetSummary, templateSummary } from './commandEnvironmentData'
import { CommandEnvironmentEvents } from './commandEnvironmentEvents'

interface RequestOptions {
  signal?: AbortSignal
}

const templates = '/api/v1/command-environment-templates'
const presets = '/api/v1/command-environment-presets'
const contexts = '/api/v1/command-execution-contexts'

export class CommandEnvironmentClient extends TermousApiTransport {
  private readonly changes = new CommandEnvironmentEvents(() => this.websocketUrl('/api/v1/command-environment-catalog/events'))

  subscribeEnvironmentChanges(listener: () => void) {
    return this.changes.subscribe(listener)
  }

  private notify = <T>(value: T) => {
    this.changes.notify()
    return value
  }

  async environmentCatalog(profileIds?: string[], { signal, sessionIds }: RequestOptions & { sessionIds?: string[] } = {}): Promise<CommandEnvironmentCatalog> {
    const query = new URLSearchParams()
    const ids = new Set(profileIds)
    for (const id of ids) query.append('ssh_profile_id', id)
    for (const id of new Set(sessionIds)) query.append('session_id', id)
    const raw = await this.request<CommandEnvironmentCatalog>('/api/v1/command-environment-catalog' + (query.size ? '?' + query : ''),
      { signal, commandWindow: true })
    const entries = raw.templates.map(templateSummary)
    const local = raw.presets.map(presetSummary)
    if (ids.size && (local.some(item => !ids.has(item.ssh_profile_id))
      || entries.some(item => item.bindings.some(link => !ids.has(link.ssh_profile_id))))) {
      throw new Error('执行环境目录与 SSH 配置不匹配')
    }
    const tokens = Object.entries(raw.route_tokens ?? {})
    if (tokens.some(([id, token]) => (ids.size && !ids.has(id)) || typeof token !== 'string' || !token)) {
      throw new Error('SSH 配置校验标识无效')
    }
    return { templates: entries, presets: local, route_tokens: Object.fromEntries(tokens) }
  }

  async takeOverEnvironment(id: string, revision: number, impactToken?: string) {
    const result = await this.request<{ id: string; revision: number }>('/api/v1/command-environment-catalog/takeover', {
      method: 'POST', commandWindow: true, body: { id, expected_revision: revision, impact_token: impactToken },
    })
    if (result.id !== id || result.revision !== revision + 1) throw new Error('执行环境接管回执不匹配')
    this.changes.notify()
  }

  async environmentTemplate(id: string): Promise<CommandTemplateDetail> {
    const raw = await this.request<CommandTemplateDetail>(templates + '/' + encodeURIComponent(id), { commandWindow: true })
    if (raw.id !== id) throw new Error('模板标识不匹配')
    return { ...templateSummary(raw), ...environmentContent(raw) }
  }

  saveEnvironmentTemplate(id: string, input: CommandTemplateInput) {
    return this.request<CommandTemplateInfo>(id ? templates + '/' + encodeURIComponent(id) : templates,
      { method: id ? 'PUT' : 'POST', commandWindow: true, body: input }).then(templateSummary).then(this.notify)
  }

  deleteEnvironmentTemplate(id: string, revision: number, token: string) {
    const query = new URLSearchParams({ expected_revision: String(revision), impact_token: token })
    return this.request<void>(templates + '/' + encodeURIComponent(id) + '?' + query,
      { method: 'DELETE', commandWindow: true }).then(this.notify)
  }

  templateBindings(id: string) {
    return this.request<CommandBindingList>(templates + '/' + encodeURIComponent(id) + '/bindings',
      { commandWindow: true }).then(bindingList)
  }

  changeTemplateBindings(id: string, input: CommandBindingChange) {
    return this.request<CommandBindingList>(templates + '/' + encodeURIComponent(id) + '/bindings',
      { method: 'PATCH', body: input, commandWindow: true }).then(raw => bindingList(raw, input)).then(this.notify)
  }

  async createExecutionContexts(items: CommandContextInput[]) {
    const response = await this.request<{ items: CommandExecutionContext[] }>(contexts + '/batch',
      { method: 'POST', body: { items }, commandWindow: true })
    return response.items.map(contextSummary)
  }

  async listEnvironmentPresets(sshProfileId: string, options: RequestOptions = {}) {
    const query = new URLSearchParams({ ssh_profile_id: sshProfileId })
    const result = await this.request<{ items: CommandEnvironmentPreset[] }>(presets + '?' + query, { ...options, commandWindow: true })
    const items = result.items.map(presetSummary)
    if (items.some(item => item.ssh_profile_id !== sshProfileId)) throw new Error('命令环境预设与 SSH 配置不匹配')
    return { items }
  }

  async environmentPreset(id: string) {
    const raw = await this.request<CommandEnvironmentPreset & CommandEnvironmentValues>(presets + '/' + encodeURIComponent(id), { commandWindow: true })
    if (raw.id !== id) throw new Error('命令环境预设标识不匹配')
    return { ...presetSummary(raw), ...environmentContent(raw) }
  }

  createEnvironmentPreset(input: CommandPresetInput) {
    return this.request<CommandEnvironmentPreset>(presets, { method: 'POST', body: input, commandWindow: true }).then(presetSummary).then(this.notify)
  }

  updateEnvironmentPreset(id: string, input: CommandPresetInput & { expected_revision: number }) {
    return this.request<CommandEnvironmentPreset>(presets + '/' + encodeURIComponent(id), {
      method: 'PUT', body: input, commandWindow: true,
    }).then(presetSummary).then(this.notify)
  }

  deleteEnvironmentPreset(id: string, revision: number) {
    return this.request<void>(presets + '/' + encodeURIComponent(id) + '?expected_revision=' + revision, { method: 'DELETE', commandWindow: true }).then(this.notify)
  }

  createExecutionContext(input: CommandContextInput) {
    return this.request<CommandExecutionContext>(contexts, { method: 'POST', body: input, commandWindow: true }).then(contextSummary)
  }

  executionContext(id: string) {
    return this.request<CommandExecutionContext>(contexts + '/' + encodeURIComponent(id), { commandWindow: true }).then(contextSummary)
  }

  closeExecutionContext(id: string) {
    return this.request<void>(contexts + '/' + encodeURIComponent(id), { method: 'DELETE', commandWindow: true })
  }
}
