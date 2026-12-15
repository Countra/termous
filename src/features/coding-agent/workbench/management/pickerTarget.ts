import type { SharedProject } from '#common/coding-workbench'
import type { CodingAgentHostPick } from '../../ui/hostControls'
import { directoryKey } from '../../model/sessionDirectories'

export function hostPickerTarget(request: CodingAgentHostPick, grants: SharedProject[], full: boolean) {
  const directory = request.directory ?? ''
  const sessionId = request.sessionId ?? ''
  const files = request.files === true
  if (full || sessionId) return { files, directory, sessionId, grantId: '' }
  const candidates = grants.filter(g => g.execute && (!request.projectId || request.projectId === g.project_id))
  const path = directoryKey(directory)
  const matched = candidates.filter(g => {
    if (!g.directory || !directory) return false
    const root = directoryKey(g.directory)
    return path === root || path.startsWith(root + '/')
  }).sort((a, b) => b.directory.length - a.directory.length)[0]
  const selected = matched ?? candidates[0]
  if (!selected) throw new Error('coding_access_denied')
  // 输入尚未匹配授权目录时，从项目根目录开始浏览，取消选择不改写输入。
  return { files, directory: matched ? directory : selected.directory, sessionId, grantId: selected.grant_id }
}
