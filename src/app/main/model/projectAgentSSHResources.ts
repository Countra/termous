import type { AgentSSHResourceState } from '#entities/agent'
import type { Host } from '#entities/host'
import type { Session } from '#entities/session'
import type { SSHAccessProfile } from '#entities/ssh-access-profile'

export function agentSSHRuntimeReady(session: Session): boolean {
  // 旧快照没有探测信息。新快照即使交互终端已就绪，也要等待 Core 识别绑定平台。
  const runtime = session.ssh_runtime
  return !runtime || runtime.status === 'ready' && (runtime.platform === 'linux' || runtime.platform === 'windows')
}

export function projectAgentSSHResources(
  sessions: Session[],
  hosts: Host[],
  profiles: SSHAccessProfile[],
): AgentSSHResourceState[] {
  const hostsById = new Map(hosts.map((host) => [host.id, host]))
  const profilesById = new Map(profiles.map((profile) => [profile.id, profile]))
  return sessions.flatMap((session) => {
    if (session.kind !== 'ssh' || !session.host_id || !session.ssh_profile_id) return []
    const host = hostsById.get(session.host_id)
    if (host && host.platform !== 'linux' && host.platform !== 'windows') return []
    const profile = profilesById.get(session.ssh_profile_id)
    return [{
      session_id: session.id,
      host_id: session.host_id,
      ssh_profile_id: session.ssh_profile_id,
      host_name: host?.name ?? session.host_id,
      ssh_profile_name: profile?.name ?? session.ssh_profile_id,
      status: session.status === 'connected' && session.phase === 'ready' && agentSSHRuntimeReady(session)
        ? 'ready' as const
        : 'unavailable' as const,
      started_at: session.started_at,
    }]
  })
}
