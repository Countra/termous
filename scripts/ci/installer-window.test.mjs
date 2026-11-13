import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const resources = fileURLToPath(new URL('../../build/', import.meta.url))
const compiler = process.env.TERMOUS_TEST_MAKENSIS ?? path.join(
  process.env.LOCALAPPDATA ?? '', 'electron-builder/Cache/nsis/nsis-3.0.4.1/makensis.exe',
)
const available = process.platform === 'win32' && existsSync(compiler)

test('完整安装界面 include 与进程检查可分别编译安装及卸载分支', { skip: !available, timeout: 60000 }, () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'termous-installer-include-'))
  try {
    const builderRequire = createRequire(createRequire(import.meta.url).resolve('electron-builder'))
    const builderIncludes = path.dirname(builderRequire.resolve('app-builder-lib/templates/nsis/include/allowOnlyOneInstallerInstance.nsh'))
    for (const uninstall of [false, true]) {
      const name = uninstall ? 'uninstall' : 'install'
      const script = path.join(directory, `${name}.nsi`)
      // 只编译完整 include，不执行夹具；独立 appId 排除正式服务及登记写入。
      writeFileSync(script, `Unicode true
RequestExecutionLevel user
Name "Termous include fixture"
OutFile "${path.join(directory, `${name}.exe`)}"
${uninstall ? '!define BUILD_UNINSTALLER' : ''}
!define BUILD_RESOURCES_DIR "${resources}"
!define APP_ID "com.termous.include-fixture"
!define APP_EXECUTABLE_FILENAME "fixture.exe"
!define PRODUCT_NAME "Termous fixture"
!define isUpdated '\${Silent}'
!addincludedir "${builderIncludes}"
Var pid
!macro termousRuntimeGate
!macroend
!macro customCheckAppRunning
  !insertmacro _CHECK_APP_RUNNING
!macroend
!include /CHARSET=UTF8 "${resources}installer-options.nsh"
!include "getProcessInfo.nsh"
!include "allowOnlyOneInstallerInstance.nsh"
!insertmacro ${uninstall ? 'MUI_UNPAGE_INSTFILES' : 'MUI_PAGE_INSTFILES'}
!insertmacro MUI_LANGUAGE "English"
LangString appRunning 1033 "Running"
LangString appClosing 1033 "Closing"
LangString appCannotBeClosed 1033 "Cannot close"
!insertmacro customHeader
${uninstall ? 'Section\n  WriteUninstaller "$TEMP\\termous-include-fixture.exe"\nSectionEnd' : ''}
Section "${uninstall ? 'un.' : ''}fixture"
  !insertmacro CHECK_APP_RUNNING
SectionEnd`)
      execFileSync(compiler, ['/V2', '/INPUTCHARSET', 'UTF8', script], { windowsHide: true, timeout: 30000 })
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

function optionsPage(source) {
  const create = source.match(/ {2}Function TermousOptionsPageCreate\r?\n[\s\S]*? {2}FunctionEnd/)
  const leave = source.match(/ {2}Function TermousOptionsPageLeave\r?\n[\s\S]*? {2}FunctionEnd/)
  assert.ok(create && leave)
  // 直接运行生产页面，仅注入一次性观察回调以自动记录结果并退出。
  return `${create[0].replace('nsDialogs::Show', 'GetFunctionAddress $0 InspectPage\n    nsDialogs::CreateTimer $0 10\n    nsDialogs::Show')}\n${leave[0]}`
}

test('隐藏启动、更新首页面、静默模式与重复实例保持正确显示行为', { skip: !available, timeout: 60000 }, async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'termous-installer-window-'))
  let heldProcess
  let heldClosed
  try {
    const source = readFileSync(path.join(resources, 'installer-options.nsh'), 'utf8')
    const guiHook = source.match(/^ {2}!define MUI_CUSTOMFUNCTION_GUIINIT .+$/m)?.[0]
    const preInit = source.match(/ {2}!macro preInit\r?\n[\s\S]*? {2}!macroend/)?.[0]
    const guiInit = source.match(/ {2}Function TermousInstallerGUIInit\r?\n[\s\S]*? {2}FunctionEnd/)?.[0]
    assert.ok(guiHook && preInit && guiInit)
    const standardIncludes = source.match(/^!include "[^"]+"/gm).join('\n')
    const executable = path.join(directory, 'window-fixture.exe')
    const trace = path.join(directory, 'window.txt')
    const held = path.join(directory, 'held.txt')
    const script = path.join(directory, 'window.nsi')
    const builderRequire = createRequire(createRequire(import.meta.url).resolve('electron-builder'))
    const instanceSource = readFileSync(builderRequire.resolve('app-builder-lib/templates/nsis/include/allowOnlyOneInstallerInstance.nsh'), 'utf8')
    const instanceMacro = instanceSource.match(/!macro ALLOW_ONLY_ONE_INSTALLER_INSTANCE\r?\n[\s\S]*?!macroend/)
    assert.ok(instanceMacro)
    // 夹具不包含正式安装 Section、服务、注册表、提权或应用启动。
    writeFileSync(script, `Unicode true
RequestExecutionLevel user
Name "Termous window fixture ${path.basename(directory)}"
OutFile "${executable}"
AutoCloseWindow true
!define APP_GUID "${path.basename(directory)}"
!define BUILD_RESOURCES_DIR "${resources}"
${standardIncludes}
!include "FileFunc.nsh"
!include /CHARSET=UTF8 "${resources}installer-feedback.nsh"
${guiHook}
${preInit}
${guiInit}
${instanceMacro[0]}
Var TermousOptionsDialog
Var TermousDesktopShortcut
Var TermousPathEntry
Var TermousDesktopShortcutCheckbox
Var TermousPathEntryCheckbox
Var DirectoryShown
Var HoldWindow
Var WindowHidden
${optionsPage(source)}
!define MUI_PAGE_CUSTOMFUNCTION_PRE DirectoryPre
!define MUI_PAGE_CUSTOMFUNCTION_SHOW DirectoryShow
!insertmacro MUI_PAGE_DIRECTORY
Page custom TermousOptionsPageCreate TermousOptionsPageLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
Function .onInit
  !ifmacrodef preInit
    !insertmacro preInit
  !endif
  !insertmacro ALLOW_ONLY_ONE_INSTALLER_INSTANCE
  StrCpy $HoldWindow 0
  StrCpy $WindowHidden 0
  \${GetParameters} $0
  \${GetOptions} $0 "--hold" $1
  \${IfNot} \${Errors}
    StrCpy $HoldWindow 1
  \${EndIf}
  StrCpy $DirectoryShown 0
  StrCpy $INSTDIR "${directory}"
  StrCpy $TermousDesktopShortcut \${BST_CHECKED}
  StrCpy $TermousPathEntry \${BST_UNCHECKED}
FunctionEnd
Function DirectoryPre
  !insertmacro termousInstallerLog "[夹具] directory_pre"
  \${GetParameters} $0
  \${GetOptions} $0 "--updated" $1
  \${IfNot} \${Errors}
    Abort
  \${EndIf}
FunctionEnd
Function DirectoryShow
  !insertmacro termousInstallerLog "[夹具] directory_show"
  StrCpy $DirectoryShown 1
  System::Call 'user32::PostMessageW(p $HWNDPARENT, i \${WM_COMMAND}, p 1, p 0)'
FunctionEnd
Function InspectPage
  \${If} $HoldWindow == 1
    \${If} $WindowHidden == 0
      ShowWindow $HWNDPARENT \${SW_HIDE}
      StrCpy $WindowHidden 1
      FileOpen $0 "${held}" w
      FileWrite $0 "held"
      FileClose $0
      Return
    \${EndIf}
    System::Call 'user32::IsWindowVisible(p $HWNDPARENT) i.r0'
    \${If} $0 == 0
      Return
    \${EndIf}
  \${EndIf}
  GetFunctionAddress $0 InspectPage
  nsDialogs::KillTimer $0
  System::Call 'user32::IsWindowVisible(p $HWNDPARENT) i.r0'
  System::Call 'user32::GetWindowTextW(p $mui.Header.Text, w .r1, i \${NSIS_MAX_STRLEN})'
  System::Call 'user32::GetWindowTextW(p $mui.Header.SubText, w .r2, i \${NSIS_MAX_STRLEN})'
  \${NSD_GetState} $TermousDesktopShortcutCheckbox $3
  \${NSD_GetState} $TermousPathEntryCheckbox $4
  FileOpen $5 "${trace}" w
  FileWriteUTF16LE /BOM $5 "visible=$0$\\r$\\ntitle=$1$\\r$\\nsubtitle=$2$\\r$\\ndirectory=$DirectoryShown$\\r$\\noptions=$3,$4"
  FileClose $5
  System::Call 'user32::PostMessageW(p $HWNDPARENT, i \${WM_COMMAND}, p 1, p 0)'
FunctionEnd
Section
  \${If} \${Silent}
    FileOpen $0 "${trace}" w
    FileWriteUTF16LE /BOM $0 "silent-section"
    FileClose $0
  \${EndIf}
SectionEnd`, 'utf8')
    execFileSync(compiler, ['/V2', '/INPUTCHARSET', 'UTF8', script], { windowsHide: true, timeout: 30000 })
    for (const args of [['--updated'], [], ['/S', '--updated']]) {
      const result = spawnSync(executable, args, {
        windowsHide: true, timeout: 15000, env: { ...process.env, TEMP: directory, TMP: directory },
      })
      assert.equal(result.error, undefined, readdirSync(directory).filter(name => name.endsWith('.log')).map(name => readFileSync(path.join(directory, name), 'utf16le')).join('\n'))
      assert.equal(result.status, 0)
      const content = readFileSync(trace, 'utf16le').replace(/^\uFEFF/, '')
      if (args.includes('/S')) {
        assert.equal(content, 'silent-section')
      } else {
        assert.match(content, /visible=1/)
        assert.match(content, /title=安装选项\r\n/)
        assert.match(content, /subtitle=请选择快捷方式和命令行入口。\r\n/)
        assert.match(content, new RegExp(`directory=${args.includes('--updated') ? 0 : 1}`))
        assert.match(content, /options=1,0/)
      }
    }
    const logs = readdirSync(directory).filter(name => /^Termous-setup-.*\.log$/.test(name))
    assert.equal(logs.length, 3)
    const contents = logs.map(name => readFileSync(path.join(directory, name), 'utf16le'))
    assert.ok(contents.every(log => log.includes('stage=init')))
    assert.equal(contents.filter(log => log.includes('stage=gui_ready visible=1')).length, 2)

    // 使用框架原始互斥宏验证重复启动恢复已有隐藏窗口，不关闭或替换其进程。
    heldProcess = spawn(executable, ['--updated', '--hold'], {
      windowsHide: true, stdio: 'ignore', env: { ...process.env, TEMP: directory, TMP: directory },
    })
    heldClosed = new Promise(resolve => {
      heldProcess.once('error', error => resolve({ error }))
      heldProcess.once('exit', status => resolve({ status }))
    })
    const deadline = Date.now() + 5000
    while (!existsSync(held) && heldProcess.exitCode === null && Date.now() < deadline) await delay(20)
    assert.ok(existsSync(held), '首个夹具未进入隐藏等待状态')
    const duplicate = spawnSync(executable, ['--updated'], {
      windowsHide: true, timeout: 5000, env: { ...process.env, TEMP: directory, TMP: directory },
    })
    assert.equal(duplicate.error, undefined)
    let timer
    const result = await Promise.race([heldClosed, new Promise(resolve => { timer = setTimeout(() => resolve({ timeout: true }), 5000) })])
    clearTimeout(timer)
    assert.deepEqual(result, { status: 0 })
    assert.match(readFileSync(trace, 'utf16le'), /visible=1/)
    const finalLogs = readdirSync(directory).filter(name => /^Termous-setup-.*\.log$/.test(name))
      .map(name => readFileSync(path.join(directory, name), 'utf16le'))
    assert.equal(finalLogs.length, 5)
    assert.equal(finalLogs.filter(log => log.includes('stage=gui_ready')).length, 3)
  } finally {
    if (heldProcess && heldProcess.exitCode === null) {
      heldProcess.kill()
      await Promise.race([heldClosed, delay(1000)])
    }
    rmSync(directory, { recursive: true, force: true })
  }
})
