import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { sandboxPreloadEntries } from '../build/preload-entries.mjs'
import { buildOutputPaths } from '../build/output-paths.mjs'

const electronModules = new Set(['electron', 'electron/renderer', 'electron/common'])
const removedGlobals = new Set(['Buffer', 'setImmediate', 'clearImmediate'])

export function checkSandboxPreloadSource(content, filename = 'preload.cjs') {
  const file = path.resolve(filename)
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const options = { allowJs: true, noLib: true, noResolve: true, types: [] }
  const host = ts.createCompilerHost(options)
  host.getSourceFile = name => path.resolve(name) === file ? source : undefined
  const checker = ts.createProgram([file], options, host).getTypeChecker()
  const issues = []
  const issue = (node, message) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
    issues.push(`${path.basename(file)}:${line + 1} ${message}`)
  }
  const local = node => {
    const symbol = ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node)
    return symbol?.declarations?.some(declaration => declaration.getSourceFile() === source)
  }
  const visit = node => {
    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) issue(node, '沙箱入口不能动态加载外部模块')
      if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
        const name = node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0]) ? node.arguments[0].text : undefined
        if (!electronModules.has(name)) issue(node, '沙箱入口只能 require Electron，依赖必须打包到入口中')
      }
    }
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) && node.moduleSpecifier) issue(node, '沙箱入口必须是自包含 CJS')
    if (ts.isIdentifier(node) && removedGlobals.has(node.text) && !local(node)) {
      // 属性名不是全局变量引用；显式 global/globalThis 访问单独检查。
      const parent = node.parent
      const property = ts.isPropertyAccessExpression(parent) && parent.name === node
        || ts.isPropertyAssignment(parent) && parent.name === node
        || ts.isMethodDeclaration(parent) && parent.name === node
      if (!property) issue(node, `沙箱入口引用已移除的全局 ${node.text}`)
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const root = node.expression
      const name = ts.isPropertyAccessExpression(node) ? node.name.text
        : ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : undefined
      if (ts.isIdentifier(root) && ['global', 'globalThis'].includes(root.text) && removedGlobals.has(name)) {
        issue(node, `沙箱入口引用已移除的全局 ${name}`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  if (source.parseDiagnostics.length) issue(source, '沙箱入口 JavaScript 语法无效')
  if (issues.length) throw new Error(issues.join('\n'))
}

export async function checkPreloadBundles(directory) {
  for (const { entry } of sandboxPreloadEntries) {
    const file = path.join(directory, `${entry}.cjs`)
    const info = await lstat(file)
    if (!info.isFile() || info.isSymbolicLink() || info.size === 0) throw new Error(`沙箱入口不是非空普通文件：${entry}`)
    checkSandboxPreloadSource(await readFile(file, 'utf8'), file)
  }
  return sandboxPreloadEntries.length
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  checkPreloadBundles(buildOutputPaths(root).electron).then(count => {
    console.log(`沙箱 preload 产物检查通过：${count} 个自包含入口`)
  }, error => { console.error(error.message); process.exitCode = 1 })
}
