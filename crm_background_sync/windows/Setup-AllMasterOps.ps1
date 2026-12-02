# One-shot Master ops setup (run elevated on the Windows Master PC).
# Chains: Always-on AC posture -> hourly :10 -> Expand-all task -> locked-session runs.
# Keep 51Talk_Dashboard_Hourly_Update DISABLED.
#
# Usage:
#   Right-click -> Run with PowerShell (Admin)
#   or: powershell -NoProfile -ExecutionPolicy Bypass -File .\Setup-AllMasterOps.ps1

$ErrorActionPreference = "Stop"
$here = $PSScriptRoot

Write-Host "=== Big Team 01 - one-shot Master setup ==="
Write-Host "WorkDir: $(Split-Path -Parent $here)"
Write-Host ""

& (Join-Path $here "Enable-AlwaysOnPublish.ps1")
& (Join-Path $here "Set-MasterPipelineHourlyAt10.ps1")

# Register Expand-all lead at :05 BEFORE locking-session principal update
$reg = Join-Path $here "Register-ExpandAllMasterTask.ps1"
$expandRegistered = $false
if (Test-Path $reg) {
  & $reg -WorkDir (Split-Path -Parent $here)
  $expandRegistered = $true
}

# Password prompt lives inside Enable-RunWhenLocked
$lockScript = Join-Path $here "Enable-RunWhenLocked.ps1"
if ($expandRegistered) {
  & $lockScript -AlsoExpandAll -DisableSleep
} else {
  & $lockScript -DisableSleep
}

Write-Host ""
Write-Host "DONE. Verify Task Scheduler:"
Write-Host "  - 51Talk_2Hourly_Master_Pipeline -> hourly at :10"
Write-Host "  - 51Talk_ExpandAll_Master_Publish -> hourly at :05 (if registered)"
Write-Host "  - 51Talk_Dashboard_Hourly_Update -> DISABLED"
Write-Host "Leave PC plugged in; use Win+L (lock), not Shut down."
