# Near-realtime Lens REVENUE CASH header sync (no Excel download).
# Reads on-screen cash from ME Lens, patches live_crm_data.js, publishes site.
# Keep 51Talk_Dashboard_Hourly_Update DISABLED. Full Expand-all remains hourly for SS detail.
param(
  [string]$NodeExe = "C:\Program Files\nodejs\node.exe",
  [string]$WorkDir = "",
  [switch]$ProbeOnly,
  [switch]$SkipPublish
)

$ErrorActionPreference = "Stop"
if (-not $WorkDir) { $WorkDir = Split-Path -Parent $PSScriptRoot }
if (-not (Test-Path $NodeExe)) { $NodeExe = "node" }

$logDir = Join-Path $WorkDir "state"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir "lens_cash_header_sync.log"

function Write-Log([string]$msg) {
  $entry = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
  Write-Host $entry
  Add-Content -Path $logFile -Value $entry
}

Write-Log "===== Lens Cash Header Sync START ====="
Set-Location $WorkDir

$argsList = @()
if ($ProbeOnly) {
  $argsList += "--probe-only"
} else {
  $argsList += "--live"
  if (-not $SkipPublish) { $argsList += "--publish" }
}

Write-Log ("Running lens_cash_header_sync.js " + ($argsList -join " "))
& $NodeExe (Join-Path $WorkDir "src\lens_cash_header_sync.js") @argsList
$code = $LASTEXITCODE
Write-Log "===== Lens Cash Header Sync END exit=$code ====="
exit $code
