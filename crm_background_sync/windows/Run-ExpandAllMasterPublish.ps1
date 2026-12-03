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

Set-Location $WorkDir

if ($PlanOnly) {
  & $NodeExe (Join-Path $WorkDir "src\expand_all_master_publish.js") --plan
  exit $LASTEXITCODE
}

if ($SkipExporter) {
  Write-Log "SkipExporter: multi-tab Expand-all only, then optional dashboard + gate"
  & $NodeExe (Join-Path $WorkDir "src\expand_all_multi_tab_driver.js")
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  if (-not $SkipDashboard) {
    if (-not (Test-Path $DashboardPs1)) {
      Write-Log "ERROR: dashboard script missing: $DashboardPs1"
      exit 1
    }
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $DashboardPs1
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }
  & $NodeExe (Join-Path $WorkDir "src\expand_all_simulate.js") --strict
  Write-Log "===== Expand-all Master Publish END (skip exporter) exit=$LASTEXITCODE ====="
  exit $LASTEXITCODE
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
& $NodeExe (Join-Path $WorkDir "src\expand_all_master_publish.js") @argList
$code = $LASTEXITCODE
Write-Log "===== Expand-all Master Publish END exit=$code ====="
exit $code
