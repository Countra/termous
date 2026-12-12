import { supportsSessionTool, type Session } from '#entities/session'

export interface SessionInventoryRequestIdentity {
  sessionId: string
  revision: number
}

export function getSessionInventoryVisibleScope(
  session: Session | null,
  activeTab: string,
  collapsed: boolean,
): string {
  if (
    collapsed ||
    (activeTab !== 'system' && activeTab !== 'monitor') ||
    !session ||
    session.kind !== 'ssh' ||
    session.status !== 'connected'
  ) {
    return ''
  }
  return session.id
}

export function getAutomaticSessionInventoryDemand(
  session: Session | null,
  activeTab: string,
  collapsed: boolean,
): string {
  const sessionId = getSessionInventoryVisibleScope(session, activeTab, collapsed)
  if (!sessionId || (session?.inventory_status ?? 'idle') !== 'idle' ||
      !supportsSessionTool(session?.ssh_runtime, 'inventory')) {
    return ''
  }
  return sessionId
}

export function canRetrySessionInventory(session: Session | null): boolean {
  return Boolean(
    session &&
      session.kind === 'ssh' &&
      session.status === 'connected' &&
      (session.inventory_status === 'failed' || session.ssh_runtime?.status === 'unknown'),
  )
}

export function canRefreshSessionInventory(session: Session | null): boolean {
  return session?.kind === 'ssh' && session.status === 'connected' && session.inventory_status === 'ready' &&
    supportsSessionTool(session.ssh_runtime, 'inventory')
}

export function isSessionInventoryRequestCurrent(
  request: SessionInventoryRequestIdentity,
  current: SessionInventoryRequestIdentity | null,
  visibleSessionId: string,
  aborted: boolean,
): boolean {
  return Boolean(
    !aborted &&
      current &&
      request.sessionId === current.sessionId &&
      request.revision === current.revision &&
      request.sessionId === visibleSessionId,
  )
}
