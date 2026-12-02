# Retarget the active Master producer to hourly at :10 (Africa/Cairo local clock on the PC).
# Does NOT enable 51Talk_Dashboard_Hourly_Update (must stay DISABLED - avoids two KPI writers).
#
# Usage (elevated PowerShell):
#   .\Set-MasterPipelineHourlyAt10.ps1
#   .\Set-MasterPipelineHourlyAt10.ps1 -TaskName "51Talk_2Hourly_Master_Pipeline"
#   .\Set-MasterPipelineHourlyAt10.ps1 -WhatIf
# After cadence is set, for locked-session runs:
#   .\Enable-RunWhenLocked.ps1 -AlsoExpandAll -DisableSleep

param(
  [string]$TaskName = "51Talk_2Hourly_Master_Pipeline",
  [int]$MinutePastHour = 10,
  [int]$IntervalMinutes = 60,
  [switch]$WhatIf
)

$ErrorActionPreference = "Stop"

$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if (-not $task) {
  throw "Scheduled task not found: $TaskName. Check Task Scheduler name on this PC."
}

# Next :MM today (or tomorrow if we already passed it)
$now = Get-Date
$start = Get-Date -Year $now.Year -Month $now.Month -Day $now.Day -Hour $now.Hour -Minute $MinutePastHour -Second 0
if ($start -le $now) {
  $start = $start.AddHours(1)
}

# Finite duration required: TimeSpan.MaxValue becomes invalid Task XML (P99999999DT23H59M59S).
$trigger = New-ScheduledTaskTrigger -Once -At $start `
  -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes) `
  -RepetitionDuration (New-TimeSpan -Days 3650)

Write-Host "Task:     $TaskName"
Write-Host "Cadence:  every $IntervalMinutes min at :$([string]::Format('{0:D2}', $MinutePastHour))"
Write-Host "Next:     $start"
Write-Host "KEEP:     51Talk_Dashboard_Hourly_Update DISABLED"
Write-Host "SCOPE:    live dashboard website updates via Master only"

if ($WhatIf) {
  Write-Host "WhatIf: not changing triggers."
  return
}

$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -WakeToRun `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Hours 2)

# Running tasks can keep a stale trigger in the UI / reject updates - stop briefly first.
$info = Get-ScheduledTaskInfo -TaskName $TaskName -ErrorAction SilentlyContinue
if ($info -and $info.LastTaskResult -ne $null) {
  try { Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue } catch {}
  Start-Sleep -Seconds 2
}

Set-ScheduledTask -TaskName $TaskName -Trigger $trigger -Settings $settings | Out-Null
Write-Host "Updated '$TaskName' -> hourly at :$([string]::Format('{0:D2}', $MinutePastHour)) + WakeToRun."
Write-Host "Verify: Get-ScheduledTask -TaskName '$TaskName' | Get-ScheduledTaskInfo"
Write-Host "Locked session: .\Enable-RunWhenLocked.ps1 -AlsoExpandAll -DisableSleep"
Write-Host "Do NOT enable 51Talk_Dashboard_Hourly_Update while this Master task is the producer."
