import { mkdir, mkdtemp } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { buildOutputPaths } from '../build/output-paths.mjs'
import { checkPreloadBundles } from '../ci/check-preload-bundles.mjs'
import { sanitizedWorkerEnvironment } from '../../electron/agent/host/workerEnvironment.ts'

const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL('../../', import.meta.url))
const outputs = buildOutputPaths(root)
const args = new Set(process.argv.slice(2))
const nativeClipboard = args.delete('--native-clipboard')
const noSandbox = process.platform === 'linux' && args.delete('--no-os-sandbox')
if (args.size) throw new Error('preload 验收仅支持 --native-clipboard 和 Linux 显式 --no-os-sandbox')
await checkPreloadBundles(outputs.electron)
await mkdir(outputs.verification, { recursive: true })
const output = await mkdtemp(path.join(outputs.verification, 'preloads-'))
// 仅打包测试宿主；所有被验收 preload 直接读取正式构建产物。
await build({ configFile: false, root, logLevel: 'warn', ssr: { noExternal: true, external: ['electron'] }, build: {
  ssr: path.join(root, 'scripts/preloads/electron-acceptance.mjs'), outDir: output, emptyOutDir: false, target: 'node24', minify: false,
  rolldownOptions: { external: ['electron'], output: { format: 'es', entryFileNames: 'acceptance.mjs', codeSplitting: false } },
} })
const environment = sanitizedWorkerEnvironment(process.env)
environment.TERMOUS_PRELOAD_ACCEPTANCE_DIR = outputs.electron
environment.TERMOUS_PRELOAD_NATIVE_CLIPBOARD = nativeClipboard ? '1' : '0'
environment.XDG_CACHE_HOME = path.join(output, 'cache')
await mkdir(environment.XDG_CACHE_HOME)
for (const name of ['DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS']) {
  if (process.env[name]) environment[name] = process.env[name]
}
const switches = noSandbox ? ['--no-sandbox'] : []
if (switches.length) console.log('本次仅验收沙箱 preload 的 JavaScript 与 IPC；不代表 OS sandbox 验收通过。')
const child = spawn(require('electron'), [...switches, path.join(output, 'acceptance.mjs')], {
  cwd: root, env: environment, stdio: 'inherit', windowsHide: true,
})
let timedOut = false
const timeout = setTimeout(() => { timedOut = true; console.error('正式 preload 验收超时'); child.kill() }, 60_000)
child.once('error', error => { clearTimeout(timeout); console.error(error); process.exitCode = 1 })
child.once('exit', code => { clearTimeout(timeout); process.exitCode = timedOut ? 1 : code ?? 1 })
