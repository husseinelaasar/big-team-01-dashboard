# Near-realtime Lens cash MATCH sync (no Excel download).
# Expand-all → scrape SS rows → apply so sum(reps)=Lens REVENUE CASH → gate → publish.
# Refuses headline-only split publishes. Keep 51Talk_Dashboard_Hourly_Update DISABLED.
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
