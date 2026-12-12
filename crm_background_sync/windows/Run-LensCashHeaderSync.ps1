# Near-realtime Lens cash MATCH sync (v1q).
# Path: CASH tab -> Expand-all -> BI XHR JSON -> DOM scrape (Export only with -TryExport).
# Gate: sum(SS) === Lens header. No Master exporter fallback by default.
# -Prep: one-shot stop schedules + kill automation chrome/node + clear lock (fewer manual steps).
# REFUSES unless REQUIRED_BUILD_STAMP matches lens_cash_header_sync.js BUILD_STAMP.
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
  [switch]$ForceClearRunLock,
  # Soft prep: disable schedules, kill automation chrome + header-sync node, clear lock.
  [switch]$Prep,
  # Last-resort hierarchy Export/xlsx (OFF by default; network+DOM preferred).
  [switch]$TryExport,
  # Prefer HTTP/QuickBI ticket+OLAP template when bearer+template exist (Chrome is fallback).
  [switch]$HttpFirst,
  # Do not apply stale morning Area xlsx as a silent "success" when Chrome misses.
  [switch]$SkipAreaSelfHeal,
  # Opt-in only: Area xlsx header-match heal (OFF by default — was recycling 59602 as success).
  [switch]$AllowAreaSelfHeal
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
  Write-Log "Fix: cd Dashboard repo, git fetch, git checkout cursor/fix-export-download-timeout-cb6a, git pull"
  if (-not $AllowStampMismatch) {
    Write-Log "===== Lens Cash Header Sync END exit=97 ====="
    exit 97
  }
  Write-Log "WARN: -AllowStampMismatch set - continuing anyway (unsafe)"
}

$lockPath = Join-Path $logDir "lens_cash_header_sync.lock"
$dashRoot = Split-Path -Parent $WorkDir
$dashScratch = Join-Path $dashRoot "scratch"
$dashUpdateLock = Join-Path $dashScratch "dashboard_update.lock"
$chromeAutoLock = Join-Path $dashScratch "chrome_automation.lock"

# Yield cleanly if hourly full dashboard update or Expand-all Chrome session is active (prevents profile & git collision).
if (-not $Prep -and -not $ProbeOnly -and -not $ReapplyLastFixture) {
  foreach ($extLock in @($dashUpdateLock, $chromeAutoLock)) {
    if (Test-Path $extLock) {
      try {
        $extObj = Get-Content -Raw -Path $extLock | ConvertFrom-Json
        $extPid = [int]$extObj.pid
        $extAlive = ($extPid -gt 0 -and $null -ne (Get-Process -Id $extPid -ErrorAction SilentlyContinue))
        $extAge = 0
        if ($extObj.startedAtUtc) {
          $extAge = [int](([DateTimeOffset]::UtcNow - [DateTimeOffset]::Parse($extObj.startedAtUtc)).TotalSeconds)
        }
        if ($extAlive -and $extAge -lt 1500) {
          Write-Log ("YIELD: active lock " + (Split-Path -Leaf $extLock) + " pid=" + $extPid + " ageSec=" + $extAge + " - skipping cycle to avoid Chrome/git collision")
          Write-Log "===== Lens Cash Header Sync END exit=0 (yielded) ====="
          exit 0
        }
      } catch {}
    }
  }
}

if ($Prep) {
  Write-Log "Prep: disable schedules + kill automation chrome/node + clear lock"
  try {
    Disable-ScheduledTask -TaskName "51Talk_LensCash_Header_Sync" -ErrorAction SilentlyContinue | Out-Null
    Disable-ScheduledTask -TaskName "51Talk_Dashboard_Hourly_Update" -ErrorAction SilentlyContinue | Out-Null
  } catch {}
  try {
    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
      Where-Object {
        ($_.Name -eq 'chrome.exe' -and $_.CommandLine -like '*automation_chrome_profile*') -or
        ($_.Name -match 'node' -and $_.CommandLine -like '*lens_cash_header_sync*')
      } |
      ForEach-Object {
        Write-Log ("Prep: stop pid=" + $_.ProcessId + " name=" + $_.Name)
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
      }
  } catch {
    Write-Log ("Prep kill soft-fail: " + $_.Exception.Message)
  }
  $ForceClearRunLock = $true
  Start-Sleep -Seconds 2
}

if ($ForceClearRunLock -and (Test-Path $lockPath)) {
  Write-Log ("ForceClearRunLock: removing " + $lockPath)
  Remove-Item -Force -ErrorAction SilentlyContinue $lockPath
}

# Auto-clear very old locks (hung Export waits) even without -ForceClearRunLock.
if ((Test-Path $lockPath) -and -not $ReapplyLastFixture) {
  try {
    $lockObj = Get-Content -Raw -Path $lockPath | ConvertFrom-Json
    $lockPid = [int]$lockObj.pid
    $alive = $false
    if ($lockPid -gt 0) {
      $alive = $null -ne (Get-Process -Id $lockPid -ErrorAction SilentlyContinue)
    }
    $ageSec = 0
    if ($lockObj.startedAtMs) {
      $ageSec = [int](([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [int64]$lockObj.startedAtMs) / 1000)
    }
    if ($alive -and $ageSec -gt 1200) {
      Write-Log ("stale lock ageSec=" + $ageSec + " > 20m - clearing hung lock pid=" + $lockPid)
      try { Stop-Process -Id $lockPid -Force -ErrorAction SilentlyContinue } catch {}
      Remove-Item -Force -ErrorAction SilentlyContinue $lockPath
    } elseif ($alive) {
      Write-Log ("REFUSE overlapping run: lock pid=" + $lockPid + " still alive ageSec=" + $ageSec + ". Use -Prep or -ForceClearRunLock if sure.")
      Write-Log "===== Lens Cash Header Sync END exit=98 ====="
      exit 98
    } else {
      Write-Log ("stale lock pid dead - clearing " + $lockPath)
      Remove-Item -Force -ErrorAction SilentlyContinue $lockPath
    }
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
  if ($TryExport) { $argsList += "--try-export" }
}

$code = 1
# API-first probe (no invented cash). Succeeds only when bearer + OLAP template + live parse gate exist.
$httpJs = Join-Path $WorkDir "src\lens_cash_http_sync.js"
if ((Test-Path $httpJs) -and -not $ProbeOnly -and -not $ReapplyLastFixture) {
  Write-Log "HTTP-FIRST: probing quickbi/ticket + OLAP template (no Chrome)"
  & $NodeExe $httpJs "--probe-only"
  $httpCode = $LASTEXITCODE
  Write-Log ("HTTP-FIRST exit=" + $httpCode)
  if ($httpCode -eq 0) {
    Write-Log "HTTP-FIRST produced a gated live cash read — Chrome skipped"
    $code = 0
  } else {
    Write-Log "HTTP-FIRST not ready — falling back to Chrome Lens sync"
  }
}

if ($code -ne 0) {
  Write-Log ("Running lens_cash_header_sync.js " + ($argsList -join " "))
  & $NodeExe $jsPath @argsList
  $code = $LASTEXITCODE
  Write-Log ("===== Lens Cash Header Sync END exit=" + $code + " =====")

  # One automatic Chrome retry before Area heal / stale alert.
  if ($code -ne 0 -and -not $ProbeOnly -and -not $ReapplyLastFixture) {
    Write-Log "RETRY: Chrome Lens sync once more after short wait"
    Start-Sleep -Seconds 8
    & $NodeExe $jsPath @argsList
    $code = $LASTEXITCODE
    Write-Log ("===== Lens Cash Header Sync RETRY END exit=" + $code + " =====")
  }
}

# Area xlsx self-heal is optional and must not mask a live miss with a morning export.
if ($code -ne 0 -and -not $ProbeOnly -and -not $ReapplyLastFixture -and $AllowAreaSelfHeal -and -not $SkipAreaSelfHeal) {
  $healJs = Join-Path $WorkDir "src\lens_cash_area_self_heal.js"
  if (Test-Path $healJs) {
    Write-Log "SELF-HEAL: AllowAreaSelfHeal set — trying Area xlsx header-match (freshness gated in JS)"
    $healArgs = @("--max-age-ms=2700000")
    if (-not $SkipPublish) { $healArgs += "--publish" }
    & $NodeExe $healJs @healArgs
    $healCode = $LASTEXITCODE
    Write-Log ("SELF-HEAL area exit=" + $healCode)
    if ($healCode -eq 0) { $code = 0 }
  }
}

if ($code -ne 0 -and -not $ProbeOnly) {
  Write-Log "STALE: writing scratch/stale_alert.json — live Lens cash was not read; refusing silent success"
  $alert = Join-Path (Split-Path -Parent $WorkDir) "scratch\stale_alert.json"
  $alertObj = [ordered]@{
    stale = $true
    checkedAtCairo = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    reason = "lens_cash_sync_failed_after_http_and_chrome_retry"
    autoSend = $false
    suggestedChannels = @("Cursor chat / Project", "DingTalk to Hussein (manual only)")
    note = "Do not publish invented cash. Fix LP bearer/OLAP template or Chrome BI iframe, then re-run."
  }
  try {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $alert) | Out-Null
    ($alertObj | ConvertTo-Json -Depth 5) | Set-Content -Encoding utf8 -Path $alert
    Write-Log ("STALE alert written " + $alert)
  } catch {
    Write-Log ("STALE alert write soft-fail: " + $_.Exception.Message)
  }
}

# Watchdog: if Pages/live still stale vs Lens (~20m), leave stale marker / re-trigger heal note
$watchJs = Join-Path $WorkDir "src\lens_pages_stale_watchdog.js"
if ((Test-Path $watchJs) -and -not $ProbeOnly) {
  Write-Log "WATCHDOG: checking Pages freshness vs Lens"
  & $NodeExe $watchJs "--max-age-min=20" "--alert-age-min=30"
  Write-Log ("WATCHDOG exit=" + $LASTEXITCODE)
}

exit $code
