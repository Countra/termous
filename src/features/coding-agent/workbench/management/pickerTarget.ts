import { localFilePathStyle } from '#common/coding-agent'
import type { SharedProject } from '#common/coding-workbench'
import type { CodingAgentHostPick } from '../../ui/hostControls'

function directoryKey(path: string) {
  return (localFilePathStyle(path) === 'win32' ? path.replace(/\\/g, '/').toLowerCase() : path).replace(/\/+$/, '')
}

export function hostPickerTarget(request: CodingAgentHostPick, grants: SharedProject[], full: boolean) {
  const directory = request.directory ?? ''
  const sessionId = request.sessionId ?? ''
  const files = request.files === true
  if (full || sessionId) return { files, directory, sessionId, grantId: '' }
  const candidates = grants.filter(g => g.execute && (!request.projectId || request.projectId === g.project_id))
  const path = directoryKey(directory)
  const selected = candidates.filter(g => {
    if (!g.directory || !directory) return false
    const root = directoryKey(g.directory)
    return path === root || path.startsWith(root + '/')
  }).sort((a, b) => b.directory.length - a.directory.length)[0] ?? candidates[0]
  if (!selected) throw new Error('coding_access_denied')
  return { files, directory: directory || selected.directory, sessionId, grantId: selected.grant_id }
}
