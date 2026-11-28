import { open } from 'node:fs/promises'
import { isIPv4 } from 'node:net'
import path from 'node:path'
import { codingAgentEngineId, decodeCodingAgentSession, decodeCodingAgentSnapshot } from '#common/coding-agent'
import type { AppConfig, SkillInstallClient, SkillSessionTarget } from '#common/contracts'
import { canonicalBase, checkDirectory, entryStat, SkillInstallFailure } from './installPaths.ts'

export interface SessionSkillLocation {
  directory: string
  client: SkillInstallClient
  recheck: () => Promise<void>
}

const skillLayout = new Map<string, SkillInstallClient>([['codex', 'codex']])

export function createSessionSkillTarget(config: () => Promise<AppConfig>, home: () => string) {
  return async (session: SkillSessionTarget): Promise<SessionSkillLocation> => {
    const client = skillLayout.get(session.engine_id)
    if (!client) throw new SkillInstallFailure('unsupported_engine')
    const local = await config()
    const origin = localCoreOrigin(local.apiBaseUrl)
    const params = new URLSearchParams({ source_id: session.source_id, generation: session.generation })
    const root = '/api/v1/coding-agent'
    async function request(route: string): Promise<unknown> {
      let response: Response
      try {
        response = await fetch(new URL(route, origin), {
          headers: { 'X-Termous-Token': local.apiToken ?? '' }, signal: AbortSignal.timeout(5000), redirect: 'error',
        })
      } catch {
        throw new SkillInstallFailure('target_changed')
      }
      if (!response.ok) throw new SkillInstallFailure('target_changed')
      return response.json()
    }
    async function read() {
      const current = decodeCodingAgentSession(await request(`${root}/sessions/${encodeURIComponent(session.session_id)}?${params}`))
      if (current.id !== session.session_id || current.subagent) throw new SkillInstallFailure('target_changed')
      const cwd = await canonicalBase(current.directory)
      return { cwd, root: await projectSkillRoot(cwd, await canonicalBase(home())) }
    }
    const [first, status] = await Promise.all([read(), request(root)])
    const { connection } = decodeCodingAgentSnapshot(status)
    if (connection.state !== 'connected' || connection.source_id !== session.source_id || connection.generation !== session.generation
      || codingAgentEngineId(connection) !== session.engine_id) throw new SkillInstallFailure('target_changed')
    return { client, directory: first.root, recheck: async () => {
      const latestConfig = await config()
      if (latestConfig.apiBaseUrl !== local.apiBaseUrl || latestConfig.apiToken !== local.apiToken) throw new SkillInstallFailure('target_changed')
      const current = await read()
      if (current.cwd !== first.cwd || current.root !== first.root) throw new SkillInstallFailure('target_changed')
    } }
  }
}

function localCoreOrigin(value: string) {
  const url = URL.parse(value)
  const host = url?.hostname ?? ''
  const loopback = host === 'localhost' || host === '[::1]' || (isIPv4(host) && host.startsWith('127.'))
  if (!url || !loopback || (url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
    throw new SkillInstallFailure('non_local_core')
  }
  return url.origin
}

// 只读会话所在工作树。Git worktree 和子模块的 .git 可以是指向 Git 元数据的文件。
export async function projectSkillRoot(cwd: string, home: string) {
  let root = cwd
  for (let directory = cwd; ; directory = path.dirname(directory)) {
    const marker = path.join(directory, '.git')
    const entry = await entryStat(marker)
    if (entry) {
      if (entry.isDirectory()) await verifyGitDirectory(marker)
      else if (entry.isFile() && entry.size > 0 && entry.size <= 4096) {
        const handle = await open(marker, 'r')
        try {
          const opened = await handle.stat({ bigint: true })
          if (opened.dev !== entry.dev || opened.ino !== entry.ino || opened.size !== entry.size) throw new SkillInstallFailure('target_changed')
          const buffer = Buffer.alloc(Number(opened.size) + 1)
          const { bytesRead } = await handle.read(buffer)
          const pointer = /^gitdir: ([^\r\n\0]+)\r?\n?$/.exec(buffer.subarray(0, bytesRead).toString('utf8'))?.[1]
          if (!pointer || bytesRead !== Number(opened.size)) throw new SkillInstallFailure('invalid_directory')
          await verifyGitDirectory(path.resolve(directory, pointer))
        } finally { await handle.close() }
      } else throw new SkillInstallFailure('unsafe_path')
      root = directory
      break
    }
    if (directory === path.dirname(directory) || path.relative(directory, home) === '') break
  }
  if (path.relative(root, home) === '' || root === path.dirname(root)) throw new SkillInstallFailure('unsafe_path')
  return root
}

async function verifyGitDirectory(directory: string) {
  if (!await checkDirectory(directory) || !(await entryStat(path.join(directory, 'HEAD')))?.isFile()) {
    throw new SkillInstallFailure('invalid_directory')
  }
}
