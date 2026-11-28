import { defineConfig } from 'vite'
import path from 'node:path'
import electron, { startup, type ElectronOptions } from 'vite-plugin-electron'
import electronRenderer from 'vite-plugin-electron-renderer'
import react from '@vitejs/plugin-react'
import { prepareDevelopmentShell } from './scripts/desktop-development/prepare.mjs'
import { createDevelopmentStarter } from './scripts/desktop-development/start.mjs'
import { stopDevelopmentProcess } from './scripts/desktop-development/restart.mjs'
import { sandboxPreloadEntries } from './scripts/build/preload-entries.mjs'
import { developmentBranding } from './scripts/desktop-development/branding.mjs'
import type { ChildProcess } from 'node:child_process'
import { buildOutputPaths } from './scripts/build/output-paths.mjs'

const electronMainEntry = process.env.TERMOUS_BUILD_UPDATE_SIMULATION === '1'
  ? 'electron/updateSimulationMain.ts'
  : {
      main: 'electron/main.ts',
      'agent-worker': 'electron/agent/worker/worker.ts',
      'agent-integrations': 'electron/agent/integrations/host/entry.ts',
      'terminal-completion-worker': 'electron/terminalCompletion/worker.ts',
    }

// https://vite.dev/config/
export default defineConfig(({ command }) => {
  const outputs = buildOutputPaths(import.meta.dirname, command === 'build' ? process.env : {})
  const child = () => (process as NodeJS.Process & { electronApp?: ChildProcess }).electronApp
  const development = createDevelopmentStarter({
    prepare: prepareDevelopmentShell,
    child,
    stop: active => stopDevelopmentProcess(active, { current: child, exit: () => startup.exit() }),
    cwd: import.meta.dirname,
    report: error => console.error('Termous Dev 启动或重载失败：', error),
  })
  return {
  ...(!outputs.managed ? { cacheDir: path.resolve(import.meta.dirname, '../TEMP/vite') } : {}),
  build: { outDir: outputs.renderer, emptyOutDir: !outputs.managed },
  plugins: [
    react(),
    developmentBranding(),
    {
      name: 'termous-development-lifecycle',
      apply: 'serve',
      configureServer(server) {
        server.httpServer?.once('close', () => {
          void development.close().catch(error => console.error('Termous Dev 退出失败：', error))
        })
      },
    },
    electron([
      {
        entry: electronMainEntry,
        vite: {
          define: { __TERMOUS_DESKTOP_CHANNEL__: JSON.stringify(command === 'serve' ? 'development' : 'production') },
          build: { outDir: outputs.electron, emptyOutDir: false },
        },
        onstart: context => development.run(context, true),
      },
      {
        onstart: context => development.run(context),
        vite: {
          build: {
            outDir: outputs.electron,
            emptyOutDir: false,
            rolldownOptions: {
              platform: 'node',
              input: {
                preload: path.join(import.meta.dirname, 'electron/preload.ts'),
              },
              output: {
                format: 'cjs',
                codeSplitting: true,
                entryFileNames: '[name].cjs',
                chunkFileNames: '[name].cjs',
              },
            },
          },
        },
      },
      ...sandboxPreloadEntries.map<ElectronOptions>(({ entry }) => ({
        onstart: context => development.run(context),
        vite: {
          build: {
            outDir: outputs.electron,
            emptyOutDir: false,
            // 沙箱 preload 不能 require 本地共享 chunk，使用单独构建确保入口自包含。
            rolldownOptions: {
              input: { [entry]: path.join(import.meta.dirname, `electron/${entry}.ts`) },
              platform: 'node',
              output: { format: 'cjs', codeSplitting: false, entryFileNames: '[name].cjs' },
            },
          },
        },
      })),
    ]),
    // https://github.com/electron-vite/vite-plugin-electron-renderer/issues/78#issuecomment-2053600808
    ...(process.env.NODE_ENV === 'test' ? [] : [electronRenderer()]),
  ],
  }
})
