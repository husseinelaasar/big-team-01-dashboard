# Unattended CRM → local website overlay refresh (no Chrome, no file sharing).
param(
  [string]$NodeExe = "C:\Program Files\nodejs\node.exe",
  [string]$WorkDir = ""
)

$ErrorActionPreference = "Stop"
if (-not $WorkDir) {
  $WorkDir = Split-Path -Parent $PSScriptRoot
}

if (-not (Test-Path $NodeExe)) {
  $NodeExe = "node"
}

Set-Location $WorkDir
& $NodeExe (Join-Path $WorkDir "src\refresh_site.js")
exit $LASTEXITCODE
