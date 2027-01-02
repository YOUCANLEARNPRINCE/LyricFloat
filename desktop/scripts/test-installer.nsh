; A fixed folder in the user's home folder. Programs that run inside an app package, such as the
; one that updates this test app, can only change a private copy of AppData.
!macro preInit
  SetRegView 64
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$PROFILE\${PRODUCT_NAME}"
!macroend
