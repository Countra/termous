import type { ElementNode } from '#entities/desktop-workflow'
import type { ElementSelector } from '#common/contracts'

export function selectorForControl(node: ElementNode | undefined, previewOnly?: boolean): ElementSelector | undefined {
  if (previewOnly || !node?.role || !node.name && !node.native_id) return undefined
  return { role: node.role, name: node.name, ...(node.native_id ? { native_id: node.native_id } : {}) }
}

export type ControlTreeItem = { key: number; children: ControlTreeItem[] }

export function controlAncestors(nodes: ElementNode[], index: number) {
  const ancestors: number[] = []
  for (let parent = nodes[index]?.parent; parent !== undefined && parent >= 0 && parent < index; parent = nodes[index]?.parent) {
    ancestors.push(parent)
    index = parent
  }
  return ancestors
}

export function buildControlTree(nodes: ElementNode[], filter: string, unnamed: string) {
  const visible = nodes.map(node => !filter ||
    (node.name || unnamed).toLocaleLowerCase().includes(filter) || node.role.toLocaleLowerCase().includes(filter) ||
    Boolean(node.native_id?.toLocaleLowerCase().includes(filter)))
  const matches = visible.reduce((count, match) => count + Number(match), 0)
  const firstMatch = visible.indexOf(true)
  // 协议中的父节点先于子节点，逆序补齐匹配项的祖先。
  for (let index = nodes.length - 1; index >= 0; index--) {
    const { parent } = nodes[index]
    if (visible[index] && parent >= 0 && parent < index) visible[parent] = true
  }
  const roots: ControlTreeItem[] = []
  const items: (ControlTreeItem | undefined)[] = []
  nodes.forEach((node, index) => {
    if (!visible[index]) return
    const item: ControlTreeItem = { key: index, children: [] }
    const branch = items[node.parent]?.children ?? roots
    branch.push(item)
    items[index] = item
  })
  const branches = items.flatMap(item => item?.children.length ? [item.key] : [])
  return { roots, branches, visible, matches, firstMatch }
}
