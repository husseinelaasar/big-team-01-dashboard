# Register local-only watchdogs: freshness check (every 15 min) + daily snapshot (23:50).
# Does not enable any external notify channel.
#
# Usage (elevated optional):
#   .\Register-MasterOpsWatchdogs.ps1
#   .\Register-MasterOpsWatchdogs.ps1 -WhatIf

param(
  [string]$DashboardRoot = "D:\Lens\Dashboard",
  [switch]$WhatIf
)

$ErrorActionPreference = "Stop"
$winDir = Join-Path $DashboardRoot "crm_background_sync\windows"
$fresh = Join-Path $winDir "Check-LiveFreshness.ps1"
$snap = Join-Path $winDir "Save-DailyRepSnapshot.ps1"

foreach ($p in @($fresh, $snap)) {
  if (-not (Test-Path $p)) { throw "Missing $p — merge/copy scripts to Master Dashboard first." }
}

# Finite repetition window (Task Scheduler rejects TimeSpan.MaxValue).
$repeatFor = New-TimeSpan -Days 3650
$tasks = @(
  @{
    Name = "51Talk_Live_Freshness_Watch"
    Script = $fresh
    Trigger = (New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(2)) -RepetitionInterval (New-TimeSpan -Minutes 15) -RepetitionDuration $repeatFor)
  },
  @{
    Name = "51Talk_Daily_Rep_Snapshot"
    Script = $snap
    Trigger = (New-ScheduledTaskTrigger -Daily -At 23:50)
  }
)

$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

foreach ($t in $tasks) {
  $arg = "-NoProfile -ExecutionPolicy Bypass -File `"$($t.Script)`" -DashboardRoot `"$DashboardRoot`""
  $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arg -WorkingDirectory $DashboardRoot
  if ($WhatIf) {
    Write-Host "WhatIf: register $($t.Name)"
    continue
  }
  Register-ScheduledTask -TaskName $t.Name -Action $action -Trigger $t.Trigger -Settings $settings -Principal $principal -Force | Out-Null
  Write-Host "Registered $($t.Name) WakeToRun=True Logon=Interactive"
}

Write-Host "Done. External notify stays off. Read crm_background_sync\state\freshness_status.md"
