import type { ChildProcess } from 'node:child_process'
export function stopDevelopmentProcess(child: ChildProcess | undefined, control: {
  current(): ChildProcess | undefined
  exit(): Promise<void>
}, timeoutMs?: number): Promise<void>
