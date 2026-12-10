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
# Always publish the commit we just made (current HEAD), even if the working
# branch is not named master. `git push origin master` only updates from the
# local master ref and silently leaves Pages stale when HEAD is a feature branch.
git push origin HEAD:master
if ($LASTEXITCODE -ne 0) {
  throw "git push origin HEAD:master failed with exit $LASTEXITCODE"
}
Write-Host "Published headline files to origin/master (from HEAD) — local + master same step."

# Poll Pages until live_crm generatedAt matches local (warn if >10 min)
$confirm = Join-Path $RepoRoot "crm_background_sync\windows\Confirm-PagesMatchesLocal.ps1"
if (Test-Path $confirm) {
  Write-Host "Pages consistency check (live_crm, max 10 min)..."
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $confirm -DashDir $RepoRoot -Kind live_crm -MaxWaitMin 10
  Write-Host "Pages consistency exit=$LASTEXITCODE"
} else {
  Write-Host "WARN: Confirm-PagesMatchesLocal.ps1 missing — skip Pages poll"
}
