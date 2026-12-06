# =========================================================================
# 51Talk Dashboard Hourly Updater (Unified via Antigravity Orchestrator)
# Replaces legacy auto_download_and_process.ps1 + direct update_dashboard.ps1
# =========================================================================

$ErrorActionPreference = "Stop"
$workDir = "D:\Lens\Dashboard"
$logFile = "$workDir\hourly_update.log"
$orch = "$workDir\antigravity_dashboard_orchestrator.ps1"

Function Write-Log([string]$msg) {
    $now = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    $entry = "[$now] $msg"
    Write-Host $entry
    Add-Content -Path $logFile -Value $entry
}

Write-Log "=========================================================="
Write-Log "Delegating hourly update to Antigravity Unified Orchestrator (-Mode QuickRebuild)"

if (-not (Test-Path $orch)) {
    Write-Log "ERROR: Missing orchestrator at $orch"
    exit 1
}

& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $orch -Mode QuickRebuild
$exitCode = $LASTEXITCODE
Write-Log "Unified orchestrator finished with exit=$exitCode"
Write-Log "=========================================================="
exit $exitCode
