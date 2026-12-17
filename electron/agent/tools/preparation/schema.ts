import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { BuiltinToolAdapter } from '../../contracts/toolCapabilities.ts'
import { toolProperties } from './contracts.ts'
import { isRecord } from '../../contracts/validation.ts'

const hidden = new Set(['client_request_id', 'grant_id', 'takeover', 'connection_generation', 'expected_connection_generation', 'source_connection_generation', 'target_connection_generation', 'route_tokens', 'impact_token'])

export function builtinSchema(tool: AgentTool, adapter: BuiltinToolAdapter, allowSSHEnvironmentRef = false): AgentTool['parameters'] {
  const properties = { ...toolProperties(tool) }
  const managed = new Set(adapter.managed)
  const raw: unknown = tool.parameters
  const required = isRecord(raw) && Array.isArray(raw.required) ? raw.required : []
  if (adapter.adapter === 'desktop_execution') {
    return { ...tool.parameters, properties: {
      execution_id: { type: 'string', minLength: 1, maxLength: 128 },
      tool_call_id: { type: 'string', minLength: 1, maxLength: 256, description: 'The original execute tool call ID. Query or cancel that batch only; this does not restore input authority.' },
    }, required: [], oneOf: [{ required: ['execution_id'] }, { required: ['tool_call_id'] }] }
  }
  if (adapter.adapter === 'operation') return { type: 'object', additionalProperties: false, properties: {
    tool_call_id: { type: 'string', minLength: 1, maxLength: 256, description: 'The original tool call ID for input, window management or a semantic control action.' },
  }, required: ['tool_call_id'] }
  for (const field of managed) if (hidden.has(field)) delete properties[field]
  if (allowSSHEnvironmentRef) properties.environment_ref = {
    type: 'string', minLength: 1, maxLength: 32,
    description: 'Short reference from presets.list or contexts.create in this run. Single SSH target only. Omit to keep the default. Do not combine with context_id, target_contexts or interactive mode.',
  }
  if (managed.has('items[].expected_updated_at') && isRecord(properties.items) && isRecord(properties.items.items)) {
    const item = properties.items.items
    properties.items = { ...properties.items, items: { ...item, required: Array.isArray(item.required) ? item.required.filter((v) => v !== 'expected_updated_at') : [] } }
  }
  return { ...tool.parameters, properties, required: [
    ...required.filter((field) => !managed.has(String(field))),
  ] }
}
