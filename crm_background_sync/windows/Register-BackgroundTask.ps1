# Registers an unattended CRM API healthcheck Task Scheduler job.
# Designed to run WHETHER OR NOT the user is logged on (background service path).
# Scope: live dashboard website refresh path only — do not wire file sharing / DingTalk / email exports here.
#
# Usage (elevated PowerShell recommended):
#   .\Register-BackgroundTask.ps1 -NodeExe "C:\Program Files\nodejs\node.exe" -WorkDir "D:\Lens\Dashboard\crm_background_sync"
#
# Do NOT enable 51Talk_Dashboard_Hourly_Update while 51Talk_2Hourly_Master_Pipeline is the active producer.

param(
  [string]$TaskName = "51Talk_CRM_API_Background_Healthcheck",
  [string]$NodeExe = "C:\Program Files\nodejs\node.exe",
  [string]$WorkDir = "",
  [string]$IntervalMinutes = "120",
  [string]$RunAsUser = "",
  [switch]$WhatIf
)

$ErrorActionPreference = "Stop"

if (-not $WorkDir) {
  $WorkDir = Split-Path -Parent $PSScriptRoot
}

$healthJs = Join-Path $WorkDir "src\healthcheck.js"
if (-not (Test-Path $NodeExe)) {
  throw "Node executable not found: $NodeExe"
}
if (-not (Test-Path $healthJs)) {
  throw "healthcheck.js not found: $healthJs"
}

$arg = "-ExecutionPolicy Bypass -NoProfile -WindowStyle Hidden -File `"$(Join-Path $PSScriptRoot 'Run-CrmApiHealthcheck.ps1')`" -NodeExe `"$NodeExe`" -WorkDir `"$WorkDir`""
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arg -WorkingDirectory $WorkDir
$trigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).Date.AddMinutes(5)) -RepetitionInterval (New-TimeSpan -Minutes ([int]$IntervalMinutes)) -RepetitionDuration ([TimeSpan]::MaxValue)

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
Write-Host "WorkDir:  $WorkDir"
Write-Host "Interval: $IntervalMinutes minutes"
Write-Host "Principal LogonType: $($principal.LogonType)"
Write-Host ""
Write-Host "IMPORTANT: Set CRM_ACCOUNT / CRM_PASSWORD (or CRM_BEARER_TOKEN) as machine env vars"
Write-Host "or inside $WorkDir\.env before the first run."
Write-Host "Leave 51Talk_Dashboard_Hourly_Update DISABLED while Master pipeline is active."

if ($WhatIf) {
  Write-Host "WhatIf: not registering."
  return
}

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Write-Host "Registered task '$TaskName'."
Write-Host "To force 'Run whether user is logged on or not', re-register from Task Scheduler UI with a service account password,"
Write-Host "or pass -RunAsUser DOMAIN\\svc_account and complete credential prompt."
