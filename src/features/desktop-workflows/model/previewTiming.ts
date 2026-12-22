export function waitForPreview(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted()
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    function cancel() { clearTimeout(timer); reject(signal?.reason) }
    signal?.addEventListener('abort', cancel, { once: true })
  })
}
