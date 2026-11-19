import { spawn } from 'node:child_process'
import { realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import type { IpcMain, IpcMainInvokeEvent, Shell } from 'electron'
import { codingAgentFileReferenceChannel, localFilePathStyle, type CodingAgentFileReferenceResult } from '#common/coding-agent'

const documentExtensions = new Set('txt md markdown rst log csv tsv json jsonl toml yaml yml xml ini conf cfg lock pdf png jpg jpeg gif webp bmp ico svg doc docx xls xlsx ppt pptx odt ods odp rtf mp3 m4a wav flac ogg mp4 mov mkv webm zip tar gz 7z'.split(' '))
const sourceExtensions = new Set('c cc cpp cxx cu h hh hpp m mm cs go rs java kt kts swift dart ts tsx jsx js mjs cjs css scss less html htm vue svelte sql proto graphql prisma py pyw rb php pl pm lua r jl sh bash zsh fish ps1 psm1 bat cmd'.split(' '))
const sourceNames = /^(?:makefile|dockerfile|gemfile|rakefile|cmakelists\.txt|go\.(?:mod|sum)|readme|license|notice|authors|changelog|\.?(?:gitignore|gitattributes|editorconfig|npmignore|prettierrc|eslintrc))$/i

function isNativePath(value: unknown): value is string {
  return typeof value === 'string' && localFilePathStyle(value) === (process.platform === 'win32' ? 'win32' : 'posix')
}

function openWindowsSource(file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const systemRoot = process.env.SystemRoot
    if (!systemRoot || !isNativePath(systemRoot)) return reject(new Error('Windows SystemRoot unavailable'))
    const editor = spawn(path.join(systemRoot, 'System32', 'notepad.exe'), [file], { detached: true, stdio: 'ignore' })
    editor.once('error', reject)
    editor.once('spawn', () => { editor.unref(); resolve() })
  })
}

export async function openCodingAgentFileReference(
  action: unknown,
  value: unknown,
  desktop: Pick<Shell, 'openPath'>,
  editWindowsSource = openWindowsSource,
): Promise<CodingAgentFileReferenceResult> {
  if ((action !== 'open' && action !== 'directory' && action !== 'folder') || !isNativePath(value)) return { ok: false, error: 'invalid' }
  try {
    const target = await realpath(action === 'directory' ? path.dirname(value) : value)
    if (!isNativePath(target)) return { ok: false, error: 'invalid' }
    const info = await stat(target)
    if (action === 'directory' || action === 'folder') {
      if (!info.isDirectory()) return { ok: false, error: 'invalid' }
      if (process.platform === 'darwin' && /\.(?:app|bundle|plugin|pkg)$/i.test(target)) return { ok: false, error: 'unsupported' }
    } else {
      if (!info.isFile()) return { ok: false, error: 'unsupported' }
      const name = path.basename(target)
      const extension = path.extname(name).slice(1).toLowerCase()
      const source = sourceExtensions.has(extension) || sourceNames.test(name)
      // Windows 的部分源码类型默认关联解释器，统一用系统文本编辑器打开源码。
      if (source && process.platform === 'win32') {
        await editWindowsSource(target)
        return { ok: true }
      }
      if ((!documentExtensions.has(extension) && !source) || (process.platform !== 'win32' && (info.mode & 0o111) !== 0)) {
        return { ok: false, error: 'unsupported' }
      }
    }
    return await desktop.openPath(target) ? { ok: false, error: 'failed' } : { ok: true }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return { ok: false, error: code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'failed' }
  }
}

export function registerCodingAgentFileReferenceIPC(options: {
  ipc: Pick<IpcMain, 'handle'>
  trusted: (event: IpcMainInvokeEvent) => boolean
  shell: Pick<Shell, 'openPath'>
}) {
  options.ipc.handle(codingAgentFileReferenceChannel, (event, action: unknown, value: unknown) => {
    if (!options.trusted(event)) return { ok: false, error: 'invalid' }
    return openCodingAgentFileReference(action, value, options.shell)
  })
}
