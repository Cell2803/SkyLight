Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "LogicLib.nsh"
!define VERSION "0.9.0"
!define APPKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\SkyLightWindows"
!define WVKEY "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
!ifndef BINDIR
  !define BINDIR "target\x86_64-pc-windows-gnu\release"
!endif
Name "SkyLight"
OutFile "SkyLight-0.9.0-Windows-x64.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\SkyLight"
SetCompressor /SOLID lzma
VIProductVersion "0.9.0.0"
VIAddVersionKey "FileDescription" "Instalar SkyLight para Windows"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductName" "SkyLight"
VIAddVersionKey "LegalCopyright" "SkyLight"
!define MUI_ICON "icons\icon.ico"
!define MUI_UNICON "icons\icon.ico"
!define MUI_WELCOMEPAGE_TITLE "SkyLight para Windows"
!define MUI_WELCOMEPAGE_TEXT "Converse por texto, voz e vídeo e compartilhe a tela com a sua sala.$\r$\n$\r$\nO SkyLight será instalado somente para você. Nenhum adaptador de rede será adicionado.$\r$\n$\r$\nFeche outras janelas do SkyLight antes de atualizar."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\SkyLight.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir o SkyLight"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "PortugueseBR"

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_OK "Este instalador requer Windows 10 ou 11 de 64 bits." /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

Section
  SetShellVarContext current
  SetRegView 32
  ReadRegStr $0 HKLM "${WVKEY}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "${WVKEY}" "pv"
  ${EndIf}
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    MessageBox MB_OKCANCEL "O SkyLight precisa do Microsoft Edge WebView2. Clique em OK para baixar e instalar o componente oficial da Microsoft." /SD IDCANCEL IDOK download
    Abort
    download:
    DetailPrint "Instalando o Microsoft Edge WebView2..."
    InitPluginsDir
    SetOutPath "$PLUGINSDIR"
    nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "try { [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing https://go.microsoft.com/fwlink/p/?LinkId=2124703 -OutFile WebView2Setup.exe; $$s=Get-AuthenticodeSignature .\WebView2Setup.exe; if ($$s.Status -ne 0 -or $$s.SignerCertificate.Subject -notmatch $\'CN=Microsoft Corporation,$\') {exit 1}; exit (Start-Process .\WebView2Setup.exe -ArgumentList /install -Wait -PassThru).ExitCode } catch {exit 1}"'
    Pop $0
    ${If} $0 != 0
      MessageBox MB_OK "Não foi possível instalar o WebView2. Instale o componente pelo site da Microsoft e abra este instalador novamente." /SD IDOK
      Abort
    ${EndIf}
  ${EndIf}
  SetRegView 64
  SetOutPath "$INSTDIR"
  File /oname=SkyLight.exe "${BINDIR}\skylight.exe"
  !if /FileExists "${BINDIR}\WebView2Loader.dll"
    File "${BINDIR}\WebView2Loader.dll"
  !endif
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  CreateShortcut "$SMPROGRAMS\SkyLight.lnk" "$INSTDIR\SkyLight.exe"
  CreateShortcut "$DESKTOP\SkyLight.lnk" "$INSTDIR\SkyLight.exe"
  WriteRegStr HKCU "${APPKEY}" "DisplayName" "SkyLight"
  WriteRegStr HKCU "${APPKEY}" "DisplayIcon" "$INSTDIR\SkyLight.exe"
  WriteRegStr HKCU "${APPKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${APPKEY}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKCU "${APPKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${APPKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  Delete "$SMPROGRAMS\SkyLight.lnk"
  Delete "$DESKTOP\SkyLight.lnk"
  Delete "$INSTDIR\SkyLight.exe"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\Desinstalar.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${APPKEY}"
SectionEnd
