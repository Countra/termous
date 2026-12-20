import type { PreviewCommand, PreviewStepResult } from '#entities/desktop-workflow'
import { RemoteError } from '#entities/remote-control'
import { waitForPreview } from '../model/previewTiming'

type Response = PreviewStepResult | { state: 'processing' }

export async function remotePreviewStep(
  call: (action: string, input: object, signal?: AbortSignal, operationId?: string) => Promise<Response>,
  id: string, input: PreviewCommand, signal?: AbortSignal, interactive = false,
): Promise<PreviewStepResult> {
  const deadline = Date.now() + 145000
  const client_request_id = input.client_request_id
  let result: Response
  try {
    if (!interactive && ('release' in input || input.confirmation)) throw new RemoteError('desktop_capability_unsupported')
    result = await call('executePreviewStep', { id, input: interactive ? { ...input, interactive: true } : input }, signal, client_request_id)
  } catch (error) {
    if (!(error instanceof RemoteError && error.uncertain)) throw error
    result = { state: 'processing' }
  }
  // 只检查原始动作。回执失效、连接中断或超时均不能证明该动作没有执行。
  while (result.state === 'processing') {
    if (Date.now() >= deadline) return { state: 'uncertain' }
    await waitForPreview(1000, signal)
    try {
      result = await call('previewReceipt', { id, input: { client_request_id } }, signal)
    } catch {
      signal?.throwIfAborted()
      return { state: 'uncertain' }
    }
  }
  return result
}
