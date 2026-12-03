# Near-realtime Lens cash MATCH sync.
# Fixed class → CASH tab → Expand-all → DOM scrape → hierarchy ⋯ Export if ss=0 → gate → publish.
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

$jsPath = Join-Path $WorkDir "src\lens_cash_header_sync.js"
$stamp = "MISSING"
try {
  $m = Select-String -Path $jsPath -Pattern "BUILD_STAMP\s*=\s*'([^']+)'" | Select-Object -First 1
  if ($m) { $stamp = $m.Matches[0].Groups[1].Value }
} catch {}
Write-Log ("build-stamp-file=" + $stamp)
Write-Log ("script=" + $jsPath)
try {
  $repoRoot = Split-Path -Parent $WorkDir
  Push-Location $repoRoot
  $head = (git rev-parse --short HEAD 2>$null)
  $br = (git rev-parse --abbrev-ref HEAD 2>$null)
  if ($head) { Write-Log ("git=" + $br + " @" + $head) }
  Pop-Location
} catch {}

$argsList = @()
if ($ProbeOnly) {
  $argsList += "--probe-only"
} else {
  $argsList += "--live"
  if (-not $SkipPublish) { $argsList += "--publish" }
}

Write-Log ("Running lens_cash_header_sync.js " + ($argsList -join " "))
& $NodeExe $jsPath @argsList
$code = $LASTEXITCODE
Write-Log "===== Lens Cash Header Sync END exit=$code ====="
exit $code
