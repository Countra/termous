!ifndef TERMOUS_INSTALLER_PROCESSES_INCLUDED
!define TERMOUS_INSTALLER_PROCESSES_INCLUDED
!include "x64.nsh"

; 仅替换 electron-builder 的进程操作，沿用其提示、重试及安装／卸载顺序。
; 不能退回按进程名终止，否则会影响其他目录的实例或桌面服务。
!macro termousApplicationProcesses ACTION RETURN
  Push $0
  Push $1
  InitPluginsDir
  File /oname=$PLUGINSDIR\termous-installer-processes.ps1 "${BUILD_RESOURCES_DIR}\installer-processes.ps1"
  ReadEnvStr $1 "TERMOUS_INSTALLER_APPLICATION_DIRECTORY"
  System::Call 'kernel32::SetEnvironmentVariableW(w "TERMOUS_INSTALLER_APPLICATION_DIRECTORY", w "$INSTDIR") i.r0'
  ${If} $0 == 0
    StrCpy ${RETURN} "error"
  ${Else}
    StrCpy $0 "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe"
    ${If} ${RunningX64}
      StrCpy $0 "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
    ${EndIf}
    nsExec::ExecToStack /TIMEOUT=10000 '"$0" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\termous-installer-processes.ps1" -Action ${ACTION}'
    Pop ${RETURN}
    Pop $0
    ${If} ${RETURN} != 0
    ${AndIf} ${RETURN} != 3
      !insertmacro termousInstallerLog "[进程] action=${ACTION} code=${RETURN} $0"
    ${EndIf}
  ${EndIf}
  ${If} $1 == ""
    System::Call 'kernel32::SetEnvironmentVariableW(w "TERMOUS_INSTALLER_APPLICATION_DIRECTORY", p 0)'
  ${Else}
    System::Call 'kernel32::SetEnvironmentVariableW(w "TERMOUS_INSTALLER_APPLICATION_DIRECTORY", w r1)'
  ${EndIf}
  Pop $1
  Pop $0
  ; 调用结果只通过退出码返回，不把可选环境变量缺失等标志带入文件替换步骤。
  ClearErrors
!macroend

!macroundef FIND_PROCESS
!macro FIND_PROCESS FILE RETURN
  !insertmacro termousApplicationProcesses find ${RETURN}
  ${If} ${RETURN} == 3
    StrCpy ${RETURN} 1
  ${ElseIf} ${RETURN} != 0
    StrCpy $TermousCommandError "无法确认应用进程是否退出（${RETURN}）。请关闭 Termous 后重试。"
    !insertmacro termousInstallerFail "无法安全检查应用文件占用。"
  ${EndIf}
!macroend

!macroundef KILL_PROCESS
!macro KILL_PROCESS FILE FORCE
  Push $R0
  !if ${FORCE} == 1
    !insertmacro termousApplicationProcesses kill $R0
  !else
    !insertmacro termousApplicationProcesses close $R0
  !endif
  ${If} $R0 != 0
    ; 关闭失败仍需复查退出状态；确认尚未退出时由原有重试／取消流程处理。
    !insertmacro termousInstallerLog "[进程] close_failed code=$R0 force=${FORCE}"
  ${EndIf}
  Pop $R0
!macroend

!endif
