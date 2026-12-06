# Daily MENA M2 Base ingest for Big Team 01 upgradeBase → conversion.
# Group: MENA SS 2026 | Academic Value
# openConversationId: cidoG2PU4IcZOxFwCK4ezyr1w==
param(
    [string]$DashDir = "D:\Lens\Dashboard",
    [string]$ConversationId = "cidoG2PU4IcZOxFwCK4ezyr1w==",
    [switch]$SkipDownload,
    [string]$LocalXlsx = ""
)

$ErrorActionPreference = "Stop"
Set-Location $DashDir
$inbox = Join-Path $DashDir "scratch\m2_base_inbox"
New-Item -ItemType Directory -Force -Path $inbox | Out-Null

if (-not $SkipDownload) {
    $start = (Get-Date).AddDays(-14).ToString("yyyy-MM-ddT00:00:00+02:00")
    $end = (Get-Date).ToString("yyyy-MM-ddT23:59:59+02:00")
    # dws rejects absolute --output-dir; use path relative to DashDir
    $relOut = "scratch/m2_base_inbox"
    Write-Host "Searching DingTalk for MENA M2 Base *.xlsx since $start ..."
    & dws chat search-msg --open-conversation-id $ConversationId --keyword "MENA M2 Base" --start $start --end $end --output-dir $relOut
    if ($LASTEXITCODE -ne 0) { throw "dws chat search-msg failed: $LASTEXITCODE" }
}

if ($LocalXlsx -and (Test-Path -LiteralPath $LocalXlsx)) {
    $xlsx = $LocalXlsx
} else {
    $xlsx = Get-ChildItem -LiteralPath $inbox -Filter "MENA M2 Base*.xlsx" -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1 -ExpandProperty FullName
}
if (-not $xlsx) { throw "No MENA M2 Base *.xlsx found in $inbox" }
Write-Host "Using $xlsx"

python (Join-Path $DashDir "tools\m2_upgrade_base\parse_mena_m2_base.py") $xlsx
if ($LASTEXITCODE -ne 0) { throw "parse_mena_m2_base.py failed" }

python (Join-Path $DashDir "tools\m2_upgrade_base\apply_m2_upgrade_base_live.py")
if ($LASTEXITCODE -ne 0) { throw "apply_m2_upgrade_base_live.py failed" }

# Refresh excel parse overlay so next crm_live_sync keeps bases
python (Join-Path $DashDir "extract_latest_bi_excels.py")
Write-Host "MENA M2 Base ingest complete. Check leads\upgrade_m2_audit_log.json"

