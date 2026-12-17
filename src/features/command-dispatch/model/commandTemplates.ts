import type { CommandTemplateBinding, CommandTemplateInfo } from '#entities/command-dispatch'
import type { Session } from '#entities/session'

export function selectedRoutes(tokens?: Record<string, string>, ids?: string[]) {
  if (!ids?.length || !tokens) return undefined
  return Object.fromEntries(ids.map(id => [id, tokens[id] ?? '']))
}

export function templateAvailability(template: CommandTemplateInfo, targets: Session[]) {
  const profiles = [...new Set(targets.map(target => target.ssh_profile_id ?? ''))]
  const links = new Map(template.bindings.map(link => [link.ssh_profile_id, link]))
  const missing = profiles.filter(id => !links.has(id))
  const incompatible = targets.some(target => {
    const runtime = target.ssh_runtime
    return !target.ssh_profile_id || !template.platforms.some(platform => platform === runtime?.platform)
      || !!template.shell && !runtime?.tools?.shells?.includes(template.shell)
  })
  const stale = profiles.some(id => links.get(id)?.route_changed)
  return { missing, total: profiles.length, reason: stale ? 'routeChanged' : incompatible ? 'incompatible' : '' }
}

export function templatePreset(template: CommandTemplateInfo, binding: CommandTemplateBinding) {
  return { ...binding, name: template.name, cwd: template.cwd, shell: template.shell,
    variable_names: template.variable_names, platforms: template.platforms, ownership: template.ownership,
    template_id: template.id, template_revision: template.revision }
}

// 同一配置的多个会话共用一条关联，但必须各自创建上下文。重试原批次沿用原请求标识。
export function templateRequests(targets: Session[], bindings: CommandTemplateBinding[], requests: Map<string, string>) {
  const byProfile = new Map(bindings.map(link => [link.ssh_profile_id, link]))
  return targets.map(target => {
    const link = target.ssh_profile_id && byProfile.get(target.ssh_profile_id)
    if (!link || link.route_changed) throw new Error('模板关联已失效')
    const key = JSON.stringify([target.id, link.id, link.revision])
    if (!requests.has(key)) requests.set(key, crypto.randomUUID())
    return { client_request_id: requests.get(key)!, session_id: target.id, preset_id: link.id, expected_revision: link.revision }
  })
}
