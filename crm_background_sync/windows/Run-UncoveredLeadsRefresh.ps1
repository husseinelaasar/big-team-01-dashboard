# Refresh Uncovered Leads dataset and publish to origin/master (Pages).
# Called from HourlyFull AFTER Expand-all so a failed/early Expand cannot leave
# leads/uncovered_leads_data.js stale for hours.
param(
  [string]$DashDir = "D:\Lens\Dashboard",
  [switch]$SkipGit
)

$ErrorActionPreference = "Stop"
$logDir = Join-Path $DashDir "crm_background_sync\state"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir "uncovered_leads_refresh.log"

function Write-Log([string]$msg) {
  $entry = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
  Write-Host $entry
  Add-Content -Path $logFile -Value $entry -Encoding UTF8
}

Write-Log "===== Uncovered Leads Refresh START ====="
$py = Join-Path $DashDir "generate_uncovered_leads.py"
$wrap = Join-Path $DashDir "generate_uncovered_leads.ps1"
if (-not (Test-Path $py) -and -not (Test-Path $wrap)) {
  Write-Log "ERROR: generate_uncovered_leads.py / .ps1 missing"
  exit 1
}

$code = 1
if (Test-Path $wrap) {
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $wrap -DashDir $DashDir
  $code = $LASTEXITCODE
} else {
  & python $py
  $code = $LASTEXITCODE
}
if ($code -ne 0) {
  Write-Log "Generator exited $code"
  exit $code
}

$jsonPath = Join-Path $DashDir "leads\uncovered_leads_data.json"
if (Test-Path $jsonPath) {
  try {
    $meta = (Get-Content -Raw -Path $jsonPath | ConvertFrom-Json).meta
    Write-Log ("generatedAt={0} totalUncovered={1} freshness={2}" -f $meta.generatedAt, $meta.totalUncovered, $meta.freshness)
  } catch {
    Write-Log ("meta read soft-fail: " + $_.Exception.Message)
  }
}

if ($SkipGit) {
  Write-Log "SkipGit set — local files only"
  Write-Log "===== Uncovered Leads Refresh END exit=0 ====="
  exit 0
}

Set-Location $DashDir
$files = @(
  "leads/uncovered_leads_data.js",
  "leads/uncovered_leads_data.json",
  "index.html"
)
# Include master/team/rep CSVs when present
Get-ChildItem (Join-Path $DashDir "leads") -Filter "*Uncovered_Leads.csv" -ErrorAction SilentlyContinue |
  ForEach-Object { $files += ("leads/" + $_.Name) }
Get-ChildItem (Join-Path $DashDir "leads\uncovered_leads") -Filter "*Uncovered_Leads.csv" -ErrorAction SilentlyContinue |
  ForEach-Object { $files += ("leads/uncovered_leads/" + $_.Name) }

git add -- $files 2>$null
$status = git status --porcelain -- $files
if (-not $status) {
  Write-Log "No uncovered file changes to publish"
  Write-Log "===== Uncovered Leads Refresh END exit=0 ====="
  exit 0
}

$msg = "Uncovered leads refresh: " + (Get-Date -Format "yyyyMMdd_HHmmss")
git commit -m $msg
git push origin HEAD:master
if ($LASTEXITCODE -ne 0) {
  Write-Log "ERROR: git push origin HEAD:master failed exit=$LASTEXITCODE"
  exit $LASTEXITCODE
}
Write-Log "Published uncovered leads to origin/master (local + master same step)"

# Poll Pages until generatedAt matches local (warn if >10 min)
$confirm = Join-Path $DashDir "crm_background_sync\windows\Confirm-PagesMatchesLocal.ps1"
if (Test-Path $confirm) {
  Write-Log "Pages consistency check (uncovered, max 10 min)..."
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $confirm -DashDir $DashDir -Kind uncovered -MaxWaitMin 10
  Write-Log "Pages consistency exit=$LASTEXITCODE"
} else {
  Write-Log "WARN: Confirm-PagesMatchesLocal.ps1 missing — skip Pages poll"
}

Write-Log "===== Uncovered Leads Refresh END exit=0 ====="
exit 0
