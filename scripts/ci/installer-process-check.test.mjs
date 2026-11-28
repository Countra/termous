import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.resolve('electron-builder'))
const includes = path.join(path.dirname(require.resolve('app-builder-lib/package.json')), 'templates/nsis/include')
const runtimeTemplate = fileURLToPath(new URL('../../../termous-buildtools/src/termous_build/templates/runtime.nsh', import.meta.url))
const cache = process.env.ELECTRON_BUILDER_CACHE ?? path.join(process.env.LOCALAPPDATA ?? '', 'electron-builder/Cache')
// 只查找已缓存的 NSIS，覆盖新版工具缓存及旧布局，不为回归测试下载或安装工具。
const compiler = process.env.TERMOUS_TEST_MAKENSIS ?? (process.platform === 'win32' ? [
  ...globSync('nsis-3.0.4.1/*/Bin/makensis.exe', { cwd: cache }).sort().map(file => path.join(cache, file)),
  path.join(cache, 'nsis/nsis-3.0.4.1/Bin/makensis.exe'),
  path.join(cache, 'nsis/nsis-3.0.4.1/makensis.exe'),
].find(existsSync) : undefined)
const skip = process.platform !== 'win32' ? '仅在 Windows 编译 NSIS'
  : !existsSync(runtimeTemplate) ? '需要构建工具仓库中的运行时模板'
    : !compiler ? '需要已缓存的 NSIS 或 TERMOUS_TEST_MAKENSIS' : false

for (const [uninstall, perMachine] of [[false, false], [false, true], [true, false], [true, true]]) {
  test(`自定义进程检查严格编译：${uninstall ? '卸载' : '安装'}／${perMachine ? '所有用户' : '当前用户'}`, { skip, timeout: 30000 }, () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'termous-process-check-'))
    try {
      const source = readFileSync(runtimeTemplate, 'utf8')
      const hook = source.match(/!macro customCheckAppRunning\r?\n[\s\S]*?!macroend/)
      assert.ok(hook, '运行时模板必须保留自定义进程检查')
      const file = path.join(directory, 'check.nsi')
      const executable = path.join(directory, 'check.exe')
      // 只编译真实进程检查及其生产接入；维护动作替为空宏，不启动安装或卸载程序。
      writeFileSync(file, `Unicode true
RequestExecutionLevel user
Name "Termous process check fixture"
OutFile "${executable}"
${uninstall ? '!define BUILD_UNINSTALLER' : ''}
${perMachine ? '!define INSTALL_MODE_PER_ALL_USERS' : ''}
!define APP_ID "com.termous.app"
!define PRODUCT_NAME "Termous process check fixture"
!define APP_EXECUTABLE_FILENAME "termous-process-check-fixture.exe"
!define isUpdated '"" != ""'
!include "LogicLib.nsh"
!addincludedir "${includes}"
!include "getProcessInfo.nsh"
Var pid
!ifndef BUILD_UNINSTALLER
  Var TermousSelectedDirectory
  Var TermousCommandCode
!endif
LangString appRunning 1033 "Application is running"
LangString appClosing 1033 "Closing application"
LangString appCannotBeClosed 1033 "Cannot close application"
!macro termousInstallerStage STAGE
  DetailPrint "\${STAGE}"
!macroend
!macro termousRuntimeGate
!macroend
!macro termousDesktopSelectPreviousApplication
  StrCpy $TermousSelectedDirectory ""
!macroend
!macro termousDesktopPrepareUpdate
!macroend
!macro termousRuntimeHelper
!macroend
!macro termousInstallerExec EXECUTABLE ARGUMENTS
  StrCpy $TermousCommandCode 0
!macroend
!macro termousInstallerFail MESSAGE
  Abort "\${MESSAGE}"
!macroend
${hook[0]}
!include "allowOnlyOneInstallerInstance.nsh"
${uninstall ? `Function un.checkAppRunning
  !insertmacro CHECK_APP_RUNNING
FunctionEnd
Section
  WriteUninstaller "$TEMP\\termous-process-check-uninstall.exe"
SectionEnd
Section "Uninstall"
  Call un.checkAppRunning
SectionEnd` : `Section
  !insertmacro CHECK_APP_RUNNING
SectionEnd`}
`, 'utf8')
      execFileSync(compiler, ['/WX', '/V2', '/INPUTCHARSET', 'UTF8', file], { windowsHide: true, timeout: 30000, encoding: 'utf8' })
      assert.ok(existsSync(executable), '严格编译必须实际生成夹具')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
}
