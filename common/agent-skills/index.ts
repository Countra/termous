import type { Dirent } from 'node:fs'

export function isPythonBytecodeCache(entry: Pick<Dirent, 'name' | 'isDirectory' | 'isFile'>): boolean {
  return (entry.isDirectory() && entry.name === '__pycache__')
    || (entry.isFile() && entry.name.endsWith('.pyc'))
}
