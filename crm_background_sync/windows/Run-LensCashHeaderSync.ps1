# Near-realtime Lens cash MATCH sync.
# CASH tab -> Expand-all -> DOM scrape -> Area Sales hierarchy Export/Download if ss=0 -> gate -> publish.
# CDP Page.downloadWillBegin/Progress; Export dialog + post-Export Download link; phased wait.
# Single-instance lock refuses overlapping runs. Fail-fast + one fresh-browser retry.
# After hard-reset wiped live: -ReapplyLastFixture restores state/lens_cash_expand_all_last_good.json.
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
  [switch]$ReapplyLastFixture,
  # Force clear stale/hung run lock (only when sure no other sync is running).
  [switch]$ForceClearRunLock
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

$lockPath = Join-Path $logDir "lens_cash_header_sync.lock"
if ($ForceClearRunLock -and (Test-Path $lockPath)) {
  Write-Log ("ForceClearRunLock: removing " + $lockPath)
  Remove-Item -Force -ErrorAction SilentlyContinue $lockPath
}

# Wrapper pre-check: refuse if another Node sync still holds the lock (overlap 20:02+20:12).
if ((Test-Path $lockPath) -and -not $ReapplyLastFixture) {
  try {
    $lockObj = Get-Content -Raw -Path $lockPath | ConvertFrom-Json
    $lockPid = [int]$lockObj.pid
    $alive = $false
    if ($lockPid -gt 0) {
      $alive = $null -ne (Get-Process -Id $lockPid -ErrorAction SilentlyContinue)
    }
    if ($alive) {
      Write-Log ("REFUSE overlapping run: lock pid=" + $lockPid + " still alive. Stop 51Talk_LensCash_Header_Sync / hung node, or -ForceClearRunLock if sure.")
      Write-Log "===== Lens Cash Header Sync END exit=98 ====="
      exit 98
    }
    Write-Log ("stale lock pid dead - clearing " + $lockPath)
    Remove-Item -Force -ErrorAction SilentlyContinue $lockPath
  } catch {
    Write-Log ("lock pre-check soft-fail: " + $_.Exception.Message)
  }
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
