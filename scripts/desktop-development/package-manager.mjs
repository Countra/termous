import path from 'node:path'

export function packageManagerCommand(args, { entry = process.env.npm_execpath, node = process.execPath } = {}) {
  if (typeof entry !== 'string' || !entry.trim()) {
    throw new Error('请通过 pnpm run dev 或 pnpm run dev:env 启动前端开发命令。')
  }
  // pnpm 独立安装可提供原生程序；只有 JavaScript 入口需要当前 Node 解释执行。
  const script = ['.js', '.cjs', '.mjs'].includes(path.extname(entry).toLowerCase())
  return script ? { command: node, args: [entry, ...args] } : { command: entry, args: [...args] }
}
