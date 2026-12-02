# Registers an unattended CRM API healthcheck Task Scheduler job.
# Designed to run WHETHER OR NOT the user is logged on (background service path).
# Scope: live dashboard website refresh path only — do not wire file sharing / DingTalk / email exports here.
#
# Usage (elevated PowerShell recommended):
#   .\Register-BackgroundTask.ps1 -NodeExe "C:\Program Files\nodejs\node.exe" -WorkDir "D:\Lens\Dashboard\crm_background_sync"
#
# Do NOT enable 51Talk_Dashboard_Hourly_Update while 51Talk_2Hourly_Master_Pipeline is the active producer.

param(
  [string]$TaskName = "51Talk_CRM_API_Background_SiteRefresh",
  [string]$NodeExe = "C:\Program Files\nodejs\node.exe",
  [string]$WorkDir = "",
  [string]$IntervalMinutes = "120",
  [string]$RunAsUser = "",
  [ValidateSet("refresh", "healthcheck")]
  [string]$Mode = "refresh",
  [switch]$WhatIf
)

$ErrorActionPreference = "Stop"

if (-not $WorkDir) {
  $WorkDir = Split-Path -Parent $PSScriptRoot
}

$scriptName = if ($Mode -eq "healthcheck") { "Run-CrmApiHealthcheck.ps1" } else { "Run-CrmSiteRefresh.ps1" }
$entryJs = if ($Mode -eq "healthcheck") { "src\healthcheck.js" } else { "src\refresh_site.js" }
$entryPath = Join-Path $WorkDir $entryJs
if (-not (Test-Path $NodeExe)) {
  throw "Node executable not found: $NodeExe"
}
if (-not (Test-Path $entryPath)) {
  throw "$entryJs not found: $entryPath"
}

$runner = Join-Path $PSScriptRoot $scriptName
$arg = "-ExecutionPolicy Bypass -NoProfile -WindowStyle Hidden -File `"$runner`" -NodeExe `"$NodeExe`" -WorkDir `"$WorkDir`""
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arg -WorkingDirectory $WorkDir
# Finite duration required: TimeSpan.MaxValue becomes invalid Task XML on some Windows builds.
$trigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).Date.AddMinutes(5)) -RepetitionInterval (New-TimeSpan -Minutes ([int]$IntervalMinutes)) -RepetitionDuration (New-TimeSpan -Days 3650)

# Run whether user is logged on or not requires a password when registering interactively.
# Prefer registering under a dedicated service account; otherwise register as current user with Limited rights first.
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
  -ExecutionTimeLimit (New-TimeSpan -Minutes 30)

Write-Host "TaskName: $TaskName"
Write-Host "Mode:     $Mode"
Write-Host "WorkDir:  $WorkDir"
Write-Host "Interval: $IntervalMinutes minutes"
Write-Host "Principal LogonType: $($principal.LogonType)"
Write-Host ""
Write-Host "IMPORTANT: Set CRM_BEARER_TOKEN + CRM_USER_ID as machine env vars"
Write-Host "or inside $WorkDir\.env before the first run (PowerShell: quotes around token)."
Write-Host "Leave 51Talk_Dashboard_Hourly_Update DISABLED while Master pipeline is active."
Write-Host "Master Excel remains the team KPI producer; this task only refreshes local CRM overlay."

if ($WhatIf) {
  Write-Host "WhatIf: not registering."
  return
}

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Write-Host "Registered task '$TaskName'."
Write-Host "To force 'Run whether user is logged on or not', re-register from Task Scheduler UI with a service account password,"
Write-Host "or pass -RunAsUser DOMAIN\\svc_account and complete credential prompt."
