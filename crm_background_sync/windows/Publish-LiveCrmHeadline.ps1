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

function Publish-FromMasterTip {
  param(
    [string]$SourceRoot,
    [string[]]$PublishFiles,
    [string]$CommitMessage
  )
  git fetch origin master
  if ($LASTEXITCODE -ne 0) { throw "git fetch origin master failed with exit $LASTEXITCODE" }

  $stamp = Get-Date -Format "yyyyMMdd_HHmmss"
  $wt = Join-Path $env:TEMP ("dashboard-headline-pub-" + $stamp)
  if (Test-Path $wt) { Remove-Item -Recurse -Force $wt }

  Write-Host "[publish-fallback] HEAD diverged from origin/master — publishing via temp worktree $wt"
  git worktree add --detach $wt origin/master
  if ($LASTEXITCODE -ne 0) { throw "git worktree add failed with exit $LASTEXITCODE" }

  try {
    foreach ($f in $PublishFiles) {
      $src = Join-Path $SourceRoot $f
      if (Test-Path $src) {
        Copy-Item -Force $src (Join-Path $wt $f)
      }
    }
    Push-Location $wt
    try {
      git add -- $PublishFiles
      $st = git status --porcelain -- $PublishFiles
      if (-not $st) {
        Write-Host "[publish-fallback] No headline file changes vs origin/master."
        return
      }
      git commit -m $CommitMessage
      if ($LASTEXITCODE -ne 0) { throw "fallback git commit failed with exit $LASTEXITCODE" }
      git push origin HEAD:master
      if ($LASTEXITCODE -ne 0) { throw "fallback git push origin HEAD:master failed with exit $LASTEXITCODE" }
      Write-Host "[publish-fallback] Published headline files to origin/master from origin/master tip."
    } finally {
      Pop-Location
    }
  } finally {
    git worktree remove --force $wt 2>$null
    if (Test-Path $wt) { Remove-Item -Recurse -Force $wt -ErrorAction SilentlyContinue }
  }
}

git add -- $files
$status = git status --porcelain -- $files
if (-not $status) {
  Write-Host "No headline file changes to publish."
  exit 0
}

git commit -m $Message
if ($LASTEXITCODE -ne 0) { throw "git commit failed with exit $LASTEXITCODE" }

# Prefer direct push when HEAD can fast-forward master. If the working tree is on a
# diverged feature branch (common on Master), push fails non-FF and Pages go stale.
git fetch origin master 2>$null
$canFf = $false
git merge-base --is-ancestor origin/master HEAD 2>$null
if ($LASTEXITCODE -eq 0) { $canFf = $true }

if ($canFf) {
  git push origin HEAD:master
  if ($LASTEXITCODE -ne 0) {
    Write-Host "[publish] direct push failed (exit $LASTEXITCODE) — trying master-tip fallback"
    Publish-FromMasterTip -SourceRoot $RepoRoot -PublishFiles $files -CommitMessage $Message
  } else {
    Write-Host "Published headline files to origin/master (from HEAD) — local + master same step."
  }
} else {
  Write-Host "[publish] origin/master is not an ancestor of HEAD — using master-tip fallback"
  Publish-FromMasterTip -SourceRoot $RepoRoot -PublishFiles $files -CommitMessage $Message
}

# Poll Pages until live_crm generatedAt matches local (warn if >10 min)
$confirm = Join-Path $RepoRoot "crm_background_sync\windows\Confirm-PagesMatchesLocal.ps1"
if (Test-Path $confirm) {
  Write-Host "Pages consistency check (live_crm, max 10 min)..."
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $confirm -DashDir $RepoRoot -Kind live_crm -MaxWaitMin 10
  Write-Host "Pages consistency exit=$LASTEXITCODE"
} else {
  Write-Host "WARN: Confirm-PagesMatchesLocal.ps1 missing — skip Pages poll"
}
