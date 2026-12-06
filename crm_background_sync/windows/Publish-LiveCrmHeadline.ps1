# Lightweight publish: push live_crm_data.js (+ snapshot/index cache bump) only.
# Avoids full update_dashboard.ps1 Excel rebuild that can confuse audits and take ~1min.
param(
  [string]$RepoRoot = "",
  [string]$Message = ""
)

$ErrorActionPreference = "Stop"
if (-not $RepoRoot) {
  $RepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
}
if (-not $Message) {
  $Message = "Headline cash sync: " + (Get-Date -Format "yyyyMMdd_HHmmss")
}

Set-Location $RepoRoot
$dashLock = Join-Path $RepoRoot "scratch\dashboard_update.lock"
$waitStart = Get-Date
while ((Test-Path $dashLock) -and (((Get-Date) - $waitStart).TotalSeconds -lt 120)) {
  $alive = $false
  try {
    $lObj = Get-Content -Raw -Path $dashLock | ConvertFrom-Json
    if ($lObj.pid -and (Get-Process -Id ([int]$lObj.pid) -ErrorAction SilentlyContinue)) { $alive = $true }
  } catch {}
  if (-not $alive) { break }
  Write-Host "[sync-coord] Waiting for dashboard_update.lock before git publish..."
  Start-Sleep -Seconds 3
}

$files = @("live_crm_data.js")
if (Test-Path "live_crm_snapshot.json") { $files += "live_crm_snapshot.json" }
if (Test-Path "index.html") { $files += "index.html" }

git add -- $files
$status = git status --porcelain -- $files
if (-not $status) {
  Write-Host "No headline file changes to publish."
  exit 0
}

git commit -m $Message
git push origin master
Write-Host "Published headline files to origin/master."
