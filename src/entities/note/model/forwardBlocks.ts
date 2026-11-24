import {unified} from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import type {Code} from 'mdast'
import {isForwardMode, type ForwardMode} from '#entities/forward'

export const noteForwardLanguage = 'termous-forward'
const trimBlock = (value: string) => value.replace(/\r\n/g, '\n').replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '')
const parser = unified().use(remarkParse).use(remarkGfm)

export interface NoteForwardSpec {
  version: 1
  mode: ForwardMode
  name: string
  ssh_profile_id: string
  bind_host: string
  bind_port: number
  target_host?: string
  target_port?: number
}

export function parseNoteMarkdown(body: string) {
  return parser.parse(body)
}

export function parseForwardSpec(payload: string): NoteForwardSpec | undefined {
  if (new TextEncoder().encode(payload).length > 4096) return
  try {
    const value: unknown = JSON.parse(payload)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return
    const {version, mode, name, ssh_profile_id, bind_host, bind_port, target_host, target_port} = value as Partial<NoteForwardSpec>
    if (version !== 1 || typeof ssh_profile_id !== 'string' || !ssh_profile_id ||
        !isForwardMode(mode) || !validPort(bind_port)) return
    if (mode !== 'dynamic' && (!target_host || !validPort(target_port))) return
    for (const field of [name, bind_host, target_host]) {
      if (field !== undefined && typeof field !== 'string') return
    }
    return {version, mode, name: name ?? '', ssh_profile_id, bind_host: bind_host || '127.0.0.1',
      bind_port, target_host, target_port}
  } catch {
    return
  }
}

function validPort(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value >= 1 && value <= 65535
}

export function forwardBlock(body: string, node: Code) {
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  if (start === undefined || end === undefined || node.lang !== noteForwardLanguage || node.meta) return
  const lines = body.slice(start, end).split(/\r?\n/)
  const marker = /^ {0,3}(`{3,}|~{3,})[ \t]*termous-forward[ \t]*$/.exec(lines[0] ?? '')?.[1]
  const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines[lines.length - 1] ?? '')?.[1]
  if (!marker || !close || marker[0] !== close[0] || close.length < marker.length || lines.length < 3) return
  const payload = trimBlock(node.value)
  const spec = parseForwardSpec(payload)
  if (spec) return {offset: start, spec, payload}
}

export type NoteForwardBlock = NonNullable<ReturnType<typeof forwardBlock>>

export async function forwardBlockDigest(payload: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(trimBlock(payload)))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function serializeForwardBlock(spec: NoteForwardSpec) {
  return '```termous-forward\n' + JSON.stringify(spec, null, 2) + '\n```'
}

export function formatNoteForwardEndpoint(host: string, port: number) {
  const address = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
  return `${address}:${port}`
}
