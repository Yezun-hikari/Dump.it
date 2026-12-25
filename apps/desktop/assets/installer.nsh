!macro customInstall
  WriteRegStr HKCU "Software\Classes\dumpit" "" "URL:Dump.it"
  WriteRegStr HKCU "Software\Classes\dumpit" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\dumpit\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\dumpit\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\dumpit"
    ; Electron adds this one for notifications (setToastActivatorCLSID in main.js)
    DeleteRegKey HKCU "Software\Classes\CLSID\{0B0C1F0E-6C0B-4B7E-9C55-0D7B5A1F2E64}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
  ${endIf}
!macroend
