# Master Expand-all → rebuild/publish website (DL-2).
# Scope: live dashboard only. No DingTalk / email / file sharing.
# Do NOT enable 51Talk_Dashboard_Hourly_Update while Master pipeline is active.
param(
  [string]$NodeExe = "C:\Program Files\nodejs\node.exe",
  [string]$WorkDir = "",
  [string]$RepoRoot = "",
  [string]$DashboardPs1 = "D:\Lens\Dashboard\update_dashboard.ps1",
  [switch]$SkipDashboard,
  [switch]$PlanOnly,
  [switch]$SkipExporter
)

$ErrorActionPreference = "Stop"

if (-not $WorkDir) {
  $WorkDir = Split-Path -Parent $PSScriptRoot
}
if (-not $RepoRoot) {
  $RepoRoot = Split-Path -Parent $WorkDir
}
if (-not (Test-Path $NodeExe)) {
  $NodeExe = "node"
}

$logDir = Join-Path $WorkDir "state"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir "expand_all_master_publish.log"

function Write-Log([string]$msg) {
  $now = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
  $entry = "[$now] $msg"
  Write-Host $entry
  Add-Content -Path $logFile -Value $entry
}

Write-Log "===== Expand-all Master Publish START ====="
Write-Log ("wrapper=" + $PSCommandPath)
Write-Log "WorkDir=$WorkDir RepoRoot=$RepoRoot"
Write-Log "Profile expected: D:\Lens\automation_chrome_profile"
Write-Log "Hourly task must stay DISABLED; Master remains producer."
# Identity lines — if a "cash sync" log shows these instead of lens-header build=, Scheduler ran Master not header sync.
try {
  $head = (git -C $RepoRoot rev-parse --short HEAD 2>$null)
  $br = (git -C $RepoRoot rev-parse --abbrev-ref HEAD 2>$null)
  if ($head) { Write-Log ("git=" + $br + " @" + $head) }
} catch {}
$req = Join-Path $WorkDir "REQUIRED_BUILD_STAMP"
if (Test-Path $req) {
  Write-Log ("header-sync-required-stamp=" + ((Get-Content $req -TotalCount 1).Trim()))
} else {
  Write-Log "header-sync-required-stamp=MISSING (this checkout lacks PR#11 gate files)"
}

$dashScratch = Join-Path $RepoRoot "scratch"
if (-not (Test-Path $dashScratch)) { New-Item -ItemType Directory -Force -Path $dashScratch | Out-Null }
$chromeAutoLock = Join-Path $dashScratch "chrome_automation.lock"
$lensHeaderLock = Join-Path $logDir "lens_cash_header_sync.lock"
$script:ChromeLockHeld = $false

function Release-ChromeAutoLock {
  if ($script:ChromeLockHeld -and (Test-Path $chromeAutoLock)) {
    try {
      $cur = Get-Content -Raw -Path $chromeAutoLock -ErrorAction SilentlyContinue | ConvertFrom-Json -ErrorAction SilentlyContinue
      if (-not $cur -or [int]$cur.pid -eq $PID) {
        Remove-Item -Force -ErrorAction SilentlyContinue $chromeAutoLock
      }
    } catch {
      Remove-Item -Force -ErrorAction SilentlyContinue $chromeAutoLock
    }
    $script:ChromeLockHeld = $false
  }
}

# Wait briefly if a short LensCashHeaderSync run is finishing before claiming automation_chrome_profile
$waitStart = Get-Date
while ((Test-Path $lensHeaderLock) -and (((Get-Date) - $waitStart).TotalSeconds -lt 120)) {
  $alive = $false
  try {
    $lObj = Get-Content -Raw -Path $lensHeaderLock | ConvertFrom-Json
    if ($lObj.pid -and (Get-Process -Id ([int]$lObj.pid) -ErrorAction SilentlyContinue)) { $alive = $true }
  } catch {}
  if (-not $alive) { break }
  Write-Log "Waiting for active LensCashHeaderSync to finish before Expand-all..."
  Start-Sleep -Seconds 5
}

if (Test-Path $chromeAutoLock) {
  try {
    $cObj = Get-Content -Raw -Path $chromeAutoLock | ConvertFrom-Json
    $cPid = [int]$cObj.pid
    $cAlive = ($cPid -gt 0 -and $cPid -ne $PID -and $null -ne (Get-Process -Id $cPid -ErrorAction SilentlyContinue))
    $cAge = if ($cObj.startedAtUtc) { [int](([DateTimeOffset]::UtcNow - [DateTimeOffset]::Parse($cObj.startedAtUtc)).TotalSeconds) } else { 0 }
    if ($cAlive -and $cAge -lt 1800) {
      Write-Log "REFUSE overlap: chrome_automation.lock held by pid=$cPid ageSec=$cAge"
      Write-Log "===== Expand-all Master Publish END exit=98 ====="
      exit 98
    }
  } catch {}
  Remove-Item -Force -ErrorAction SilentlyContinue $chromeAutoLock
}

if (-not $PlanOnly) {
  $lockPayload = @{ pid = $PID; caller = $PSCommandPath; startedAtUtc = [DateTimeOffset]::UtcNow.ToString("o") } | ConvertTo-Json -Compress
  Set-Content -Path $chromeAutoLock -Value $lockPayload -Encoding UTF8
  $script:ChromeLockHeld = $true
}

Set-Location $WorkDir

if ($PlanOnly) {
  & $NodeExe (Join-Path $WorkDir "src\expand_all_master_publish.js") --plan
  exit $LASTEXITCODE
}

if ($SkipExporter) {
  $skipCode = 1
  try {
    Write-Log "SkipExporter: multi-tab Expand-all only, then optional dashboard + gate"
    & $NodeExe (Join-Path $WorkDir "src\expand_all_multi_tab_driver.js")
    if ($LASTEXITCODE -ne 0) { $skipCode = $LASTEXITCODE; exit $skipCode }
    if (-not $SkipDashboard) {
      if (-not (Test-Path $DashboardPs1)) {
        Write-Log "ERROR: dashboard script missing: $DashboardPs1"
        $skipCode = 1
        exit 1
      }
      & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $DashboardPs1
      if ($LASTEXITCODE -ne 0) { $skipCode = $LASTEXITCODE; exit $skipCode }
    }
    & $NodeExe (Join-Path $WorkDir "src\expand_all_simulate.js") --strict
    $skipCode = $LASTEXITCODE
    Write-Log "===== Expand-all Master Publish END (skip exporter) exit=$skipCode ====="
    exit $skipCode
  } finally {
    Release-ChromeAutoLock
  }
}

$argList = @("--live")
if (-not $SkipDashboard) {
  if (-not (Test-Path $DashboardPs1)) {
    Write-Log "ERROR: dashboard script missing: $DashboardPs1"
    exit 1
  }
  $argList += "--with-dashboard"
  $argList += "--dashboard=$DashboardPs1"
}

Write-Log "Running: expand_all_master_publish.js $($argList -join ' ')"
$code = 1
try {
  & $NodeExe (Join-Path $WorkDir "src\expand_all_master_publish.js") @argList
  $code = $LASTEXITCODE
} finally {
  Release-ChromeAutoLock
}
Write-Log "===== Expand-all Master Publish END exit=$code ====="
exit $code
