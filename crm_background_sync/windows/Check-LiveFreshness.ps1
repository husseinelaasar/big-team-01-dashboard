# Detect stale live dashboard (generatedAt older than threshold). Writes local status only.
# No DingTalk / email / external send — propose channel in the status file for Hussein to approve.
#
# Usage:
#   .\Check-LiveFreshness.ps1
#   .\Check-LiveFreshness.ps1 -MaxAgeMinutes 30 -DashboardRoot "D:\Lens\Dashboard"

param(
  [string]$DashboardRoot = "D:\Lens\Dashboard",
  [int]$MaxAgeMinutes = 30
)

$ErrorActionPreference = "Stop"
$livePath = Join-Path $DashboardRoot "live_crm_data.js"
$stateDir = Join-Path $DashboardRoot "crm_background_sync\state"
$outJson = Join-Path $stateDir "freshness_alert.json"
$outMd = Join-Path $stateDir "freshness_status.md"

if (-not (Test-Path $livePath)) { throw "Missing $livePath" }
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

$raw = Get-Content -LiteralPath $livePath -Raw -Encoding UTF8
if ($raw -notmatch '"generatedAt"\s*:\s*"([^"]+)"') {
  throw "generatedAt not found in live_crm_data.js"
}
$generatedAtText = $Matches[1]
$cash = $null
$contracts = $null
if ($raw -match '"totalCash"\s*:\s*([0-9.]+)') { $cash = [double]$Matches[1] }
if ($raw -match '"totalContracts"\s*:\s*([0-9.]+)') { $contracts = [double]$Matches[1] }

$generatedAt = $null
$formats = @(
  "yyyy-MM-dd HH:mm:ss",
  "yyyy-MM-dd HH:mm",
  "yyyy-MM-ddTHH:mm:ss",
  "yyyy-MM-ddTHH:mm:ss.fff"
)
foreach ($fmt in $formats) {
  try {
    $generatedAt = [datetime]::ParseExact(
      $generatedAtText,
      $fmt,
      [System.Globalization.CultureInfo]::InvariantCulture,
      [System.Globalization.DateTimeStyles]::None
    )
    break
  } catch { }
}
if (-not $generatedAt) {
  $generatedAt = [datetime]::Parse($generatedAtText, [System.Globalization.CultureInfo]::InvariantCulture)
}

$now = Get-Date
$ageMin = [math]::Round(($now - $generatedAt).TotalMinutes, 1)
$stale = $ageMin -gt $MaxAgeMinutes
$status = if ($stale) { "STALE" } else { "OK" }

$payload = [ordered]@{
  checkedAt       = $now.ToString("yyyy-MM-dd HH:mm:ss")
  timezone        = "Africa/Cairo"
  status          = $status
  stale           = $stale
  maxAgeMinutes   = $MaxAgeMinutes
  ageMinutes      = $ageMin
  generatedAt     = $generatedAtText
  totalCash       = $cash
  totalContracts  = $contracts
  livePath        = $livePath
  proposedNotify  = @(
    "DingTalk private note to Hussein (dingtalk-workspace-cli) — needs explicit approval before enable",
    "Windows toast / balloon on Master only (local, no external)",
    "Append-only local log already written: freshness_status.md"
  )
  externalSend    = "disabled_until_hussein_approves"
}

$payload | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $outJson -Encoding UTF8

$md = @"
# Freshness status

- checkedAt: $($payload.checkedAt) (Africa/Cairo)
- status: **$status**
- generatedAt: $generatedAtText
- ageMinutes: $ageMin (limit $MaxAgeMinutes)
- cash: $cash | contracts: $contracts

## Proposed notify channels (not enabled)
1. DingTalk private note to Hussein — needs his OK
2. Local Windows toast on Master only
3. This file + freshness_alert.json (already active)

externalSend: disabled_until_hussein_approves
"@
Set-Content -LiteralPath $outMd -Value $md -Encoding UTF8

Write-Host "Freshness $status ageMin=$ageMin generatedAt=$generatedAtText"
Write-Host "Wrote $outJson"
Write-Host "Wrote $outMd"
if ($stale) { exit 2 }
exit 0
