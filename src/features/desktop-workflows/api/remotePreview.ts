import type { PreviewStepInput, PreviewStepResult } from '#entities/desktop-workflow'
import { RemoteError } from '#entities/remote-control'

type Response = PreviewStepResult | { state: 'processing' }

function wait(signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted()
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel)
      resolve()
    }, 1000)
    function cancel() { clearTimeout(timer); reject(signal?.reason) }
    signal?.addEventListener('abort', cancel, { once: true })
  })
}

export async function remotePreviewStep(
  call: (action: string, input: object, signal?: AbortSignal, operationId?: string) => Promise<Response>,
  id: string, input: PreviewStepInput, signal?: AbortSignal,
): Promise<PreviewStepResult> {
  const deadline = Date.now() + 145000
  const client_request_id = input.client_request_id
  let result: Response
  try {
    result = await call('executePreviewStep', { id, input }, signal, client_request_id)
  } catch (error) {
    if (!(error instanceof RemoteError && error.uncertain)) throw error
    result = { state: 'processing' }
  }
  // 只检查原始动作。回执失效、连接中断或超时均不能证明该动作没有执行。
  while (result.state === 'processing') {
    if (Date.now() >= deadline) return { state: 'uncertain' }
    await wait(signal)
    try {
      result = await call('previewReceipt', { id, input: { client_request_id } }, signal)
    } catch {
      signal?.throwIfAborted()
      return { state: 'uncertain' }
    }
  }
  return result
}
