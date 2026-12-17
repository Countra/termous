export interface CodingAgentDiagnostic {
  operation: string
  stage: string
  reason: string
  engine_version?: string
  installation_kind?: string
  rpc_method?: string
  rpc_code?: number
  generation?: string
  operation_ref?: string
}

const identifier = /^[a-z][a-z0-9_-]{0,63}$/
const version = /^[0-9][0-9A-Za-z.+-]{0,63}$/
const method = /^[a-zA-Z][a-zA-Z0-9/_-]{0,95}$/
const generation = /^[a-zA-Z0-9_-]{1,128}$/
const operationRef = /^[0-9a-f]{24}$/

function token(value: unknown, pattern: RegExp) {
  return typeof value === 'string' && pattern.test(value) ? value : undefined
}

// 只投影诊断合同声明的字段，供界面显示及复制。
export function decodeCodingAgentDiagnostic(value: unknown): CodingAgentDiagnostic | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const row = value as Record<string, unknown>
  const operation = token(row.operation, identifier), stage = token(row.stage, identifier), reason = token(row.reason, identifier)
  if (!operation || !stage || !reason) return
  return {
    operation, stage, reason,
    engine_version: token(row.engine_version, version),
    installation_kind: token(row.installation_kind, identifier),
    rpc_method: token(row.rpc_method, method),
    rpc_code: typeof row.rpc_code === 'number' && Number.isSafeInteger(row.rpc_code) ? row.rpc_code : undefined,
    generation: token(row.generation, generation),
    operation_ref: token(row.operation_ref, operationRef),
  }
}
