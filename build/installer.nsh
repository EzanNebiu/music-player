; Start-menu entry for uninstalling (the app is also listed in Settings > Apps > Installed apps).
!macro customInstall
  CreateShortCut "$SMPROGRAMS\Uninstall Music Player.lnk" "$INSTDIR\Uninstall Music Player.exe" "/currentuser" "$INSTDIR\Uninstall Music Player.exe" 0
!macroend

!macro customUnInstall
  Delete "$SMPROGRAMS\Uninstall Music Player.lnk"
!macroend
