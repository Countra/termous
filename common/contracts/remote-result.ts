export type RemoteResult<T> = { ok: true; value: T } | { ok: false; code: string; uncertain?: boolean }
