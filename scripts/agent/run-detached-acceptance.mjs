import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { build } from 'vite'
import react from '@vitejs/plugin-react'

const root = fileURLToPath(new URL('../../', import.meta.url))
const output = path.resolve(root, '../TEMP/detached-windows')
const production = process.argv.includes('--production')
const workflow = process.argv.includes('--workflow')
const input = process.argv.includes('--input')
const navigation = process.argv.includes('--navigation')
if (navigation && (input || workflow || production)) throw new Error('导航验收独立使用 --navigation')
if (input && (workflow || production)) throw new Error('输入验收独立使用 --input；通过 TERMOUS_INPUT_URL 选择待测 renderer 服务')
const acceptance = navigation ? 'navigation-acceptance.mjs' : workflow ? 'workflow-acceptance.mjs' : input ? 'input-acceptance.mjs' : 'acceptance.mjs'
const preview = workflow ? 'scripts/desktop/workflow-window-preview.html' : 'scripts/agent/detached-preview.html'
await mkdir(output, { recursive: true })
for (const [entry, filename, format] of [
  [navigation ? 'scripts/agent/detached-navigation-acceptance.ts' : workflow ? 'scripts/desktop/workflow-window-acceptance.ts' : input ? 'scripts/agent/detached-input-acceptance.ts' : 'scripts/agent/detached-acceptance.ts', acceptance, 'es'],
  ['electron/detached-preload.ts', 'detached-preload.cjs', 'cjs'],
  ['scripts/agent/detached-host-preload.ts', 'host-preload.cjs', 'cjs'],
]) {
  await build({ configFile: false, root, cacheDir: path.resolve(root, '../TEMP/vite'), logLevel: 'warn', ssr: { noExternal: true, external: ['electron'] },
    build: { ssr: path.join(root, entry), outDir: output, emptyOutDir: false, target: 'node24', minify: false,
      rolldownOptions: { external: ['electron'], output: { format, entryFileNames: filename, codeSplitting: false } } } })
}
if (production) {
  await build({ configFile: false, root, base: './', plugins: [react()], cacheDir: path.resolve(root, '../TEMP/vite'), logLevel: 'warn',
    build: { outDir: path.join(output, workflow ? 'workflow-fixture' : 'fixture'), emptyOutDir: true,
      rolldownOptions: { input: path.join(root, preview) } } })
}
const require = createRequire(import.meta.url)
// 截图合成器在部分 Windows 环境不可用时，可显式改用软件渲染，不改变产品配置。
const child = spawn(require('electron'), [path.join(output, acceptance), output, ...(production ? ['--production'] : []),
  ...(process.argv.includes('--disable-gpu') ? ['--disable-gpu'] : [])], { cwd: root, stdio: 'inherit', windowsHide: true })
const timeout = setTimeout(() => { console.error('独立窗口验收超时'); child.kill() }, 180000)
child.on('error', error => { clearTimeout(timeout); console.error(error); process.exitCode = 1 })
child.on('exit', code => { clearTimeout(timeout); process.exitCode = code ?? 1 })
