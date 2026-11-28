import { decodeCodingAgentInstallations } from './decode.ts'
import { decodeCodingAgentIntegration, type CodingAgentIntegration } from './integrations.ts'
import type { CodingAgentInstallation, CodingAgentScope } from './types.ts'

export type CodexMcpSelection = { engine_id: string } & (
  { installation_id: string } | (CodingAgentScope & { session_id: string })
)

export type CodexMcpTarget = CodingAgentInstallation & { connected: boolean }

export interface CodexMcpClient {
  id: string
  name: string
  enabled: boolean
  editable: boolean
  revision: number
  scopes: string[]
  approval_bypass: boolean
}

const sources = ['user', 'project', 'profile', 'managed'] as const
export interface CodexMcpEntry {
  name: string
  source: typeof sources[number]
  source_path?: string
  enabled: boolean
  writable: boolean
  reusable_credential: boolean
  client?: CodexMcpClient
  session?: CodingAgentIntegration
}

export interface CodexMcpConfiguration {
  target_id: string
  path: string
  version: string
  default_name: string
  entries: CodexMcpEntry[]
}

export type CodexMcpCommand = { name: string } & (
  | { action: 'apply_configuration'; token?: string; client_id?: string; expected_client_revision?: number }
  | { action: 'set_enabled'; enabled: boolean }
  | { action: 'remove' }
  | { action: 'update_permissions'; client_id: string; expected_client_revision: number; scopes: string[]; approval_bypass: boolean }
)

export type CodexMcpAction = CodexMcpSelection & CodexMcpCommand & {
  target_id: string
  expected_config_version: string
}

const outcomes = ['applied', 'pending_verification', 'reconnect_required', 'overridden', 'uncertain'] as const
export interface CodexMcpReceipt {
  state: typeof outcomes[number]
  source_id?: string
  configuration?: CodexMcpConfiguration
  session?: CodingAgentIntegration
}

function invalid(): never { throw new Error('CODING_AGENT_MCP_CONTRACT_INVALID') }

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}

function text(value: unknown, max = 256): string {
  return typeof value === 'string' && value.length > 0 && value.length <= max ? value : invalid()
}

function boolean(value: unknown): boolean {
  return typeof value === 'boolean' ? value : invalid()
}

export function decodeCodexMcpTargets(value: unknown): CodexMcpTarget[] {
  const installations = decodeCodingAgentInstallations(value)
  return (value as unknown[]).map((entry, index) => ({ ...installations[index], connected: boolean(record(entry).connected) }))
}

export function decodeCodexMcpConfiguration(value: unknown): CodexMcpConfiguration {
  const data = record(value)
  if (!Array.isArray(data.entries) || data.entries.length > 10000) return invalid()
  return {
    target_id: text(data.target_id),
    path: text(data.path, 32768),
    version: text(data.version),
    default_name: text(data.default_name),
    entries: data.entries.map(value => {
      const entry = record(value)
      return {
        name: text(entry.name),
        source: sources.find(source => source === entry.source) ?? invalid(),
        source_path: entry.source_path === undefined ? undefined : text(entry.source_path, 32768),
        enabled: boolean(entry.enabled),
        writable: boolean(entry.writable),
        reusable_credential: boolean(entry.reusable_credential),
        client: entry.client === undefined ? undefined : decodeClient(entry.client),
        session: entry.session === undefined ? undefined : decodeCodingAgentIntegration(entry.session),
      }
    }),
  }
}

function decodeClient(value: unknown): CodexMcpClient {
  const data = record(value)
  if (!Number.isSafeInteger(data.revision) || Number(data.revision) < 1 || !Array.isArray(data.scopes) || data.scopes.length > 256) return invalid()
  return {
    id: text(data.id),
    name: text(data.name),
    enabled: boolean(data.enabled),
    editable: boolean(data.editable),
    revision: Number(data.revision),
    scopes: data.scopes.map(scope => text(scope)),
    approval_bypass: boolean(data.approval_bypass),
  }
}

export function decodeCodexMcpReceipt(value: unknown): CodexMcpReceipt {
  const data = record(value)
  return {
    state: outcomes.find(state => state === data.state) ?? invalid(),
    source_id: data.source_id === undefined ? undefined : text(data.source_id),
    configuration: data.configuration === undefined ? undefined : decodeCodexMcpConfiguration(data.configuration),
    session: data.session === undefined ? undefined : decodeCodingAgentIntegration(data.session),
  }
}
