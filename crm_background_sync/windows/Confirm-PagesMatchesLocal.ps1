# After git push to master: poll GitHub Pages until a local stamp matches Pages.
# Logs warn if mismatch persists beyond MaxWaitMin (default 10).
# Narrow consistency helper — does not rewrite cash/targets.
param(
  [string]$DashDir = "D:\Lens\Dashboard",
  [ValidateSet("uncovered", "live_crm", "index_bust")]
  [string]$Kind = "uncovered",
  [int]$MaxWaitMin = 10,
  [int]$PollSec = 20,
  [string]$PagesBase = "https://husseinelaasar.github.io/big-team-01-dashboard"
)

$ErrorActionPreference = "Continue"
$logDir = Join-Path $DashDir "crm_background_sync\state"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir "pages_consistency.log"

function Write-Log([string]$msg) {
  $entry = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
  Write-Host $entry
  Add-Content -Path $logFile -Value $entry -Encoding UTF8
}

function Get-LocalStamp {
  param([string]$K)
  switch ($K) {
    "uncovered" {
      $p = Join-Path $DashDir "leads\uncovered_leads_data.json"
      if (-not (Test-Path $p)) { return $null }
      try { return [string]((Get-Content -Raw $p | ConvertFrom-Json).meta.generatedAt) } catch { return $null }
    }
    "live_crm" {
      $p = Join-Path $DashDir "live_crm_data.js"
      if (-not (Test-Path $p)) { return $null }
      $t = Get-Content -Raw $p
      $m = [regex]::Match($t, '"generatedAt"\s*:\s*"([^"]+)"')
      if ($m.Success) { return $m.Groups[1].Value }
      return $null
    }
    "index_bust" {
      $p = Join-Path $DashDir "index.html"
      if (-not (Test-Path $p)) { return $null }
      $t = Get-Content -Raw $p
      $ms = [regex]::Matches($t, '(?:dashboard\.js|live_crm_data\.js|uncovered_leads_data\.js)\?v=([0-9_]+)')
      return (($ms | ForEach-Object { $_.Value }) -join "|")
    }
  }
}

function Get-PagesStamp {
  param([string]$K)
  $nocache = @{ "Cache-Control" = "no-cache"; "Pragma" = "no-cache" }
  $t = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  try {
    switch ($K) {
      "uncovered" {
        $url = "$PagesBase/leads/uncovered_leads_data.json?t=$t"
        $j = (Invoke-WebRequest -Uri $url -UseBasicParsing -Headers $nocache -TimeoutSec 45).Content | ConvertFrom-Json
        return [string]$j.meta.generatedAt
      }
      "live_crm" {
        $url = "$PagesBase/live_crm_data.js?t=$t"
        $body = (Invoke-WebRequest -Uri $url -UseBasicParsing -Headers $nocache -TimeoutSec 45).Content
        $m = [regex]::Match($body, '"generatedAt"\s*:\s*"([^"]+)"')
        if ($m.Success) { return $m.Groups[1].Value }
        return $null
      }
      "index_bust" {
        $url = "$PagesBase/index.html?t=$t"
        $body = (Invoke-WebRequest -Uri $url -UseBasicParsing -Headers $nocache -TimeoutSec 45).Content
        $ms = [regex]::Matches($body, '(?:dashboard\.js|live_crm_data\.js|uncovered_leads_data\.js)\?v=([0-9_]+)')
        return (($ms | ForEach-Object { $_.Value }) -join "|")
      }
    }
  } catch {
    Write-Log ("PAGES fetch soft-fail kind=${K}: " + $_.Exception.Message)
    return $null
  }
}

function Write-UncoveredMetaWarning([string]$warning) {
  $jsonPath = Join-Path $DashDir "leads\uncovered_leads_data.json"
  $jsPath = Join-Path $DashDir "leads\uncovered_leads_data.js"
  if (-not (Test-Path $jsonPath)) { return }
  try {
    $obj = Get-Content -Raw $jsonPath | ConvertFrom-Json
    if (-not $obj.meta) { return }
    $obj.meta.pagesConsistency = "mismatch"
    $obj.meta.pagesMismatchWarning = $warning
    $obj.meta.pagesCheckedAt = (Get-Date -Format "yyyy-MM-dd HH:mm:ss")
    $json = $obj | ConvertTo-Json -Depth 20 -Compress
    Set-Content -Path $jsonPath -Value $json -Encoding UTF8
    # Keep JS global in sync when present
    if (Test-Path $jsPath) {
      $js = Get-Content -Raw $jsPath
      if ($js -match '__UNCOVERED_LEADS_DATA__') {
        $wrapped = "window.__UNCOVERED_LEADS_DATA__ = $json;`n"
        Set-Content -Path $jsPath -Value $wrapped -Encoding UTF8
      }
    }
  } catch {
    Write-Log ("meta warn write soft-fail: " + $_.Exception.Message)
  }
}

$local = Get-LocalStamp -K $Kind
if (-not $local) {
  Write-Log "WARN: no local stamp for kind=$Kind — skip Pages poll"
  exit 0
}

Write-Log "Pages consistency START kind=$Kind local='$local' maxWaitMin=$MaxWaitMin"
$deadline = (Get-Date).AddMinutes($MaxWaitMin)
$matched = $false
$pagesLast = $null

while ((Get-Date) -lt $deadline) {
  $pagesLast = Get-PagesStamp -K $Kind
  if ($pagesLast -and ($pagesLast -eq $local)) {
    $matched = $true
    break
  }
  Write-Log ("waiting Pages… kind=$Kind pages='$pagesLast' local='$local'")
  Start-Sleep -Seconds $PollSec
}

if ($matched) {
  Write-Log "Pages consistency OK kind=$Kind stamp='$local'"
  exit 0
}

$warn = "Pages still mismatch after ${MaxWaitMin}m kind=$Kind local='$local' pages='$pagesLast' (Cairo). Push may have lagged or Pages CDN cache."
Write-Log "WARN: $warn"
if ($Kind -eq "uncovered") {
  Write-UncoveredMetaWarning $warn
}
# Also drop a marker file for operators
$marker = Join-Path $logDir "pages_mismatch_$Kind.txt"
Set-Content -Path $marker -Value $warn -Encoding UTF8
exit 2
