import { BrainCircuit, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AgentImageCatalog } from '../model/agentImageResources.ts'
import type { AgentImageLoader, AgentWorkspaceMessagePart } from '../model/types.ts'
import { AgentMarkdown } from './AgentMarkdown.tsx'
import { AgentToolTimeline } from './AgentToolTimeline.tsx'
import { AgentProgressActivity } from './AgentProgressActivity.tsx'
import { AgentCompactionActivity } from './AgentCompactionActivity.tsx'
import { AgentRetryActivity } from './AgentRetryActivity.tsx'
import { AgentResponseFailure } from './AgentMessageFailure.tsx'
import { AgentVirtualPart } from './AgentVirtualPart.tsx'
import styles from './AgentConversation.module.scss'

export interface AgentMessagePartsProps {
  parts: AgentWorkspaceMessagePart[]
  images?: AgentImageCatalog
  onLoadToolImage?: AgentImageLoader
  onLoadFileReview?: import('#shared/file-review').FileHistoryLoader
}

export function AgentMessageParts({ parts, images, onLoadToolImage, onLoadFileReview }: AgentMessagePartsProps) {
  const { t } = useTranslation()
  return <>{parts.map(part => <AgentVirtualPart key={part.id} id={part.id}>{(() => {
    if (part.kind === 'text') return <AgentMarkdown images={images} onLoadToolImage={onLoadToolImage}>{part.text}</AgentMarkdown>
    if (part.kind === 'tool') return <AgentToolTimeline tool={part} onLoadToolImage={onLoadToolImage} onLoadFileReview={onLoadFileReview} />
    if (part.kind === 'progress') return <AgentProgressActivity activity={part.activity} />
    if (part.kind === 'compaction') return <AgentCompactionActivity activity={part.activity} />
    if (part.kind === 'response_failure') return <AgentResponseFailure failure={part.failure} />
    if (part.kind === 'retry') return <AgentRetryActivity activity={part.activity} hideError={part.activity.purpose === 'response' && parts.some(candidate => candidate.kind === 'response_failure' && candidate.failure.error_message === part.activity.error_message)} />
    if (!part.text.trim()) return null
    return <details className={styles.reasoning} open={part.streaming || undefined}>
      <summary><ChevronRight className={styles['reasoning-chevron']} size={13} aria-hidden="true" /><BrainCircuit size={14} aria-hidden="true" />{t(part.streaming ? 'agent.reasoning.running' : 'agent.reasoning.completed')}</summary>
      <div>{part.text}</div>
    </details>
  })()}</AgentVirtualPart>)}</>
}
