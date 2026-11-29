import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)

async function verifyInElectron() {
  const { app, BrowserWindow } = require('electron')
  const output = process.argv.at(-1)
  const profile = path.join(output, 'profile')
  await mkdir(profile)
  app.setPath('userData', profile)
  await app.whenReady()
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false },
  })
  try {
    win.webContents.setAudioMuted(true)
    await win.loadFile(path.join(output, 'index.html'))
    const code = await readFile(path.join(output, 'receiver.js'))
    const url = 'data:text/javascript;base64,' + code.toString('base64')
    const result = await win.webContents.executeJavaScript(
      `import(${JSON.stringify(url)}).then(module => module.verifyAudio())`, true,
    )
    console.log('Electron Opus 播放与画面、控制回归通过', result)
  } finally {
    win.destroy()
  }
  app.quit()
}

async function run() {
  const { build } = await import('vite')
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const parent = path.resolve(tmpdir())
  const output = await mkdtemp(path.join(parent, 'termous-desktop-audio-'))
  try {
    await build({
      root, configFile: false, logLevel: 'warn',
      build: {
        lib: { entry: path.join(root, 'scripts/remote/desktop-audio-renderer.ts'), formats: ['es'], fileName: () => 'receiver.js' },
        outDir: output, emptyOutDir: false, minify: false, target: 'es2022',
      },
    })
    await writeFile(path.join(output, 'index.html'), '<!doctype html><title>Termous audio test</title>')
    const child = spawn(require('electron'), [fileURLToPath(import.meta.url), output], {
      stdio: 'inherit', windowsHide: true,
    })
    const timer = setTimeout(() => {
      console.error('Electron 音频验收超时')
      child.kill()
    }, 35000)
    try {
      const [code] = await once(child, 'close')
      process.exitCode = code ?? 1
    } finally {
      clearTimeout(timer)
    }
  } finally {
    if (path.dirname(output) === parent && path.basename(output).startsWith('termous-desktop-audio-')) {
      await rm(output, { recursive: true, force: true, maxRetries: 4 })
    }
  }
}

void (process.versions.electron ? verifyInElectron() : run()).catch(error => {
  console.error(error.message)
  if (process.versions.electron) require('electron').app.exit(1)
  else process.exitCode = 1
})
