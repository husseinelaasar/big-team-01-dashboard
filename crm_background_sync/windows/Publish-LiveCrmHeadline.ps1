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
