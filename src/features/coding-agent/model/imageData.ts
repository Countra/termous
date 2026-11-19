export function codingAgentImageBlob(value: { mime: string; data: string }, signal?: AbortSignal) {
  signal?.throwIfAborted()
  return new Blob([Uint8Array.from(atob(value.data), character => character.charCodeAt(0))], { type: value.mime })
}
