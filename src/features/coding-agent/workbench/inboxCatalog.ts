import type { CatalogSession, InboxCard, InboxProject, InboxSnapshot } from '#common/coding-workbench'
import { groupId, groupProjects } from './projectGroups'

export function inboxGrantKey(host: string, grant: string) {
  return JSON.stringify([host, grant])
}

export function inboxCatalog(snapshot: InboxSnapshot | undefined) {
  const projects = snapshot?.projects ?? []
  const owners = new Map(projects.map(project => [inboxGrantKey(project.host, project.grant_id), project]))
  const cardsByGroup = new Map<string, InboxCard[]>()
  const pending: InboxCard[] = []
  const receipts = new Map<string, InboxProject | null>()

  function indexSession(owner: InboxProject, session: string) {
    const key = JSON.stringify([owner.host, session])
    const previous = receipts.get(key)
    // 旧回执只有主机与会话 ID，跨引擎同名时不能猜测目标项目。
    if (previous === undefined) receipts.set(key, owner)
    else if (previous && groupId(previous) !== groupId(owner)) receipts.set(key, null)
  }
  for (const project of projects) {
    for (const session of project.sessions ?? []) indexSession(project, session.id)
  }
  for (const card of snapshot?.cards ?? []) {
    const owner = owners.get(inboxGrantKey(card.host, card.grant))
    if (!owner || owner.engine_id !== card.engine || owner.source_id !== card.source) continue
    const group = groupId(owner)
    const cards = cardsByGroup.get(group) ?? []
    const permitted = owner.generation === card.generation && (['questions', 'plan'].includes(card.kind) ? owner.execute : owner.approve)
    const visible = permitted ? card : { ...card, decisions: [] }
    cards.push(visible)
    if (visible.status === 'pending') pending.push(visible)
    cardsByGroup.set(group, cards)
    indexSession(owner, card.session)
  }
  return { groups: groupProjects(projects), owners, cardsByGroup, receipts, pending }
}

export function countWorkbenchPending(snapshot?: InboxSnapshot) {
  return inboxCatalog(snapshot).pending.length
}

export function inboxSessions(entries: InboxProject[], cards: InboxCard[]) {
  const indexed = entries.flatMap(entry => entry.sessions ?? []).sort((left, right) =>
    (right.pinned_at ?? 0) - (left.pinned_at ?? 0) || (right.updated_at ?? 0) - (left.updated_at ?? 0) || left.id.localeCompare(right.id))
  const sessions = new Map<string, CatalogSession>()
  for (const session of indexed) if (!sessions.has(session.id)) sessions.set(session.id, session)
  for (const card of cards) {
    if (!sessions.has(card.session)) sessions.set(card.session, { id: card.session, title: card.title || card.session })
  }
  return sessions
}
