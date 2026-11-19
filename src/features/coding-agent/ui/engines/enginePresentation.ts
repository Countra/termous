import type { ComponentType } from 'react'
import { CodeXml } from 'lucide-react'
import { CodexMark } from '../primitives/CodexMark'

interface EnginePresentation {
  id: string
  name: string
  Icon: ComponentType<{ size?: number }>
}

const codingAgentEngines: readonly EnginePresentation[] = [
  { id: 'codex', name: 'Codex', Icon: CodexMark },
]

export function codingAgentEnginePresentation(id: string): EnginePresentation {
  return codingAgentEngines.find(engine => engine.id === id) ?? { id, name: id, Icon: CodeXml }
}
