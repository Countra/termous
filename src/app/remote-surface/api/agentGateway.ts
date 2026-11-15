import { AgentQuery_Kind as Q, AgentContentCommand_Action as C } from '@termous/remote-protocol/agent'
import { RemoteClient, RemoteError } from '#entities/remote-control'
import { decodeAgentAttachment, decodeAgentConversationPage, decodeAgentNavigationPage, decodeAgentNavigationPreview, type AgentWorkspaceGateway } from '#features/agent-runtime'
import { AgentQuery_Direction as Direction } from '@termous/remote-protocol/agent'
import { decodeAgentReadiness, decodeAgentModelPage, decodeAgentModelProviderPage, type AgentSetupGateway } from '#features/agent-setup'
import { RemoteAgentTransport, revision } from './agentTransport.ts'
import { agentSessions } from './agentSessions.ts'
import { agentRuns } from './agentRuns.ts'

export type RemoteAgentSetup = Pick<AgentSetupGateway, 'readiness' | 'modelProviders' | 'models'>

export function createRemoteAgentGateway(client: RemoteClient) {
  const transport = new RemoteAgentTransport(client)
  const gateway: AgentWorkspaceGateway = {
    ...agentSessions(transport), ...agentRuns(transport),
    conversationSupported: client.connection.capabilities?.includes('agent_conversation_folding_v1') === true,
    conversation: (sessionId, options = {}) => transport.query('conversation', Q.CONVERSATION, { id: sessionId, messageId: options.messageId, cursor: options.cursor,
      direction: options.direction === 'after' ? Direction.AFTER : options.direction === 'before' ? Direction.BEFORE : Direction.DEFAULT,
      anchorMessageId: options.anchorMessageId, limit: options.limit ?? 100 }, options.signal).then(value => decodeAgentConversationPage(value, sessionId, options.messageId)),
    messageProcess: (sessionId, messageId, options = {}) => transport.query('message_process', Q.MESSAGE_PROCESS, { id: sessionId, messageId, cursor: options.cursor,
      direction: options.direction === 'after' ? Direction.AFTER : options.direction === 'before' ? Direction.BEFORE : Direction.DEFAULT,
      limit: options.limit ?? 100 }, options.signal).then(value => decodeAgentConversationPage(value, sessionId, messageId, true)),
    navigationSupported: client.connection.capabilities?.includes('agent_navigation_v1') === true,
    timelineSupported: client.connection.capabilities?.includes('agent_navigation_v1') === true,
    navigation: (sessionId, options = {}) => transport.query('navigation', Q.NAVIGATION, { id: sessionId, cursor: options.cursor,
      direction: options.direction === 'after' ? Direction.AFTER : options.direction === 'before' ? Direction.BEFORE : Direction.DEFAULT,
      anchorMessageId: options.anchorMessageId, limit: options.limit ?? 100 }, options.signal).then(value => decodeAgentNavigationPage(value, sessionId)),
    navigationPreview: (sessionId, messageId, signal) => transport.query('navigation_preview', Q.NAVIGATION_PREVIEW, { id: sessionId, messageId }, signal)
      .then(value => decodeAgentNavigationPreview(value, sessionId, messageId)),
    eventsUrl: () => { throw new RemoteError('remote_operation_unsupported') },
    subscribeWorkspace: observer => transport.subscribe(observer),
    updateMcpPolicy: async () => { throw new RemoteError('remote_operation_unsupported') },
    attachment: (id, signal) => transport.query('attachment', Q.ATTACHMENT, { id }, signal).then(decodeAgentAttachment),
    attachmentContent: async (id, signal) => {
      signal?.throwIfAborted()
      const data = await client.agentDownload(id)
      signal?.throwIfAborted()
      return new Blob([new Uint8Array(data)])
    },
    toolImageContent: async () => { throw new RemoteError('remote_operation_unsupported') },
    uploadAttachment: async (sessionId, file, signal, origin) => {
      signal?.throwIfAborted()
      if (file.size > 10 << 20 || !file.size) throw new RemoteError('remote_invalid')
      const mime = file.type || 'text/plain'
      const ref = await client.agentUpload(new Uint8Array(await file.arrayBuffer()), mime)
      signal?.throwIfAborted()
      return transport.write('attachment', { case: 'content', value: { action: C.COMMIT_ATTACHMENT, id: ref.id, sessionId, name: file.name, mimeType: mime,
        origin: origin ? { sourceSessionId: origin.source_session_id, hostName: origin.host_name, capturedAt: origin.captured_at, lineCount: origin.line_count } : undefined } }, signal).then(decodeAgentAttachment)
    },
    deleteAttachment: async (id, expectedRevision, signal) => { await transport.write('empty', { case: 'content', value: { action: C.DELETE_ATTACHMENT, id, expectedRevision: revision(expectedRevision) } }, signal) },
  }
  const setup: RemoteAgentSetup = {
    readiness: signal => transport.query('readiness', Q.STATUS, {}, signal).then(decodeAgentReadiness),
    modelProviders: (cursor, signal) => transport.query('providers', Q.PROVIDERS, { cursor, limit: 100 }, signal).then(decodeAgentModelProviderPage),
    models: (_query, cursor, signal) => transport.query('models', Q.MODELS, { cursor, limit: 100 }, signal).then(decodeAgentModelPage),
  }
  return { gateway, setup, transport }
}
