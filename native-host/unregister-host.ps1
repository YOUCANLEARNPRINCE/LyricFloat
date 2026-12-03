$ErrorActionPreference = "Stop"

$regPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.lyricfloat.host"
if (Test-Path $regPath) {
  Remove-Item -Path $regPath -Force
  Write-Host "Removed Registry Key: $regPath" -ForegroundColor Green
} else {
  Write-Host "Registry Key not present: $regPath" -ForegroundColor Yellow
}
