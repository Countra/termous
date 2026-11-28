import { BookOpen, Brain, Files, FilePenLine, Image, Plug, Search, Terminal, Wrench } from 'lucide-react'
import type { CodingAgentItem } from '#common/coding-agent'

export const activityIcons = { command: Terminal, edit: FilePenLine, read: BookOpen, listFiles: Files, search: Search, skill: BookOpen, mcp: Plug, image: Image, reasoning: Brain, tool: Wrench }
export function activitySubject(item: CodingAgentItem) {
  return item.subject || item.files?.map(file => file.path).join(', ') || item.title
}

export function activityKind(item: CodingAgentItem): keyof typeof activityIcons {
  switch (item.kind) {
    case 'commandExecution': switch (item.activity) { case 'read': case 'listFiles': case 'search': case 'skill': return item.activity; default: return 'command' }
    case 'fileChange': return 'edit'
    case 'mcpToolCall': return 'mcp'
    case 'imageView': case 'imageGeneration': return 'image'
    case 'reasoning': return 'reasoning'
    default: return 'tool'
  }
}
