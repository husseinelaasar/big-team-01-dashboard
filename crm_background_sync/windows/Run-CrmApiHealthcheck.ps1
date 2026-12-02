param(
  [string]$NodeExe = "C:\Program Files\nodejs\node.exe",
  [string]$WorkDir = ""
)

$ErrorActionPreference = "Continue"

if (-not $WorkDir) {
  $WorkDir = Split-Path -Parent $PSScriptRoot
}

$logDir = Join-Path $WorkDir "state"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir "healthcheck.log"

function Write-Log([string]$msg) {
  $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
  Add-Content -Path $logFile -Value $line
  Write-Host $line
}

Write-Log "Starting CRM API background healthcheck"
Set-Location $WorkDir

# Prefer process/machine env; optionally load .env via Node config loader.
& $NodeExe (Join-Path $WorkDir "src\healthcheck.js") 2>&1 | ForEach-Object { Write-Log $_ }
$code = $LASTEXITCODE
Write-Log "Finished with exit code $code"
exit $code
