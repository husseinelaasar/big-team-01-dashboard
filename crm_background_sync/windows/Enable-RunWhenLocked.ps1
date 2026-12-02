# Enable Master (+ optional Expand-all) to run while the Windows session is LOCKED / logged off.
# PC must stay POWERED ON (sleep/hibernate off or wake timers on). Powered-OFF = impossible locally.
#
# Chrome Expand-all (Puppeteer + automation_chrome_profile) is most reliable when you are
# still logged in and only lock the screen (Win+L). True "log off" / Session 0 can break GUI Chrome.
#
# Usage (elevated PowerShell - will prompt once for Windows password; never paste it in chat):
#   .\Enable-RunWhenLocked.ps1
#   .\Enable-RunWhenLocked.ps1 -AlsoExpandAll
#   .\Enable-RunWhenLocked.ps1 -WhatIf
#
# Keep 51Talk_Dashboard_Hourly_Update DISABLED.

param(
  [string]$MasterTaskName = "51Talk_2Hourly_Master_Pipeline",
  [string]$ExpandAllTaskName = "51Talk_ExpandAll_Master_Publish",
  [switch]$AlsoExpandAll,
  [switch]$DisableSleep,
  [switch]$WhatIf
)

$ErrorActionPreference = "Stop"

function Get-TaskOrThrow([string]$name) {
  $t = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  if (-not $t) { throw "Scheduled task not found: $name" }
  return $t
}

function New-LockedSettings {
  # WakeToRun: wake from sleep if firmware allows wake timers
  return (New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -WakeToRun `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Hours 2) `
    -Compatibility Win8)
}

Write-Host "=== Enable run when LOCKED (PC must stay powered on) ==="
Write-Host "Master task: $MasterTaskName"
if ($AlsoExpandAll) { Write-Host "Expand-all:  $ExpandAllTaskName" }
Write-Host "KEEP: 51Talk_Dashboard_Hourly_Update DISABLED"
Write-Host ""
Write-Host "You will be prompted for the Windows account password."
Write-Host "Password stays on this PC in Task Scheduler - do NOT paste it in chat."
Write-Host ""

$master = Get-TaskOrThrow $MasterTaskName
$targets = @(@{ Name = $MasterTaskName; Task = $master })
if ($AlsoExpandAll) {
  $expand = Get-ScheduledTask -TaskName $ExpandAllTaskName -ErrorAction SilentlyContinue
  if ($expand) {
    $targets += @{ Name = $ExpandAllTaskName; Task = $expand }
  } else {
    Write-Host "SKIP: $ExpandAllTaskName not found yet (register it first)."
  }
}

if ($WhatIf) {
  Write-Host "WhatIf: would set LogonType=Password + WakeToRun + StartWhenAvailable on:"
  foreach ($x in $targets) { Write-Host "  - $($x.Name)" }
  return
}

$cred = Get-Credential -Message "Windows account that owns Master tasks (Run whether user is logged on or not)"
if (-not $cred) { throw "Credential prompt cancelled." }

$user = $cred.UserName
$pass = $cred.GetNetworkCredential().Password
$settings = New-LockedSettings

foreach ($x in $targets) {
  $name = $x.Name
  $existing = $x.Task
  $action = $existing.Actions
  $trigger = $existing.Triggers
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Password -RunLevel Highest

  Set-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
  # Store password for "Run whether user is logged on or not"
  schtasks.exe /Change /TN $name /RU $user /RP $pass /RL HIGHEST | Out-Null
  Write-Host "Updated: $name -> Run whether user is logged on or not + WakeToRun"
}

if ($DisableSleep) {
  Write-Host "Disabling sleep/hibernate (AC) so :10 jobs are not missed..."
  powercfg /change standby-timeout-ac 0 | Out-Null
  powercfg /change hibernate-timeout-ac 0 | Out-Null
  powercfg /change standby-timeout-dc 0 | Out-Null
  powercfg /change hibernate-timeout-dc 0 | Out-Null
  # Allow wake timers
  powercfg /SETACVALUEINDEX SCHEME_CURRENT SUB_SLEEP RTCWAKE 1 | Out-Null
  powercfg /SETDCVALUEINDEX SCHEME_CURRENT SUB_SLEEP RTCWAKE 1 | Out-Null
  powercfg /S SCHEME_CURRENT | Out-Null
  Write-Host "Sleep/hibernate timeouts set to 0; wake timers enabled."
}

Write-Host ""
Write-Host "DONE."
Write-Host "Recommended ops:"
Write-Host "  1) Leave the PC powered ON (lid open / plugged in)."
Write-Host "  2) Prefer Win+L (lock) instead of Sign out - Chrome Expand-all needs a session."
Write-Host "  3) Verify: Task Scheduler -> task -> Properties -> 'Run whether user is logged on or not'."
Write-Host "  4) Do NOT enable 51Talk_Dashboard_Hourly_Update."
