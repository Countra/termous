import { useEffect, useRef, useState } from 'react'
import type { CodingAgentIntegration } from '#common/coding-agent'
import type { SkillInstallBridge, SkillInstallResponse, SkillInstallation, SkillSessionTarget } from '#common/contracts'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { useSkillChanges } from '#shared/skill-installation'

export function useCodingAgentSkillsStatus(
  gateway: Pick<CodingAgentGateway, 'integration'>,
  bridge: SkillInstallBridge | undefined,
  target: SkillSessionTarget,
  active: boolean,
) {
  const [inspection, setInspection] = useState<{
    revision: number
    response: SkillInstallResponse<SkillInstallation>
  }>()
  const [discovery, setDiscovery] = useState<CodingAgentIntegration>()
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [checking, setChecking] = useState(false)
  const discoveredVersion = useRef(0)
  const management = bridge?.management
  const refresh = () => setRefreshVersion(version => version + 1)
  const change = useSkillChanges(bridge, refresh)

  useEffect(() => {
    if (!active || !management) return
    const controller = new AbortController()
    const { signal } = controller
    setChecking(true)

    const disk = management.inspectSession(target).then(response => {
      if (!signal.aborted) setInspection({ revision: refreshVersion, response })
    }, () => {
      if (!signal.aborted) setInspection({ revision: refreshVersion, response: { ok: false, error: 'io_error' } })
    })
    const reload = refreshVersion !== discoveredVersion.current
    const engine = gateway.integration?.(target, target.session_id, 'skills', reload, signal).then(value => {
      if (signal.aborted) return
      discoveredVersion.current = refreshVersion
      setDiscovery(value)
    }, () => {
      if (!signal.aborted) setDiscovery({ state: 'unverified' })
    })

    void Promise.all([disk, engine]).then(() => {
      if (!signal.aborted) setChecking(false)
    })
    return () => controller.abort()
  }, [active, gateway, management, target, refreshVersion])

  const response = inspection?.response
  const row = response?.ok ? response.value : undefined
  const error = response && !response.ok ? response.error : row?.error
  const inspectionError = inspection?.revision === refreshVersion ? error : undefined
  const items = row?.items.map(item => ({ ...item, discovery: discoveredState(row, item.name, discovery) })) ?? []
  const canInstall = items.some(item => item.state === 'missing')
  const canUpdate = items.some(item => item.state === 'update' || item.state === 'retired')
  const hasConflicts = items.some(item => item.state === 'modified' || item.state === 'conflict')
  const needsAttention = hasConflicts || items.some(item => item.state === 'retired_modified' || item.state === 'unavailable')
  const canRemember = row && !row.recorded_at && items.some(item => item.state !== 'missing' && item.state !== 'unavailable')
  const hasInstalled = items.some(item => item.state !== 'missing' && item.state !== 'retired' && item.state !== 'unavailable')
  const pendingInstall = hasInstalled ? 'partial' : 'missing'
  const state = error ? 'unavailable' : !row ? 'checking' : items.length === 0 ? 'empty'
    : canUpdate ? 'update' : needsAttention ? 'attention' : canInstall ? pendingInstall : 'installed'

  return { row, items, inspectionError, state, checking, refresh, change, canInstall, canUpdate, hasConflicts, canRemember }
}

type SkillDiscoveryState = 'discovered' | 'disabled' | 'unknown' | 'otherSource' | 'undiscovered'

function discoveredState(installation: SkillInstallation, name: string, discovery: CodingAgentIntegration | undefined): SkillDiscoveryState {
  if (discovery?.state !== 'available') return 'unknown'
  const target = normalize(installation.target_directory + '/' + name + '/SKILL.md')
  const skills = discovery.skills ?? []
  const installed = skills.find(skill => skill.path && normalize(skill.path) === target)
  if (installed) return installed.enabled ? 'discovered' : 'disabled'
  return skills.some(skill => skill.name === name && skill.enabled) ? 'otherSource' : 'undiscovered'
}

function normalize(input: string) {
  const normal = input.replace(/\\/g, '/').replace(/^\/\/\?\/UNC\//i, '//').replace(/^\/\/\?\//, '')
  return /^[a-z]:\//i.test(normal) || normal.startsWith('//') ? normal.toLowerCase() : normal
}
