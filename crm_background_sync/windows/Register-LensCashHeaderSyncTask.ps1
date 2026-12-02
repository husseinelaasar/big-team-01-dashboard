# Register near-realtime Lens cash header sync (default: every 5 minutes).
# Does not enable 51Talk_Dashboard_Hourly_Update.
param(
  [string]$TaskName = "51Talk_LensCash_Header_Sync",
  [string]$WorkDir = "",
  [int]$IntervalMinutes = 5,
  [string]$NodeExe = "C:\Program Files\nodejs\node.exe"
)

$ErrorActionPreference = "Stop"
if (-not $WorkDir) { $WorkDir = Split-Path -Parent $PSScriptRoot }
if (-not (Test-Path $NodeExe)) { $NodeExe = "node" }

$runner = Join-Path $PSScriptRoot "Run-LensCashHeaderSync.ps1"
if (-not (Test-Path $runner)) { throw "Missing $runner" }

$arg = "-NoProfile -ExecutionPolicy Bypass -File `"$runner`" -WorkDir `"$WorkDir`""
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arg -WorkingDirectory $WorkDir

$now = Get-Date
$start = Get-Date -Year $now.Year -Month $now.Month -Day $now.Day -Hour $now.Hour -Minute $now.Minute -Second 0
$start = $start.AddMinutes(1)
$trigger = New-ScheduledTaskTrigger -Once -At $start `
  -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes) `
  -RepetitionDuration (New-TimeSpan -Days 3650)

$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -WakeToRun `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 20)

$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Highest

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Write-Host "Registered '$TaskName' every $IntervalMinutes min (Interactive + WakeToRun)."
Write-Host "KEEP 51Talk_Dashboard_Hourly_Update DISABLED."
Write-Host "Test: Start-ScheduledTask -TaskName '$TaskName'"
