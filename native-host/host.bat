@echo off
where node >nul 2>nul
if %ERRORLEVEL%==0 (
  node "%~dp0host.js" %*
) else (
  "%ProgramFiles%\nodejs\node.exe" "%~dp0host.js" %*
)
