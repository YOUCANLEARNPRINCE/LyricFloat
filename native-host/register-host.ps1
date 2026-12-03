param(
  [Parameter(Mandatory = $true)]
  [string]$ExtensionId
)

$ErrorActionPreference = "Stop"

if ($ExtensionId -notmatch "^[a-p]{32}$") {
  throw "Invalid Chrome Extension ID '$ExtensionId'. Expected 32 lowercase characters (a-p)."
}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$hostExePath = Join-Path $scriptDir "lyricfloat-host.exe"
$hostBatPath = Join-Path $scriptDir "host.bat"
$targetHostPath = if (Test-Path $hostExePath) { $hostExePath } else { $hostBatPath }
$manifestPath = Join-Path $scriptDir "com.lyricfloat.host.json"

if (-not (Test-Path $targetHostPath)) {
  throw "Neither lyricfloat-host.exe nor host.bat found in $scriptDir"
}

$manifest = @{
  name            = "com.lyricfloat.host"
  description     = "LyricFloat Native Messaging Host"
  path            = $targetHostPath
  type            = "stdio"
  allowed_origins = @("chrome-extension://$ExtensionId/")
} | ConvertTo-Json -Depth 3

[System.IO.File]::WriteAllText($manifestPath, $manifest, [System.Text.UTF8Encoding]::new($false))

$regPaths = @(
  "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.lyricfloat.host",
  "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.lyricfloat.host"
)
foreach ($regPath in $regPaths) {
  New-Item -Path $regPath -Force | Out-Null
  Set-ItemProperty -Path $regPath -Name "(Default)" -Value $manifestPath
}

Write-Host "Registered LyricFloat Native Messaging Host:" -ForegroundColor Green
Write-Host "  Registry : $($regPaths -join ', ')"
Write-Host "  Manifest : $manifestPath"
Write-Host "  Host     : $targetHostPath"
Write-Host "  Origin   : chrome-extension://$ExtensionId/"
