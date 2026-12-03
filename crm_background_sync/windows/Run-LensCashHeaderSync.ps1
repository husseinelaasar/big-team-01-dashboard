# Near-realtime Lens cash MATCH sync.
# CASH tab -> Expand-all -> DOM scrape -> Area Sales hierarchy Export if ss=0 -> gate -> publish.
# Export watches Data Center\{day} (e.g. 3Dec) + Downloads via CDP; fail-fast + one retry on Aw Snap.
# No Master exporter fallback by default. Never kill Chrome mid-download wait.
# REFUSES to start unless REQUIRED_BUILD_STAMP matches lens_cash_header_sync.js BUILD_STAMP.
# Keep 51Talk_Dashboard_Hourly_Update DISABLED.
# ASCII-only file: PowerShell 5.1 breaks on Unicode arrows/dashes in double-quoted strings.
param(
  [string]$NodeExe = "C:\Program Files\nodejs\node.exe",
  [string]$WorkDir = "",
  [switch]$ProbeOnly,
  [switch]$SkipPublish,
  [switch]$AllowStampMismatch,
  # After git reset wiped committed live: re-apply last Area Sales fixture from state/ (no Chrome).
  [switch]$ReapplyLastFixture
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
Write-Log ("wrapper=" + $PSCommandPath)
Write-Log ("WorkDir=" + $WorkDir)
Write-Log ("pwd=" + (Get-Location).Path)
Set-Location $WorkDir

$jsPath = Join-Path $WorkDir "src\lens_cash_header_sync.js"
$reqPath = Join-Path $WorkDir "REQUIRED_BUILD_STAMP"
$stamp = "MISSING"
$required = "MISSING"

if (-not (Test-Path $jsPath)) {
  Write-Log ("REFUSE: missing " + $jsPath + " - wrong WorkDir / checkout")
  Write-Log "===== Lens Cash Header Sync END exit=96 ====="
  exit 96
}

try {
  $m = Select-String -Path $jsPath -Pattern "BUILD_STAMP\s*=\s*'([^']+)'" | Select-Object -First 1
  if ($m) { $stamp = $m.Matches[0].Groups[1].Value }
} catch {}
if (Test-Path $reqPath) {
  $required = (Get-Content -Path $reqPath -TotalCount 1).Trim()
}

Write-Log ("build-stamp-file=" + $stamp)
Write-Log ("required-stamp=" + $required)
Write-Log ("script=" + $jsPath)

$repoRoot = Split-Path -Parent $WorkDir
try {
  Push-Location $repoRoot
  $head = (git rev-parse --short HEAD 2>$null)
  $br = (git rev-parse --abbrev-ref HEAD 2>$null)
  if ($head) { Write-Log ("git=" + $br + " @" + $head) }
  Write-Log ("repoRoot=" + $repoRoot)
  Pop-Location
} catch {
  try { Pop-Location } catch {}
}

if ($stamp -eq "MISSING" -or $required -eq "MISSING" -or $stamp -ne $required) {
  Write-Log ("REFUSE: BUILD_STAMP gate failed (js='" + $stamp + "' required='" + $required + "').")
  Write-Log "This WorkDir is an OLD or partial checkout, or Task Scheduler points elsewhere."
  Write-Log "Fix: cd to the real Dashboard repo, then: git fetch, git reset --hard origin/cursor/fix-headline-cash-display-9c84"
  Write-Log "Also check Scheduled Task Actions WorkingDirectory for 51Talk_LensCash_Header_Sync."
  if (-not $AllowStampMismatch) {
    Write-Log "===== Lens Cash Header Sync END exit=97 ====="
    exit 97
  }
  Write-Log "WARN: -AllowStampMismatch set - continuing anyway (unsafe)"
}

$argsList = @()
if ($ReapplyLastFixture) {
  $argsList += "--reapply-last-fixture"
  if (-not $SkipPublish) { $argsList += "--publish" }
} elseif ($ProbeOnly) {
  $argsList += "--probe-only"
} else {
  $argsList += "--live"
  if (-not $SkipPublish) { $argsList += "--publish" }
}

Write-Log ("Running lens_cash_header_sync.js " + ($argsList -join " "))
& $NodeExe $jsPath @argsList
$code = $LASTEXITCODE
Write-Log ("===== Lens Cash Header Sync END exit=" + $code + " =====")
exit $code
