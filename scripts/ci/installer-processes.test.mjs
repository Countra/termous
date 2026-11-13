import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const resources = fileURLToPath(new URL('../../build/', import.meta.url))
const processScript = path.join(resources, 'installer-processes.ps1')
const compiler = process.env.TERMOUS_TEST_MAKENSIS ?? path.join(
  process.env.LOCALAPPDATA ?? '', 'electron-builder/Cache/nsis/nsis-3.0.4.1/makensis.exe',
)
const powershell = path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
const available = process.platform === 'win32' && existsSync(compiler)
const nsisPath = (value) => value.replaceAll('$', '$$')
const psLiteral = (value) => `'${value.replaceAll("'", "''")}'`

function compile(directory, name, body) {
  const executable = path.join(directory, `${name}.exe`)
  const script = path.join(directory, `${name}.nsi`)
  writeFileSync(script, `Unicode true
RequestExecutionLevel user
Name "Termous process fixture"
OutFile "${nsisPath(executable)}"
SilentInstall silent
AutoCloseWindow true
${body}`)
  execFileSync(compiler, ['/INPUTCHARSET', 'UTF8', script], { windowsHide: true, timeout: 30000 })
  return executable
}

function runPowerShell(source, directory) {
  return spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `${source}; exit $LASTEXITCODE`], {
    encoding: 'utf8', windowsHide: true, timeout: 15000,
    env: { ...process.env, TERMOUS_INSTALLER_APPLICATION_DIRECTORY: directory },
  })
}

test('进程查询区分目录边界、大小写及查询失败，路径字符不作为代码执行', {
  skip: process.platform !== 'win32', timeout: 30000,
}, () => {
  const directory = String.raw`C:\安装 O'Brien $test\Termous`
  const query = (paths) => runPowerShell(`function Get-CimInstance {
    ${paths.map((p) => `[pscustomobject]@{ ExecutablePath = ${psLiteral(p)} }`).join('\n')}
  }
  & ${psLiteral(processScript)} -Action find`, directory)
  const sibling = query([`${directory} Service\\termous-desktop.exe`, `${directory}-dev\\Termous.exe`])
  assert.equal(sibling.error, undefined)
  assert.equal(sibling.status, 3, sibling.stderr)
  const descendant = query([`${directory.toUpperCase()}\\resources\\termous-core.exe`])
  assert.equal(descendant.status, 0, descendant.stderr)
  const failed = runPowerShell(`function Get-CimInstance { throw 'fixture query failed' }
    & ${psLiteral(processScript)} -Action find`, directory)
  assert.equal(failed.status, 2)
  assert.match(failed.stderr, /Application process operation failed: action=find/)
  for (const invalid of ['', 'C:\\', 'C:Termous', '\\Termous', '\\\\server\\share\\']) {
    const rejected = runPowerShell(`function Get-CimInstance { exit 99 }
      & ${psLiteral(processScript)} -Action find`, invalid)
    assert.equal(rejected.status, 2, `不应查询无效目录 ${invalid}: ${rejected.stderr}`)
  }
})

test('安装器确认所属旧进程退出后才替换文件，保留同前缀目录进程，检查失败阻止继续', {
  skip: !available, timeout: 90000,
}, async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'termous-processes-'))
  const children = []
  try {
    const application = path.join(directory, "Termous 中文 O'Brien $test")
    const sibling = `${application} Service`
    mkdirSync(application)
    mkdirSync(sibling)
    // 只启动夹具自己的可执行文件，不访问正式服务、注册表或已安装的程序。
    const holder = compile(directory, 'holder', `Section
  ReadEnvStr $0 "TERMOUS_FIXTURE_READY"
  FileOpen $1 "$0" w
  FileWrite $1 "ready"
  FileClose $1
  Sleep 60000
SectionEnd`)
    for (const location of [application, sibling]) {
      const executable = path.join(location, 'held.exe')
      const ready = path.join(location, 'ready.txt')
      copyFileSync(holder, executable)
      const child = spawn(executable, ['/S'], {
        windowsHide: true, stdio: 'ignore', env: { ...process.env, TERMOUS_FIXTURE_READY: ready },
      })
      const closed = new Promise((resolve) => child.once('close', resolve))
      children.push({ child, closed })
      for (let attempts = 0; !existsSync(ready) && attempts < 100; attempts++) await delay(50)
      assert.ok(existsSync(ready), '夹具进程未启动')
    }
    const oldFile = path.join(application, 'held.exe')
    assert.throws(() => renameSync(oldFile, `${oldFile}.previous`), /EPERM|EBUSY|EACCES/)
    const builderRequire = createRequire(createRequire(import.meta.url).resolve('electron-builder'))
    const builderIncludes = path.dirname(builderRequire.resolve('app-builder-lib/templates/nsis/include/allowOnlyOneInstallerInstance.nsh'))
    const checked = path.join(directory, 'checked.txt')
    const checkSource = `
!addincludedir "${nsisPath(builderIncludes)}"
!include "LogicLib.nsh"
!define BUILD_RESOURCES_DIR "${nsisPath(resources)}"
!define APP_EXECUTABLE_FILENAME "held.exe"
!define PRODUCT_NAME "Termous fixture"
!define isUpdated '\${Silent}'
Var pid
Var TermousCommandError
LangString appRunning 1033 "Running"
LangString appClosing 1033 "Closing"
LangString appCannotBeClosed 1033 "Cannot close"
!macro termousInstallerLog TEXT
  FileOpen $9 "${nsisPath(checked)}.log" a
  FileSeek $9 0 END
  FileWriteUTF16LE $9 "\${TEXT}$\\r$\\n"
  FileClose $9
!macroend
!macro termousInstallerFail TEXT
  !insertmacro termousInstallerLog "$TermousCommandError"
  SetErrorLevel 77
  Quit
!macroend
!macro customCheckAppRunning
  !insertmacro _CHECK_APP_RUNNING
!macroend
!include "getProcessInfo.nsh"
!include "allowOnlyOneInstallerInstance.nsh"
!include /CHARSET=UTF8 "${nsisPath(resources)}installer-processes.nsh"
Section
  ReadEnvStr $INSTDIR "TERMOUS_FIXTURE_APPLICATION"
  !insertmacro CHECK_APP_RUNNING
  ClearErrors
  Rename "$INSTDIR\\held.exe" "$INSTDIR\\held.previous"
  IfErrors 0 +3
    SetErrorLevel 78
    Quit
  FileOpen $0 "${nsisPath(checked)}" w
  FileWrite $0 "checked"
  FileClose $0
SectionEnd`
    const check = compile(directory, 'check', checkSource)
    const result = spawnSync(check, ['/S'], {
      windowsHide: true, timeout: 30000,
      env: { ...process.env, TERMOUS_FIXTURE_APPLICATION: application, TEMP: directory, TMP: directory },
    })
    assert.equal(result.error, undefined)
    assert.equal(result.status, 0, existsSync(`${checked}.log`) ? readFileSync(`${checked}.log`, 'utf16le') : '')
    assert.equal(readFileSync(checked, 'utf8'), 'checked')
    assert.ok(existsSync(path.join(application, 'held.previous')))
    assert.equal(children[1].child.exitCode, null, '不应终止同前缀兄弟目录的进程')
    const stillRunning = runPowerShell(`& ${psLiteral(processScript)} -Action find`, sibling)
    assert.equal(stillRunning.status, 0, stillRunning.stderr)
    rmSync(checked)
    const invalid = spawnSync(check, ['/S'], {
      windowsHide: true, timeout: 15000,
      env: { ...process.env, TERMOUS_FIXTURE_APPLICATION: '', TEMP: directory, TMP: directory },
    })
    assert.equal(invalid.error, undefined)
    assert.equal(invalid.status, 77)
    assert.equal(existsSync(checked), false, '检查失败不能进入替换文件步骤')
    const failedResources = path.join(directory, 'failed-resources')
    mkdirSync(failedResources)
    // 模拟脚本尚未运行便由宿主返回 1，不能与正常的“没有进程”结果混用。
    writeFileSync(path.join(failedResources, 'installer-processes.ps1'), 'exit 1')
    const failedCheck = compile(directory, 'failed-check', checkSource.replace(
      `!define BUILD_RESOURCES_DIR "${nsisPath(resources)}"`,
      `!define BUILD_RESOURCES_DIR "${nsisPath(failedResources)}"`,
    ))
    const failed = spawnSync(failedCheck, ['/S'], {
      windowsHide: true, timeout: 15000,
      env: { ...process.env, TERMOUS_FIXTURE_APPLICATION: application, TEMP: directory, TMP: directory },
    })
    assert.equal(failed.error, undefined)
    assert.equal(failed.status, 77)
    assert.equal(existsSync(checked), false, 'PowerShell 宿主失败必须阻止替换文件')
  } finally {
    for (const { child, closed } of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill()
      await Promise.race([closed, delay(5000, undefined, { ref: false })])
    }
    rmSync(directory, { recursive: true, force: true })
  }
})
