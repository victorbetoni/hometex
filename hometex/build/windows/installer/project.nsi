Unicode true

!include "wails_tools.nsh"

VIProductVersion "${INFO_PRODUCTVERSION}.0"
VIFileVersion    "${INFO_PRODUCTVERSION}.0"

VIAddVersionKey "CompanyName"     "${INFO_COMPANYNAME}"
VIAddVersionKey "FileDescription" "${INFO_PRODUCTNAME} Installer"
VIAddVersionKey "ProductVersion"  "${INFO_PRODUCTVERSION}"
VIAddVersionKey "FileVersion"     "${INFO_PRODUCTVERSION}"
VIAddVersionKey "LegalCopyright"  "${INFO_COPYRIGHT}"
VIAddVersionKey "ProductName"     "${INFO_PRODUCTNAME}"

ManifestDPIAware true

!include "MUI.nsh"

!define MUI_ICON "..\icon.ico"
!define MUI_UNICON "..\icon.ico"
!define MUI_FINISHPAGE_NOAUTOCLOSE
!define MUI_ABORTWARNING

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_INSTFILES

!define MUI_LANGDLL_ALLLANGUAGES
!define MUI_LANGDLL_WINDOWTITLE "${INFO_PRODUCTNAME}"
!define MUI_LANGDLL_INFO "Idioma / Language:"
!insertmacro MUI_LANGUAGE "PortugueseBR"
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Spanish"
!insertmacro MUI_LANGUAGE "Russian"
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_RESERVEFILE_LANGDLL
!define LANG_REG_KEY "Software\HomeTeX"

Name "${INFO_PRODUCTNAME}"
OutFile "..\..\bin\${INFO_PROJECTNAME}-${ARCH}-installer.exe"
!ifdef WAILS_INSTALL_SCOPE
  !if "${WAILS_INSTALL_SCOPE}" == "user"
    InstallDir "$LOCALAPPDATA\Programs\${INFO_PRODUCTNAME}"
  !else
    InstallDir "$PROGRAMFILES64\${INFO_COMPANYNAME}\${INFO_PRODUCTNAME}"
  !endif
!else
  InstallDir "$PROGRAMFILES64\${INFO_COMPANYNAME}\${INFO_PRODUCTNAME}"
!endif
ShowInstDetails show

Function .onInit
   !insertmacro wails.checkArchitecture
   StrCpy $LANGUAGE ${LANG_PORTUGUESEBR}
   !insertmacro MUI_LANGDLL_DISPLAY
FunctionEnd

Function un.onInit
   SetRegView 64
   ReadRegStr $0 HKLM "${LANG_REG_KEY}" "Language"
   StrCpy $LANGUAGE ${LANG_PORTUGUESEBR}
   ${If} $0 == "en"
      StrCpy $LANGUAGE ${LANG_ENGLISH}
   ${ElseIf} $0 == "es"
      StrCpy $LANGUAGE ${LANG_SPANISH}
   ${ElseIf} $0 == "ru"
      StrCpy $LANGUAGE ${LANG_RUSSIAN}
   ${ElseIf} $0 == "zh"
      StrCpy $LANGUAGE ${LANG_SIMPCHINESE}
   ${EndIf}
FunctionEnd

Section
    !insertmacro wails.setShellContext

    !insertmacro wails.webview2runtime

    SetOutPath $INSTDIR

    !insertmacro wails.files

    CreateShortcut "$SMPROGRAMS\${INFO_PRODUCTNAME}.lnk" "$INSTDIR\${PRODUCT_EXECUTABLE}"
    CreateShortCut "$DESKTOP\${INFO_PRODUCTNAME}.lnk" "$INSTDIR\${PRODUCT_EXECUTABLE}"

    !insertmacro wails.associateFiles
    !insertmacro wails.associateCustomProtocols

    !insertmacro wails.writeUninstaller

    StrCpy $0 "pt"
    ${If} $LANGUAGE == ${LANG_ENGLISH}
        StrCpy $0 "en"
    ${ElseIf} $LANGUAGE == ${LANG_SPANISH}
        StrCpy $0 "es"
    ${ElseIf} $LANGUAGE == ${LANG_RUSSIAN}
        StrCpy $0 "ru"
    ${ElseIf} $LANGUAGE == ${LANG_SIMPCHINESE}
        StrCpy $0 "zh"
    ${EndIf}
    SetRegView 64
    WriteRegStr HKLM "${LANG_REG_KEY}" "Language" $0
    DeleteRegValue HKCU "${LANG_REG_KEY}" "Language"
SectionEnd

Section "uninstall"
    !insertmacro wails.setShellContext

    RMDir /r "$AppData\${PRODUCT_EXECUTABLE}"

    RMDir /r $INSTDIR

    Delete "$SMPROGRAMS\${INFO_PRODUCTNAME}.lnk"
    Delete "$DESKTOP\${INFO_PRODUCTNAME}.lnk"

    !insertmacro wails.unassociateFiles
    !insertmacro wails.unassociateCustomProtocols

    !insertmacro wails.deleteUninstaller

    SetRegView 64
    DeleteRegKey HKLM "${LANG_REG_KEY}"
    DeleteRegKey HKCU "${LANG_REG_KEY}"
SectionEnd
