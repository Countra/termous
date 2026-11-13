!include "LogicLib.nsh"
!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "WinMessages.nsh"
!include /CHARSET=UTF8 "${BUILD_RESOURCES_DIR}\install-discovery.nsh"
!include /CHARSET=UTF8 "${BUILD_RESOURCES_DIR}\desktop-service.nsh"

!ifndef BUILD_UNINSTALLER
  Var TermousOptionsDialog
  Var TermousDesktopShortcut
  Var TermousPathEntry
  Var TermousDesktopShortcutCheckbox
  Var TermousPathEntryCheckbox

  !define MUI_CUSTOMFUNCTION_GUIINIT TermousInstallerGUIInit

  !macro preInit
    Push $0
    System::Call 'kernel32::GetCurrentProcessId() i.r0'
    ; 此时尚未检查安装器互斥锁，早退实例也应留下启动记录。
    !insertmacro termousInstallerLog "[启动] stage=init pid=$0"
    Pop $0
  !macroend

  Function TermousInstallerGUIInit
    ${IfNot} ${Silent}
      ; 首次 ShowWindow 会遵循启动方的 SW_HIDE，随后显式显示交互安装主窗口。
      ShowWindow $HWNDPARENT ${SW_SHOWDEFAULT}
      ShowWindow $HWNDPARENT ${SW_SHOWNORMAL}
      BringToFront
      Push $0
      System::Call 'user32::IsWindowVisible(p $HWNDPARENT) i.r0'
      !insertmacro termousInstallerLog "[启动] stage=gui_ready visible=$0"
      Pop $0
    ${EndIf}
  FunctionEnd
!endif

!macro termousBroadcastEnvironmentChange
  System::Call 'user32::SendMessageTimeout(i 0xffff, i ${WM_SETTINGCHANGE}, i 0, t "Environment", i 0, i 5000, *i .r0)'
!macroend

!macro termousAddInstallDirToUserPath
  !if "${APP_ID}" == "com.termous.app"
    !insertmacro termousDesktopCommand "path-add"
  !else
  nsExec::ExecToLog `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$$entry = '$INSTDIR'; $$path = [Environment]::GetEnvironmentVariable('Path', 'User'); $$items = @($$path -split ';' | Where-Object { $$_ }); if ($$items -notcontains $$entry) { [Environment]::SetEnvironmentVariable('Path', (($$items + $$entry) -join ';'), 'User') }"`
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONEXCLAMATION "Termous 已安装，但未能添加到 PATH。可稍后手动添加安装目录：$\r$\n$INSTDIR"
  ${EndIf}
  !endif
  !insertmacro termousBroadcastEnvironmentChange
!macroend

!macro termousRemoveInstallDirFromUserPath
  !if "${APP_ID}" == "com.termous.app"
    !insertmacro termousDesktopCommand "path-remove"
  !else
  nsExec::ExecToLog `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$$entry = '$INSTDIR'; $$path = [Environment]::GetEnvironmentVariable('Path', 'User'); if ($$null -ne $$path) { $$items = @($$path -split ';' | Where-Object { $$_ -and $$_ -ne $$entry }); [Environment]::SetEnvironmentVariable('Path', ($$items -join ';'), 'User') }"`
  Pop $0
  !endif
  !insertmacro termousBroadcastEnvironmentChange
!macroend

!macro termousCreateStartMenuShortcut
  !insertmacro createMenuDirectory
  CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
  ClearErrors
  WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
!macroend

!macro termousCreateDesktopShortcut
  CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
  ClearErrors
  WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend

!macro termousRemoveShortcut LINKSHELL
  WinShell::UninstShortcut "${LINKSHELL}"
  Delete "${LINKSHELL}"
  ClearErrors
!macroend

!ifndef BUILD_UNINSTALLER
  !macro customInit
    StrCpy $TermousDesktopShortcut ${BST_CHECKED}
    StrCpy $TermousPathEntry ${BST_UNCHECKED}

    ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "TermousCreateDesktopShortcut"
    ${If} $0 == "0"
      StrCpy $TermousDesktopShortcut ${BST_UNCHECKED}
    ${ElseIf} $0 == "1"
      StrCpy $TermousDesktopShortcut ${BST_CHECKED}
    ${EndIf}

    ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "TermousAddToPath"
    ${If} $0 == "1"
      StrCpy $TermousPathEntry ${BST_CHECKED}
    ${ElseIf} $0 == "0"
      StrCpy $TermousPathEntry ${BST_UNCHECKED}
    ${EndIf}
    !insertmacro termousDesktopMigrationCheck
  !macroend

  !macro customPageAfterChangeDir
    Page custom TermousOptionsPageCreate TermousOptionsPageLeave
    !insertmacro termousInstallerProgressPage
  !macroend

  Function TermousOptionsPageCreate
    !insertmacro MUI_HEADER_TEXT "安装选项" "请选择快捷方式和命令行入口。"
    nsDialogs::Create 1018
    Pop $TermousOptionsDialog
    ${If} $TermousOptionsDialog == error
      Abort
    ${EndIf}

    ${NSD_CreateLabel} 0 0 100% 18u "安装选项"
    Pop $0

    ${NSD_CreateCheckbox} 0 28u 100% 12u "创建桌面快捷方式"
    Pop $TermousDesktopShortcutCheckbox
    ${NSD_SetState} $TermousDesktopShortcutCheckbox $TermousDesktopShortcut

    ${NSD_CreateCheckbox} 0 48u 100% 12u "添加到 PATH（支持命令行启动）"
    Pop $TermousPathEntryCheckbox
    ${NSD_SetState} $TermousPathEntryCheckbox $TermousPathEntry

    !insertmacro termousInstallerLog "[界面] stage=options_ready"
    nsDialogs::Show
  FunctionEnd

  Function TermousOptionsPageLeave
    ${NSD_GetState} $TermousDesktopShortcutCheckbox $TermousDesktopShortcut
    ${NSD_GetState} $TermousPathEntryCheckbox $TermousPathEntry
  FunctionEnd
  !macro customInstall
    !insertmacro termousDesktopCommand "verify-install-dir"
    !ifmacrodef termousRuntimeInstall
      !insertmacro termousRuntimeInstall
    !endif
    !insertmacro termousDesktopCommand "install"
    !insertmacro termousInstallerStage "正在完成安装…"
    !insertmacro termousWriteInstallDiscovery
    ${If} $TermousDesktopShortcut == ${BST_CHECKED}
      !insertmacro termousCreateDesktopShortcut
      WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "TermousCreateDesktopShortcut" "1"
    ${Else}
      WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "TermousCreateDesktopShortcut" "0"
    ${EndIf}

    ; 固定入口与 Electron 通知注册使用同一位置，避免生成第二份快捷方式。
    !insertmacro termousCreateStartMenuShortcut
    WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "TermousCreateStartMenuShortcut" "1"

    ${If} $TermousPathEntry == ${BST_CHECKED}
      !insertmacro termousAddInstallDirToUserPath
      WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "TermousAddToPath" "1"
    ${Else}
      !insertmacro termousRemoveInstallDirFromUserPath
      WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "TermousAddToPath" "0"
    ${EndIf}
    !insertmacro termousDesktopCommand "finalize"
    StrCpy $TermousDesktopPrepared ""
    !insertmacro termousInstallerStage "安装完成"
  !macroend
!endif

!macro termousRemoveLoginItem IDENTITY
    Push $0
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${IDENTITY}"
    ${If} $0 == '$\"$INSTDIR\${APP_EXECUTABLE_FILENAME}$\"'
    ${OrIf} $0 == "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ClearErrors
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${IDENTITY}"
      ${If} ${Errors}
        DetailPrint "未能移除 Termous 开机启动项，请在系统启动应用设置中检查。"
      ${Else}
        ; 可选的系统禁用标记可能不存在；启动命令已移除，不影响卸载继续。
        ClearErrors
        DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${IDENTITY}"
        ClearErrors
      ${EndIf}
    ${EndIf}
    Pop $0
!macroend

!macro customUnInstall
  !insertmacro termousDesktopBeforeUninstall
  ; 升级保留用户选择；正式卸载只清理当前安装目录的无参数启动项。
  ${IfNot} ${isUpdated}
    !insertmacro termousRemoveLoginItem "${APP_ID}"
    !if "${APP_ID}" == "com.termous.app"
      !insertmacro termousRemoveLoginItem "dev.termous.app"
    !endif
  ${EndIf}
  !insertmacro termousRemoveShortcut "$newDesktopLink"
  !insertmacro termousRemoveShortcut "$oldDesktopLink"
  !insertmacro termousRemoveShortcut "$newStartMenuLink"
  !insertmacro termousRemoveShortcut "$oldStartMenuLink"
  !ifdef MENU_FILENAME
    RMDir "$SMPROGRAMS\${MENU_FILENAME}"
  !endif
  ${IfNot} ${isUpdated}
    !insertmacro termousRemoveInstallDirFromUserPath
  ${EndIf}
!macroend

; 成功回调不新增卸载 Section，避免安装器自动显示组件选择页。
!macro customHeader
  ShowInstDetails hide
  ShowUninstDetails hide
  !ifmacrodef termousRuntimeGate
    !include /CHARSET=UTF8 "${BUILD_RESOURCES_DIR}\installer-processes.nsh"
  !endif
  !ifmacrodef termousRuntimeHeader
    !insertmacro termousRuntimeHeader
  !endif
  !insertmacro termousDesktopHeader
  !ifdef BUILD_UNINSTALLER
    Function un.onUninstSuccess
      !insertmacro termousRemoveInstallDiscovery
    FunctionEnd
  !endif
!macroend
