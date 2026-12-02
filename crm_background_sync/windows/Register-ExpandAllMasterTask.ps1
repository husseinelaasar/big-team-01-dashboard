# Registers unattended Expand-all Master publish Task Scheduler job (DL-2).
# Website publish path only — no DingTalk / file sharing wiring.
#
# Usage (elevated PowerShell recommended):
#   .\Register-ExpandAllMasterTask.ps1 -WorkDir "D:\Lens\Dashboard\crm_background_sync"
#
# Keep 51Talk_2Hourly_Master_Pipeline RUNNING.
# Keep 51Talk_Dashboard_Hourly_Update DISABLED.

param(
  [string]$TaskName = "51Talk_ExpandAll_Master_Publish",
  [string]$NodeExe = "C:\Program Files\nodejs\node.exe",
  [string]$WorkDir = "",
  [string]$DashboardPs1 = "D:\Lens\Dashboard\update_dashboard.ps1",
  [string]$IntervalMinutes = "120",
  [string]$RunAsUser = "",
  [switch]$WhatIf
)

$ErrorActionPreference = "Stop"

if (-not $WorkDir) {
  $WorkDir = Split-Path -Parent $PSScriptRoot
}

$runner = Join-Path $PSScriptRoot "Run-ExpandAllMasterPublish.ps1"
if (-not (Test-Path $runner)) {
  throw "Runner missing: $runner"
}
if (-not (Test-Path $NodeExe)) {
  throw "Node executable not found: $NodeExe"
}

$arg = "-ExecutionPolicy Bypass -NoProfile -WindowStyle Hidden -File `"$runner`" -NodeExe `"$NodeExe`" -WorkDir `"$WorkDir`" -DashboardPs1 `"$DashboardPs1`""
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arg -WorkingDirectory $WorkDir
# Offset +25 min from hour so it trails Master rather than colliding with Hourly :10 (Hourly stays disabled).
$start = (Get-Date).Date.AddMinutes(25)
$trigger = New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval (New-TimeSpan -Minutes ([int]$IntervalMinutes)) -RepetitionDuration ([TimeSpan]::MaxValue)

$principal = if ($RunAsUser) {
  New-ScheduledTaskPrincipal -UserId $RunAsUser -LogonType Password -RunLevel Highest
} else {
  New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Highest
}

$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Hours 2)

Write-Host "TaskName: $TaskName"
Write-Host "WorkDir:  $WorkDir"
Write-Host "Dashboard:$DashboardPs1"
Write-Host "Interval: $IntervalMinutes minutes (first fire ~ :25)"
Write-Host ""
Write-Host "PRE-REQ: D:\Lens\automation_chrome_profile logged into lp.51talkjr.com"
Write-Host "KEEP:    51Talk_2Hourly_Master_Pipeline running"
Write-Host "KEEP:    51Talk_Dashboard_Hourly_Update DISABLED"
Write-Host "SCOPE:   website Expand-all + publish only (no file sharing)"

if ($WhatIf) {
  Write-Host "WhatIf: not registering."
  return
}

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Write-Host "Registered task '$TaskName'."
Write-Host "Test once:  Start-ScheduledTask -TaskName '$TaskName'"
Write-Host "Or manual:  .\Run-ExpandAllMasterPublish.ps1 -PlanOnly"
Write-Host "            .\Run-ExpandAllMasterPublish.ps1"
