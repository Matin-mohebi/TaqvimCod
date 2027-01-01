; windows-installer.nsi — NSIS installer for TaqvimCod (Neutralino shell).
;
; Build (CI, windows runner):
;   makensis /DVERSION=1.9.2 /DVERSION4=1.9.2.0 ^
;            /DSRC_DIR=C:\path\to\desktop-raw ^
;            /DOUTFILE=C:\path\to\TaqvimCod-v1.9.2-win-x64-setup.exe ^
;            scripts\windows-installer.nsi
;
; SRC_DIR must contain TaqvimCod-win_x64.exe and resources.neu
; (resources.neu has to stay next to the installed executable).
; Defaults below assume makensis is run from the repo root after a local
; Neutralino build. The installer is unsigned, so SmartScreen will warn
; ("More info" -> "Run anyway") until a code-signing certificate is used.

Unicode True

!ifndef VERSION
  !define VERSION "0.0.0"
!endif
!ifndef VERSION4
  ; VIProductVersion needs a four-part version; VERSION is semver x.y.z.
  !define VERSION4 "${VERSION}.0"
!endif
!ifndef SRC_DIR
  !define SRC_DIR "webapp\desktop-dist\TaqvimCod"
!endif
!ifndef OUTFILE
  !define OUTFILE "TaqvimCod-v${VERSION}-win-x64-setup.exe"
!endif

!include "MUI2.nsh"
!include "LogicLib.nsh"

Name "TaqvimCod"
OutFile "${OUTFILE}"
InstallDir "$PROGRAMFILES64\TaqvimCod"
InstallDirRegKey HKLM "Software\TaqvimCod" "InstallDir"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
BrandingText "TaqvimCod ${VERSION}"

VIProductVersion "${VERSION4}"
VIAddVersionKey "ProductName" "TaqvimCod"
VIAddVersionKey "FileVersion" "${VERSION4}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "TaqvimCod installer"

!define MUI_ABORTWARNING
; No .ico asset in the repo yet (only PNG icons), so MUI_ICON is left at the
; NSIS default. Point MUI_ICON/MUI_UNICON at an .ico here once one exists.

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\TaqvimCod-win_x64.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Run TaqvimCod"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Section "TaqvimCod" SecMain
  SectionIn RO
  SetOutPath "$INSTDIR"
  File "${SRC_DIR}\TaqvimCod-win_x64.exe"
  File "${SRC_DIR}\resources.neu"

  CreateDirectory "$SMPROGRAMS\TaqvimCod"
  CreateShortcut "$SMPROGRAMS\TaqvimCod\TaqvimCod.lnk" "$INSTDIR\TaqvimCod-win_x64.exe"
  CreateShortcut "$DESKTOP\TaqvimCod.lnk" "$INSTDIR\TaqvimCod-win_x64.exe"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKLM "Software\TaqvimCod" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\TaqvimCod" "DisplayName" "TaqvimCod"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\TaqvimCod" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\TaqvimCod" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\TaqvimCod" "DisplayIcon" "$INSTDIR\TaqvimCod-win_x64.exe"
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\TaqvimCod" "NoModify" 1
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\TaqvimCod" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\TaqvimCod\TaqvimCod.lnk"
  RMDir "$SMPROGRAMS\TaqvimCod"
  Delete "$DESKTOP\TaqvimCod.lnk"
  Delete "$INSTDIR\TaqvimCod-win_x64.exe"
  Delete "$INSTDIR\resources.neu"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\TaqvimCod"
  DeleteRegKey HKLM "Software\TaqvimCod"
SectionEnd
