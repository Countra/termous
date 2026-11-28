import { useCallback } from 'react'
import type { CodingAgentScope } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { codingAgentImageBlob } from '../../../model/imageData'
import { useCodingAgentQueue } from '../../../model/useCodingAgentQueue'
import { CodingAgentQueue } from './CodingAgentQueue'

export function CodingAgentReadOnlyQueue({ api, scope: { source_id, generation }, id, version }: {
  api: CodingAgentGateway; scope: CodingAgentScope; id: string; version: number
}) {
  const queue = useCodingAgentQueue(api, { source_id, generation }, id, true, version)
  const loadImage = useCallback(async (item: string, cursor: string, signal?: AbortSignal) =>
    codingAgentImageBlob(await api.queueImage({ source_id, generation }, id, item, cursor, signal), signal), [api, source_id, generation, id])
  return <CodingAgentQueue queue={queue} disabled pending={false} running={false} permits={() => false}
    loadImage={loadImage} imageVersion={version} />
}
