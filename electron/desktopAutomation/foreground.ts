import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import type { AppConfig } from '#common/contracts'
import { fetchCoreRuntimeProbe } from '../coreRuntimeProbe.ts'

const execute = promisify(execFile)

export async function grantWorkflowForeground(config: AppConfig, coreBinary: string): Promise<boolean> {
  if (process.platform !== 'win32') return false
  try {
    const origin = new URL(config.apiBaseUrl)
    if (!['127.0.0.1', '[::1]', 'localhost'].includes(origin.hostname) || !['http:', 'https:'].includes(origin.protocol)) return false
    const runtime = await fetchCoreRuntimeProbe(origin.origin, config.apiToken, 1_200)
    if (!runtime?.pid || runtime.pid >= 0xffffffff) return false
    // 子进程在转交系统许可前还会核对前台窗口归属和 Core 镜像。
    await execute(path.resolve(coreBinary), ['--grant-desktop-foreground', String(runtime.pid)], {
      windowsHide: true, timeout: 2_000, maxBuffer: 4_096,
    })
    return true
  } catch {
    // 无法交接时仍由工作进程执行标准的前台切换并核验结果。
    return false
  }
}
