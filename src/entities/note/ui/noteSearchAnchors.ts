type SourcePosition = {
  start: { offset?: number }
  end: { offset?: number }
}

type TreeNode = {
  type: string
  tagName?: string
  position?: SourcePosition
  properties?: Record<string, unknown>
  children?: TreeNode[]
}

const searchable = /^(p|li|th|td|h[1-6]|pre)$/

export function searchBlockAttributes(node?: {position?: SourcePosition}) {
  const start = node?.position?.start.offset
  const end = node?.position?.end.offset
  return { 'data-note-search-start': start, 'data-note-search-end': end }
}

export function noteSearchAnchors() {
  return (root: TreeNode) => {
    function visit(node: TreeNode) {
      if (node.type === 'element' && node.tagName && searchable.test(node.tagName)) {
        node.properties = {...node.properties, ...searchBlockAttributes(node)}
      }
      node.children?.forEach(visit)
    }
    visit(root)
  }
}
