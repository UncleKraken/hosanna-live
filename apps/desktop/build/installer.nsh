; Extra steps for the Windows installer (included by electron-builder's NSIS script).
;
; Hosanna Live serves the phone/tablet remote on the church network, so Windows
; Firewall must let other devices reach it. Adding the rule here means the IT
; person is not asked "Allow access?" on a Sunday morning, and phones connect
; straight away. The rule is for this program only and only on Private/Domain
; networks (never Public Wi-Fi). It is removed again on uninstall.

!macro customInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Hosanna Live"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="Hosanna Live" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" enable=yes profile=private,domain'
!macroend

!macro customUnInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Hosanna Live"'
!macroend
