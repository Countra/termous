const storageKey = 'termous.coding-agent.directory-expanded.v1'
const defaultExpanded = ['pinned', 'other']

function groupNames(values: unknown[]): string[] {
  // 业务目录最多 200 个项目，另有置顶及其他会话两个内置分组。
  return [...new Set(values.slice(0, 202).filter((value): value is string => typeof value === 'string'
    && (value === 'pinned' || value === 'other' || value.startsWith('project:') && value.length > 8 && value.length <= 136 && !value.includes('\0'))))]
}

export function readCodingAgentDirectoryExpanded(): string[] {
  if (typeof window === 'undefined') return defaultExpanded
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return defaultExpanded
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? groupNames(value) : defaultExpanded
  } catch {
    // 缓存损坏或本机存储不可用时沿用初始布局，不影响目录读取。
    return defaultExpanded
  }
}

export function saveCodingAgentDirectoryExpanded(expanded: ReadonlySet<string>) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(groupNames([...expanded])))
  } catch {
    // 折叠是本机展示偏好，写入失败仍保留当前页面的内存状态。
  }
}
