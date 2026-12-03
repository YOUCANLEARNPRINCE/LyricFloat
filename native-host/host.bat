@echo off
where node >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  node "%~dp0host.js"
) else (
  "C:\Program Files\nodejs\node.exe" "%~dp0host.js"
)
