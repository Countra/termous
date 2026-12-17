import type { CodingAgentAction, CodingAgentDocument, CodingAgentCatalogEntry, CodingAgentCommand, CodingAgentEvent, CodingAgentHistoryPage, CodingAgentInstallation, CodingAgentModel, CodingAgentOperation, CodingAgentQueuePage, CodingAgentResource, CodingAgentResult, CodingAgentScope, CodingAgentSession, CodingAgentSessionPage, CodingAgentSettings, CodingAgentSnapshot, CodingAgentSettingsContext, CodingAgentSettingsPatch } from '#common/coding-agent'

import type { CodexMcpGateway } from './mcpGateway'

export interface CodingAgentGateway extends Partial<CodexMcpGateway> {
  integration?(scope: CodingAgentScope, session: string, kind: 'mcp' | 'skills', reload: boolean, signal?: AbortSignal): Promise<import('#common/coding-agent').CodingAgentIntegration>
  subagents?(scope: CodingAgentScope, root: string, cursor?: string, signal?: AbortSignal): Promise<import('#common/coding-agent').CodingAgentSubagentPage>
  fileDiff?(scope: CodingAgentScope, session: string, turn: string, item: string, index: number, signal?: AbortSignal): Promise<import('#common/coding-agent').CodingAgentFileDiff>
  snapshot(signal?: AbortSignal): Promise<CodingAgentSnapshot>
  discover(executable: string, signal?: AbortSignal): Promise<CodingAgentInstallation[]>
  connect(installationId: string, executable: string): Promise<CodingAgentSnapshot>
  disconnect(scope: CodingAgentScope): Promise<void>
  subscribe(onEvent: (event: CodingAgentEvent) => void, onError: (error: Error) => void): () => void
  watchSession?(scope: CodingAgentScope, id: string): () => void
  sessions(scope: CodingAgentScope, query: { cursor?: string; search?: string; archived?: boolean; directory?: string }, signal?: AbortSignal): Promise<CodingAgentSessionPage>
  session(scope: CodingAgentScope, id: string, signal?: AbortSignal): Promise<CodingAgentSession>
  history(scope: CodingAgentScope, id: string, cursor?: string, signal?: AbortSignal): Promise<CodingAgentHistoryPage>
  image(scope: CodingAgentScope, session: string, turn: string, item: string, index: number, signal?: AbortSignal): Promise<{ mime: string; data: string }>
  latestPlan?(scope: CodingAgentScope, session: string, signal?: AbortSignal): Promise<CodingAgentDocument | null>
  models(scope: CodingAgentScope, signal?: AbortSignal, sessionId?: string): Promise<CodingAgentModel[]>
  catalog(scope: CodingAgentScope, kind: 'skills' | 'mcp', value: string, signal?: AbortSignal, sessionId?: string): Promise<CodingAgentCatalogEntry[]>
  queue(scope: CodingAgentScope, id: string, cursor?: string, signal?: AbortSignal): Promise<CodingAgentQueuePage>
  queueImage(scope: CodingAgentScope, session: string, item: string, cursor: string, signal?: AbortSignal): Promise<{ mime: string; data: string }>
  command(action: CodingAgentAction, sessionId: string, command: CodingAgentCommand): Promise<CodingAgentResult>
  answer(scope: CodingAgentScope, id: string, decision: string, answers: Record<string, string[]>, sessionId?: string, turnId?: string): Promise<void>
  operation(scope: CodingAgentScope, id: string): Promise<CodingAgentOperation>
  settingsContext(scope: CodingAgentScope, directory: string, signal?: AbortSignal): Promise<CodingAgentSettingsContext>
  settings(): Promise<{ revision: number; value: CodingAgentSettings }>
  saveSettings(revision: number, settings: CodingAgentSettingsPatch): Promise<{ revision: number; value: CodingAgentSettings }>
  discardUpload?(scope: CodingAgentScope, id: string, sessionId: string): Promise<void>
  upload(scope: CodingAgentScope, file: File, sessionId?: string, signal?: AbortSignal): Promise<CodingAgentResource>
}
