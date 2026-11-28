import type { AgentWorkspaceProps } from '#widgets/agent-workspace'

export type AgentPresentation = NonNullable<AgentWorkspaceProps['presentation']>

export function discardAgentSessionPresentation(presentation: AgentPresentation, sessionId: string) {
  for (const key of Object.keys(presentation.expandedProcesses ?? {})) {
    if (key.startsWith(`${sessionId}:`) || key.startsWith(`archive:${sessionId}:`)) delete presentation.expandedProcesses![key]
  }
  if (presentation.conversations) {
    delete presentation.conversations[sessionId]
    delete presentation.conversations[`archive:${sessionId}`]
  }
}

export function waitForAgentComposition(element: HTMLElement | null) {
  const input = element?.querySelector<HTMLTextAreaElement>('textarea[data-agent-composing="true"]')
  if (!input) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const finish = () => { clearTimeout(timer); input.removeEventListener('compositionend', finish); resolve() }
    const timer = setTimeout(() => { input.removeEventListener('compositionend', finish); reject(new Error('agent_composition_pending')) }, 30000)
    input.addEventListener('compositionend', finish, { once: true })
  })
}
