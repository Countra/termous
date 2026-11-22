import { useLayoutEffect, useMemo, useRef } from 'react'
import type { CodingAgentItem } from '#common/coding-agent'
import { codingAgentTimelineBlocks, codingAgentResponseParts } from '../../model/timeline'

const identity = (item: CodingAgentItem) => JSON.stringify([item.turn_id, item.id])

export function useTimelineGroups(items: CodingAgentItem[] | undefined, showReasoning: boolean) {
  const committed = useRef<{ blocks: Set<string>; segments: Set<string> }>(undefined)
  const groups = useMemo(() => {
    const keys = { blocks: new Set<string>(), segments: new Set<string>() }
    // 前插旧页或追加实时项时，沿用组内原有消息作为标识，使展开的节点和焦点留在原处。
    function representative(members: CodingAgentItem[], level: keyof typeof keys) {
      const previous = committed.current?.[level]
      const member = previous && members.find(item => previous.has(identity(item))) || members[0]
      keys[level].add(identity(member))
      return member
    }
    const blocks = codingAgentTimelineBlocks(items ?? [])
    const rows = blocks.map(block => {
      block.key = identity(representative(block.items, 'blocks'))
      const segments = block.kind === 'response' ? codingAgentResponseParts(block.items, showReasoning) : []
      for (const segment of segments) segment.key = representative(segment.items, 'segments').id
      return { block, segments }
    })
    return { blocks, rows, keys }
  }, [items, showReasoning])
  useLayoutEffect(() => { committed.current = groups.keys }, [groups])
  return groups
}
