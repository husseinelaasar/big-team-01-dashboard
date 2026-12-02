# One-shot Master ops setup (run elevated on the Windows Master PC).
# Chains: Always-on AC posture → hourly :10 → locked-session runs → Expand-all task.
# Keep 51Talk_Dashboard_Hourly_Update DISABLED.
#
# Usage:
#   Right-click → Run with PowerShell (Admin)
#   or: .\Setup-AllMasterOps.ps1

$ErrorActionPreference = "Stop"
$here = $PSScriptRoot

Write-Host "=== Big Team 01 — one-shot Master setup ==="
Write-Host "WorkDir: $(Split-Path -Parent $here)"
Write-Host ""

& (Join-Path $here "Enable-AlwaysOnPublish.ps1")
& (Join-Path $here "Set-MasterPipelineHourlyAt10.ps1")

# Password prompt lives inside Enable-RunWhenLocked
& (Join-Path $here "Enable-RunWhenLocked.ps1") -AlsoExpandAll -DisableSleep

# Register Expand-all lead at :05 if scripts exist
$reg = Join-Path $here "Register-ExpandAllMasterTask.ps1"
if (Test-Path $reg) {
  & $reg -WorkDir (Split-Path -Parent $here)
}

Write-Host ""
Write-Host "DONE. Verify Task Scheduler:"
Write-Host "  - 51Talk_2Hourly_Master_Pipeline → hourly at :10"
Write-Host "  - 51Talk_ExpandAll_Master_Publish → hourly at :05 (if registered)"
Write-Host "  - 51Talk_Dashboard_Hourly_Update → DISABLED"
Write-Host "Leave PC plugged in; use Win+L (lock), not Shut down."
