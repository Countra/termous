// 缺少引擎字段只用于旧版合同兼容；来源是 opaque 标识，不能通过前缀猜测引擎。
export function codingAgentEngineId(scope: { engine_id?: string; source_id?: string }): string { return scope.engine_id ?? 'codex' }
export function validCodingAgentEngineId(value: unknown): value is string { return typeof value === 'string' && value.length <= 64 && /^[a-z]/.test(value) && !/[^a-z0-9_-]/.test(value) }
export function codingAgentSourceKey(scope: { engine_id?: string; source_id: string }): string { return `${codingAgentEngineId(scope)}\0${scope.source_id}` }
