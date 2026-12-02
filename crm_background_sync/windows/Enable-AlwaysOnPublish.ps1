# Keep hourly :10 publishes alive when you "close" the PC - use SLEEP, not Shut down.
# Full power-off cannot run local Task Scheduler. This script:
#   - disables sleep/hibernate timeouts (or sets long sleep + wake timers)
#   - enables wake timers (RTCWAKE) so :10 can wake the machine
#   - sets lid-close on AC to Do Nothing (optional)
#   - disables Hybrid Shutdown (helps Task Scheduler reliability)
#
# Usage (elevated):
#   .\Enable-AlwaysOnPublish.ps1
#   .\Enable-AlwaysOnPublish.ps1 -AllowSleepMinutes 0
#   .\Enable-AlwaysOnPublish.ps1 -WhatIf
#
# Still run: Set-MasterPipelineHourlyAt10.ps1 + Enable-RunWhenLocked.ps1
# Keep 51Talk_Dashboard_Hourly_Update DISABLED.

param(
  [int]$AllowSleepMinutes = 0,
  [switch]$LidDoNothingOnAc = $true,
  [switch]$WhatIf
)

$ErrorActionPreference = "Stop"

Write-Host "=== Always-on publish posture (Sleep OK / Shut down NOT OK) ==="
Write-Host "Hourly Master at :10 needs the PC powered or sleeping with wake timers."
Write-Host "Fully OFF = no update until next boot (site keeps last publish)."
Write-Host ""

if ($WhatIf) {
  Write-Host "WhatIf: would set standby/hibernate=$AllowSleepMinutes, RTCWAKE=on, HybridShutdown=off"
  return
}

powercfg /change standby-timeout-ac $AllowSleepMinutes | Out-Null
powercfg /change hibernate-timeout-ac $AllowSleepMinutes | Out-Null
powercfg /change standby-timeout-dc $AllowSleepMinutes | Out-Null
powercfg /change hibernate-timeout-dc $AllowSleepMinutes | Out-Null
powercfg /SETACVALUEINDEX SCHEME_CURRENT SUB_SLEEP RTCWAKE 1 | Out-Null
powercfg /SETDCVALUEINDEX SCHEME_CURRENT SUB_SLEEP RTCWAKE 1 | Out-Null
powercfg /S SCHEME_CURRENT | Out-Null
Write-Host "Power: standby/hibernate timeout AC/DC = $AllowSleepMinutes min; wake timers ON."

# Disable hybrid shutdown (fast startup) - registry
$regPath = "HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Power"
Set-ItemProperty -Path $regPath -Name "HiberbootEnabled" -Value 0 -Type DWord -Force
Write-Host "Hybrid Shutdown / Fast Startup: OFF"

if ($LidDoNothingOnAc) {
  # GUID SUB_BUTTONS = 4f971e89-eebd-445a-9f5b-6f3c3f3c3f3c - use powercfg aliases
  # Lid close action: 0 = Do nothing
  powercfg -setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0 | Out-Null
  powercfg -setdcvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0 | Out-Null
  powercfg /S SCHEME_CURRENT | Out-Null
  Write-Host "Lid close (AC/DC): Do nothing"
}

Write-Host ""
Write-Host "Ops:"
Write-Host "  - Prefer Sleep / Win+L overnight. Avoid Shut down / power off."
Write-Host "  - If you must power off often, use a second always-on PC (see ALWAYS_ON_SECONDARY.md)."
Write-Host "  - Site while offline: last successful GitHub Pages publish stays visible (stale but up)."
Write-Host "KEEP Hourly task DISABLED."
