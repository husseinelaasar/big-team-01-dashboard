# Enable Master (+ optional Expand-all) to keep running while the screen is LOCKED (Win+L).
# PC must stay POWERED ON. Powered-OFF = impossible locally.
#
# Preferred ops: stay logged in + Win+L. Password logon ("Run whether user is logged on or not")
# is best-effort; if account mapping fails we keep Interactive logon + WakeToRun (still OK for Win+L).
#
# Usage (elevated PowerShell):
#   .\Enable-RunWhenLocked.ps1
#   .\Enable-RunWhenLocked.ps1 -AlsoExpandAll -DisableSleep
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

function Resolve-TaskUserId {
  $who = (whoami.exe).Trim()
  if (-not $who) { throw "whoami returned empty user id." }
  return $who
}

function New-LockedSettings {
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
  Write-Host "WhatIf: would apply WakeToRun (+ optional Password logon) on:"
  foreach ($x in $targets) { Write-Host "  - $($x.Name)" }
  return
}

$settings = New-LockedSettings
$defaultUser = Resolve-TaskUserId
Write-Host "Using Windows account: $defaultUser"
Write-Host "Enter the password for THAT account only (leave username as-is in the dialog)."
Write-Host "Password stays on this PC in Task Scheduler - do NOT paste it in chat."
Write-Host ""

$cred = $null
try {
  $cred = Get-Credential -UserName $defaultUser -Message "Password for $defaultUser (for Task Scheduler)"
} catch {
  Write-Host "Credential dialog unavailable; continuing with logged-on (Interactive) mode only."
}

$passwordModeOk = $false
if ($cred -and $cred.UserName -and $cred.GetNetworkCredential().Password) {
  $user = $cred.UserName.Trim()
  if ($user -notmatch '[\\@]') {
    $user = "$env:USERDOMAIN\$user"
  }
  $pass = $cred.GetNetworkCredential().Password

  foreach ($x in $targets) {
    $name = $x.Name
    $existing = Get-ScheduledTask -TaskName $name
    $action = $existing.Actions
    $trigger = $existing.Triggers
    try {
      $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Password -RunLevel Highest
      Set-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
      schtasks.exe /Change /TN $name /RU $user /RP $pass /RL HIGHEST | Out-Null
      Write-Host "Updated: $name -> Run whether user is logged on or not + WakeToRun"
      $passwordModeOk = $true
    } catch {
      Write-Host "WARN: Password logon failed for $name : $($_.Exception.Message)"
      Write-Host "Falling back to Interactive (logged-on) + WakeToRun - Win+L still works."
      $principal = New-ScheduledTaskPrincipal -UserId $defaultUser -LogonType Interactive -RunLevel Highest
      Set-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
      Write-Host "Updated: $name -> Run only when user is logged on + WakeToRun"
    }
  }
} else {
  Write-Host "No usable password entered; applying Interactive + WakeToRun (OK for Win+L)."
  foreach ($x in $targets) {
    $name = $x.Name
    $existing = Get-ScheduledTask -TaskName $name
    $action = $existing.Actions
    $trigger = $existing.Triggers
    $principal = New-ScheduledTaskPrincipal -UserId $defaultUser -LogonType Interactive -RunLevel Highest
    Set-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
    Write-Host "Updated: $name -> Run only when user is logged on + WakeToRun"
  }
}

if ($DisableSleep) {
  Write-Host "Disabling sleep/hibernate (AC) so :10 jobs are not missed..."
  powercfg /change standby-timeout-ac 0 | Out-Null
  powercfg /change hibernate-timeout-ac 0 | Out-Null
  powercfg /change standby-timeout-dc 0 | Out-Null
  powercfg /change hibernate-timeout-dc 0 | Out-Null
  powercfg /SETACVALUEINDEX SCHEME_CURRENT SUB_SLEEP RTCWAKE 1 | Out-Null
  powercfg /SETDCVALUEINDEX SCHEME_CURRENT SUB_SLEEP RTCWAKE 1 | Out-Null
  powercfg /S SCHEME_CURRENT | Out-Null
  Write-Host "Sleep/hibernate timeouts set to 0; wake timers enabled."
}

Write-Host ""
Write-Host "DONE."
if (-not $passwordModeOk) {
  Write-Host "Mode: logged-on + lock screen (Win+L). Do NOT Sign out / Shut down."
} else {
  Write-Host "Mode: Password logon enabled (can run even if signed out; Expand-all still prefers Win+L)."
}
Write-Host "Recommended ops:"
Write-Host "  1) Leave the PC powered ON (plugged in)."
Write-Host "  2) Prefer Win+L (lock) instead of Sign out."
Write-Host "  3) Do NOT enable 51Talk_Dashboard_Hourly_Update."
