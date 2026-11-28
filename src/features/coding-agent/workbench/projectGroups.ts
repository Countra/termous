import type { SharedProject } from '#common/coding-workbench'

export interface ProjectGroup<T extends SharedProject> { id: string; name: string; entries: T[] }

export function groupId(project: SharedProject & { host?: string }) {
  return JSON.stringify([project.host ?? '', project.project_id, project.engine_id, project.source_id])
}

export function groupProjects<T extends SharedProject>(projects: readonly T[]) {
  const groups = new Map<string, ProjectGroup<T>>()
  for (const project of projects) {
    const id = groupId(project)
    const group = groups.get(id)
    if (group) group.entries.push(project)
    else groups.set(id, { id, name: project.name, entries: [project] })
  }
  return [...groups.values()]
}

export function creationTarget<T extends SharedProject>(entries: T[], grant: string) {
  const available = entries.filter(p => p.execute)
  return { available, target: available.find(p => p.grant_id === grant) ?? (available.length === 1 ? available[0] : undefined) }
}
