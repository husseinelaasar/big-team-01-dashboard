# Master Expand-all → rebuild/publish website (DL-2).
# Scope: live dashboard only. No DingTalk / email / file sharing.
# Do NOT enable 51Talk_Dashboard_Hourly_Update while Master pipeline is active.
param(
  [string]$NodeExe = "C:\Program Files\nodejs\node.exe",
  [string]$WorkDir = "",
  [string]$RepoRoot = "",
  [string]$DashboardPs1 = "D:\Lens\Dashboard\update_dashboard.ps1",
  # Hard wall-clock cap for Expand-all node work (default 20 min). On expiry: kill tree + release lock.
  [int]$TimeoutSec = 1200,
  # If an existing chrome_automation.lock is older than this and still "alive", treat as hung: kill + clear.
  [int]$LockExpireSec = 1500,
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

function Stop-ProcessTree([int]$RootPid) {
  if ($RootPid -le 0) { return }
  try {
    $children = Get-CimInstance Win32_Process -Filter "ParentProcessId=$RootPid" -ErrorAction SilentlyContinue
    foreach ($child in $children) {
      Stop-ProcessTree -RootPid ([int]$child.ProcessId)
    }
  } catch {}
  try { Stop-Process -Id $RootPid -Force -ErrorAction SilentlyContinue } catch {}
  try { & cmd.exe /c "taskkill /F /T /PID $RootPid" 2>$null | Out-Null } catch {}
}

function Invoke-NodeWithTimeout {
  param(
    [string]$Exe,
    [string[]]$ArgumentList,
    [string]$WorkingDirectory,
    [int]$TimeoutSeconds
  )
  if ($TimeoutSeconds -le 0) {
    Push-Location $WorkingDirectory
    try {
      & $Exe @ArgumentList
      return [int]$LASTEXITCODE
    } finally {
      Pop-Location
    }
  }
  $stdout = Join-Path $env:TEMP ("expand_all_stdout_{0}.log" -f $PID)
  $stderr = Join-Path $env:TEMP ("expand_all_stderr_{0}.log" -f $PID)
  Remove-Item -Force -ErrorAction SilentlyContinue $stdout, $stderr
  $argLine = ($ArgumentList | ForEach-Object {
    if ($_ -match '\s') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ }
  }) -join ' '
  $proc = Start-Process -FilePath $Exe -ArgumentList $argLine -WorkingDirectory $WorkingDirectory `
    -NoNewWindow -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
  if (-not $proc) { throw "Failed to start $Exe" }
  $finished = $proc.WaitForExit($TimeoutSeconds * 1000)
  if (-not $finished) {
    Write-Log ("TIMEOUT: expand node pid={0} exceeded {1}s - killing process tree and releasing chrome_automation.lock" -f $proc.Id, $TimeoutSeconds)
    Stop-ProcessTree -RootPid ([int]$proc.Id)
    try { if (-not $proc.HasExited) { $proc.Kill() } } catch {}
    Start-Sleep -Seconds 2
    Release-ChromeAutoLock
    Remove-Item -Force -ErrorAction SilentlyContinue $chromeAutoLock
    return 124
  }
  return [int]$proc.ExitCode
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
    if ($cAlive -and $cAge -ge $LockExpireSec) {
      Write-Log "STALE LOCK: chrome_automation.lock pid=$cPid ageSec=$cAge >= LockExpireSec=$LockExpireSec - killing hung holder and clearing"
      Stop-ProcessTree -RootPid $cPid
      Remove-Item -Force -ErrorAction SilentlyContinue $chromeAutoLock
    } elseif ($cAlive -and $cAge -lt $LockExpireSec) {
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
    Write-Log "SkipExporter: multi-tab Expand-all only, then optional dashboard + gate (TimeoutSec=$TimeoutSec)"
    $skipCode = Invoke-NodeWithTimeout -Exe $NodeExe -ArgumentList @((Join-Path $WorkDir "src\expand_all_multi_tab_driver.js")) -WorkingDirectory $WorkDir -TimeoutSeconds $TimeoutSec
    if ($skipCode -ne 0) { exit $skipCode }
    if (-not $SkipDashboard) {
      if (-not (Test-Path $DashboardPs1)) {
        Write-Log "ERROR: dashboard script missing: $DashboardPs1"
        $skipCode = 1
        exit 1
      }
      & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $DashboardPs1
      if ($LASTEXITCODE -ne 0) { $skipCode = $LASTEXITCODE; exit $skipCode }
    }
    $skipCode = Invoke-NodeWithTimeout -Exe $NodeExe -ArgumentList @((Join-Path $WorkDir "src\expand_all_simulate.js"), "--strict") -WorkingDirectory $WorkDir -TimeoutSeconds ([Math]::Min(300, $TimeoutSec))
    Write-Log "===== Expand-all Master Publish END (skip exporter) exit=$skipCode ====="
    exit $skipCode
  } finally {
    Release-ChromeAutoLock
  }
}

$argList = @((Join-Path $WorkDir "src\expand_all_master_publish.js"), "--live")
if (-not $SkipDashboard) {
  if (-not (Test-Path $DashboardPs1)) {
    Write-Log "ERROR: dashboard script missing: $DashboardPs1"
    exit 1
  }
  $argList += "--with-dashboard"
  $argList += "--dashboard=$DashboardPs1"
}

Write-Log "Running: expand_all_master_publish.js $($argList[1..($argList.Length-1)] -join ' ') (TimeoutSec=$TimeoutSec LockExpireSec=$LockExpireSec)"
$code = 1
try {
  $code = Invoke-NodeWithTimeout -Exe $NodeExe -ArgumentList $argList -WorkingDirectory $WorkDir -TimeoutSeconds $TimeoutSec
} finally {
  Release-ChromeAutoLock
}
Write-Log "===== Expand-all Master Publish END exit=$code ====="
exit $code
