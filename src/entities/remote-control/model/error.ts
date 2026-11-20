export class RemoteError extends Error {
  constructor(readonly code: string, readonly uncertain = false) { super(code) }
}
