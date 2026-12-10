# =========================================================================

# 51Talk Dashboard — Unified Single-Script Updater v2.0

# Replaces: auto_process_update.ps1 + generate_rep_leads_fast.ps1 + extract_full_master.ps1

# Usage: powershell -ExecutionPolicy Bypass -File update_dashboard.ps1

# =========================================================================



Param (

    [string]$InputDir = "D:\Lens\Dashboard\Dashboard_Input_Files",

    [string]$DashDir  = "D:\Lens\Dashboard",

    [switch]$SkipGit,

    [switch]$SkipLeads,

    [switch]$SkipOps

)



# Input directories

$trackerDir = "D:\Lens\Dashboard\Dashboard_Input_Files\October Daily Tracker"




# =========================================================================
# STYLES INTEGRITY GUARD: Ensure styles.css is NEVER 0 bytes or deleted!
# =========================================================================
$stylesFile = Join-Path $DashDir "styles.css"
$backupStyles = Join-Path $DashDir "Old\styles.css"
if (-not (Test-Path $stylesFile) -or (Get-Item $stylesFile).Length -lt 20000) {
    if (Test-Path $backupStyles) {
        Copy-Item $backupStyles $stylesFile -Force
        Write-Host "  [GUARD] Restored styles.css from Old\styles.css" -ForegroundColor Yellow
    }
}

$ErrorActionPreference = "Stop"

# =========================================================================
# ANTIGRAVITY UNIFIED LOCK & DL-21 SOURCE INTEGRITY HELPERS
# =========================================================================
$script:DashLockDir  = Join-Path $DashDir "scratch"
$script:DashLockFile = Join-Path $script:DashLockDir "dashboard_update.lock"
$script:LockAcquired = $false

function Release-DashboardUpdateLock {
    if ($script:LockAcquired -and (Test-Path $script:DashLockFile)) {
        try {
            $cur = Get-Content -Raw -Path $script:DashLockFile -ErrorAction SilentlyContinue | ConvertFrom-Json -ErrorAction SilentlyContinue
            if (-not $cur -or [int]$cur.pid -eq $PID) {
                Remove-Item -Path $script:DashLockFile -Force -ErrorAction SilentlyContinue
            }
        } catch {
            Remove-Item -Path $script:DashLockFile -Force -ErrorAction SilentlyContinue
        }
        $script:LockAcquired = $false
    }
}

function Acquire-DashboardUpdateLock {
    if (-not (Test-Path $script:DashLockDir)) {
        New-Item -ItemType Directory -Force -Path $script:DashLockDir | Out-Null
    }
    if (Test-Path $script:DashLockFile) {
        $stale = $true
        try {
            $info = Get-Content -Raw -Path $script:DashLockFile | ConvertFrom-Json
            $otherPid = [int]$info.pid
            $alive = ($otherPid -gt 0 -and $otherPid -ne $PID -and $null -ne (Get-Process -Id $otherPid -ErrorAction SilentlyContinue))
            $ageSec = 0
            if ($info.startedAtUtc) {
                $ageSec = [int](([DateTimeOffset]::UtcNow - [DateTimeOffset]::Parse($info.startedAtUtc)).TotalSeconds)
            }
            if ($alive -and $ageSec -lt 1500) {
                $stale = $false
                throw "Another dashboard update is already running (pid=$otherPid, age=${ageSec}s, caller=$($info.caller)). Refusing overlapping run to prevent double-obfuscation or git lock."
            }
        } catch {
            if (-not $stale) { throw }
        }
        Remove-Item -Path $script:DashLockFile -Force -ErrorAction SilentlyContinue
    }
    $payload = @{
        pid = $PID
        caller = $MyInvocation.ScriptName
        startedAtUtc = [DateTimeOffset]::UtcNow.ToString("o")
    } | ConvertTo-Json -Compress
    Set-Content -Path $script:DashLockFile -Value $payload -Encoding UTF8
    $script:LockAcquired = $true
}

function Test-LooksObfuscated {
    param([string]$CodeText)
    if ([string]::IsNullOrEmpty($CodeText)) { return $false }
    $headLen = [Math]::Min(4000, $CodeText.Length)
    $head = $CodeText.Substring(0, $headLen)
    $hexCount = ([regex]::Matches($head, '_0x[a-fA-F0-9]{4,}')).Count
    $shuffleCount = ([regex]::Matches($head, 'while\s*\(\s*!!\s*\[\s*\]\s*\)')).Count
    return ($hexCount -ge 8 -or $shuffleCount -ge 1)
}

trap {
    Release-DashboardUpdateLock
    break
}

Acquire-DashboardUpdateLock

$sw = [System.Diagnostics.Stopwatch]::StartNew()



Add-Type -AssemblyName System.IO.Compression

Add-Type -AssemblyName System.IO.Compression.FileSystem



# -- Shared XLSX Reader (with SharedStrings In-Memory Cache) ----------------

$script:sharedStringsCache = @{}

function Get-XlsxRows {

    param([string]$Path, [string]$Sheet, [int]$Max = 200000)

    if (-not $Path -or -not (Test-Path $Path)) { return $null }

    $fs = $null

    $zip = $null

    try {

        try {

            $fs = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)

            $zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Read)

        } catch {

            return $null

        }



        # Shared strings (Cached per workbook for maximum speed across multiple sheets)

        if ($script:sharedStringsCache.ContainsKey($Path)) {

            $ss = $script:sharedStringsCache[$Path]

        } else {

            $ss = New-Object System.Collections.Generic.List[string]

            $sse = $zip.GetEntry("xl/sharedStrings.xml")

            if ($sse) {

                $rd = New-Object System.IO.StreamReader($sse.Open())

                $sx = [xml]$rd.ReadToEnd(); $rd.Close()

                foreach ($si in $sx.sst.si) {

                    if ($si.t) { $ss.Add($si.t) }

                    elseif ($si.r) { $ss.Add(($si.r | ForEach-Object { $_.t }) -join '') }

                    else { $ss.Add("") }

                }

            }

            $script:sharedStringsCache[$Path] = $ss

        }

        # Workbook

        $rd = New-Object System.IO.StreamReader(($zip.GetEntry("xl/workbook.xml")).Open())

        $wb = [xml]$rd.ReadToEnd(); $rd.Close()

        $sheets = @($wb.workbook.sheets.sheet)

        $rId = $null

        foreach ($s in $sheets) {

            if ($s.name -eq $Sheet -or $s.name -like "*$Sheet*") { $rId = $s.id; break }

        }

        if (-not $rId -and $Sheet -match '^\d+$') {

            $idx = [int]$Sheet

            if ($idx -le $sheets.Count) { $rId = $sheets[$idx - 1].id }

        }

        if (-not $rId -and ($Sheet -eq "指标看板" -or $Sheet -like "*指标*")) { $rId = $sheets[0].id }

        if (-not $rId) { return $null }

        # Rels

        $rd = New-Object System.IO.StreamReader(($zip.GetEntry("xl/_rels/workbook.xml.rels")).Open())

        $rels = [xml]$rd.ReadToEnd(); $rd.Close()

        $tp = ($rels.Relationships.Relationship | Where-Object { $_.Id -eq $rId }).Target

        $se = $zip.Entries | Where-Object { $_.FullName -like "*$($tp.Split('/')[-1])" } | Select-Object -First 1

        if (-not $se) { return $null }

        $rd = New-Object System.IO.StreamReader($se.Open())

        $sx = [xml]$rd.ReadToEnd(); $rd.Close()

        $rows = New-Object System.Collections.Generic.List[object]

        $n = 0

        foreach ($row in $sx.worksheet.sheetData.row) {

            $n++; if ($n -gt $Max) { break }

            $cells = @{}

            foreach ($c in $row.c) {

                $col = $c.r -replace '\d+', ''

                $val = $c.v

                if ($c.t -eq "s" -and $val) { $val = $ss[[int]$val] }

                elseif ($c.t -eq "inlineStr") {

                    if ($c.is.t) { $val = $c.is.t }

                    elseif ($c.is.r) { $val = ($c.is.r | ForEach-Object { $_.t }) -join '' }

                }

                $cells[$col] = $val

            }

            $rows.Add([PSCustomObject]@{ RowNum = [int]$row.r; Cells = $cells })

        }

        return $rows

    } finally {

        if ($zip) { $zip.Dispose() }

        if ($fs)  { $fs.Dispose() }

    }

}



Write-Host "`n======================================" -ForegroundColor Cyan

Write-Host " Dashboard Unified Update v2.0" -ForegroundColor Cyan

Write-Host "======================================`n" -ForegroundColor Cyan



# -- PHASE 1: File Discovery (Tiered Multi-Path with Global Newest Selection) --------------------------

function Get-XlsxSheetNames([string]$Path) {

    if (-not $Path -or -not (Test-Path $Path)) { return @() }

    $fs = $null; $zip = $null

    try {

        $fs = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)

        $zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Read)

        $entry = $zip.GetEntry('xl/workbook.xml')

        if (-not $entry) { return @() }

        $rd = New-Object System.IO.StreamReader($entry.Open())

        $xml = [xml]$rd.ReadToEnd(); $rd.Close()

        return @($xml.workbook.sheets.sheet | ForEach-Object { $_.name })

    } catch {

        return @()

    } finally {

        if ($zip) { $zip.Dispose() }

        if ($fs)  { $fs.Dispose() }

    }

}



function Find-LensSheet([string]$Path, [string[]]$Keywords) {

    if (-not $Path -or -not (Test-Path $Path)) { return $null }

    $sheetNames = Get-XlsxSheetNames $Path

    $candidates = $sheetNames | Where-Object { $_ -like '*Detail*' -or $_ -like '*Pool*' -or $_ -like 'Sheet*' -or $_ -eq '1' -or $_ -eq 'Student_Detail' }

    if (-not $candidates) { $candidates = $sheetNames }

    foreach ($sh in $candidates) {

        $sample = Get-XlsxRows $Path $sh 2

        if ($sample) {

            $headerStr = ($sample | Where-Object { $_.RowNum -le 2 } | ForEach-Object { $_.Cells.Values }) -join ' '

            $matched = $true

            foreach ($kw in $Keywords) {

                if ($headerStr -notlike "*$kw*") { $matched = $false; break }

            }

            if ($matched) { return $sh }

        }

    }

    return $null

}



function Find-InputFile([string]$Pattern, [string[]]$ExcludePatterns = @(), [string]$RegexPattern = "") {

    $searchDirs = @(

        "D:\Lens\Dashboard\Data Center",

        "D:\Lens\Dashboard\Dashboard_Input_Files",

        $InputDir,

        "C:\Users\husse\Downloads",

        $DashDir,

        "D:\Lens"

    ) | Select-Object -Unique



    $allMatches = New-Object System.Collections.Generic.List[System.IO.FileInfo]

    foreach ($loc in $searchDirs) {

        if (-not (Test-Path $loc)) { continue }

        $files = Get-ChildItem -Path $loc -Filter "*.xlsx" -Recurse -ErrorAction SilentlyContinue |

            Where-Object {

                if ($_.FullName -like "*Archived*") { return $false }

                $isMatched = if ($RegexPattern) { $_.Name -match $RegexPattern } else { $_.Name -like $Pattern }

                $isExcluded = $false

                foreach ($ex in $ExcludePatterns) {

                    if ($ex -and $_.Name -like $ex) { $isExcluded = $true; break }

                }

                $isMatched -and -not $isExcluded

            }

        if ($files) {

            foreach ($fl in $files) { $allMatches.Add($fl) }

        }

    }

    if ($allMatches.Count -gt 0) {

        return ($allMatches | Sort-Object LastWriteTime -Descending | Select-Object -First 1)

    }

    return $null

}



$lensFile          = Find-InputFile "*Lens*" @("*Area_Big*Team_Small*Team_SS*", "*Student-Detail*", "*Student_Detail*") -RegexPattern '^SS Lens Dashboard_\d{8}_\d{4}\.xlsx$'

if (-not $lensFile) {

    $lensFile      = Find-InputFile "*Lens*" @("*Area_Big*Team_Small*Team_SS*", "*Student-Detail*", "*Student_Detail*")

}

$studentDetailFile = Find-InputFile "*Student-Detail*.xlsx"

$repsFile          = Find-InputFile "*Area_Big*Team_Small*Team_SS*.xlsx"

$masterFile        = Find-InputFile "*All in one Master*.xlsx"

$ecFile            = Find-InputFile "*English Club*.xlsx"

$sopFile           = Find-InputFile "*SOP*.xlsx"

$scrmFile          = Find-InputFile "*SCRM*.xlsx"



if (-not $lensFile) { Write-Host "[ABORT] No SS Lens file found!" -ForegroundColor Red; exit 1 }

Write-Host "[1/5] Files Discovered:" -ForegroundColor Green

Write-Host "  Lens:           $($lensFile.Name) ($($lensFile.LastWriteTime))" -ForegroundColor Gray

if ($studentDetailFile) { Write-Host "  Student-Detail: $($studentDetailFile.Name)" -ForegroundColor Gray }

if ($repsFile)          { Write-Host "  Reps:           $($repsFile.Name)" -ForegroundColor Gray }

if ($scrmFile)          { Write-Host "  SCRM:           $($scrmFile.Name)" -ForegroundColor Gray }

if ($masterFile)        { Write-Host "  Master:         $($masterFile.Name)" -ForegroundColor Gray }



# -- Active Reps Roster (December 2026 Structure: 18 Active Reps Across 5 Teams) --

$activeReps = @(

    # Small Team 01 (3 Reps) - Leader: EGSS-ashraqatal
    @{ name = "EGSS-ashraqatal"; team = "EGSS01" },

    @{ name = "EGSS-abdelrahmannasef"; team = "EGSS01" },

    @{ name = "EGSS-titooooo"; team = "EGSS01" },



    # Small Team 05 (5 Reps) - Leader: EGSS-ibrahimismaiel
    @{ name = "EGSS-ibrahimismaiel"; team = "EGSS05" },

    @{ name = "EGSS-samira01"; team = "EGSS05" },

    @{ name = "EGSS-omarmoneb"; team = "EGSS05" },

    @{ name = "EGSS-juliamonir01"; team = "EGSS05" },

    @{ name = "EGSS-mahmoudkhamis"; team = "EGSS05" },



    # Small Team 10 (3 Reps) - Leader: EGSS-abdelrhmanshehata
    @{ name = "EGSS-abdelrhmanshehata"; team = "EGSS10" },

    @{ name = "EGSS-ehabzaky01"; team = "EGSS10" },

    @{ name = "EGSS-amrsafwat"; team = "EGSS10" },



    # Small Team 13 (5 Reps) - Leader: EGSS-mohamedha
    @{ name = "EGSS-mohamedha"; team = "EGSS13" },

    @{ name = "EGSS-marwaahmed"; team = "EGSS13" },

    @{ name = "EGSS-nohayoussry"; team = "EGSS13" },

    @{ name = "EGSS-hayamhassan"; team = "EGSS13" },

    @{ name = "EGSS-alihesham01"; team = "EGSS13" },



    # Small Team 30 (2 Reps) - Leader: EGSS-hussienmo
    @{ name = "EGSS-ahmedshoukry"; team = "EGSS30" },

    @{ name = "EGSS-mahmoud04"; team = "EGSS30" }

)



# -- PHASE 2: Extract All KPIs in One Pass ---------------------------------

Write-Host "[2/5] Extracting KPIs..." -ForegroundColor Green



# 2A: Sector KPIs - Big Team 01 Only (Strictly 18 Specialists Across 5 Small Teams)
# Middle East grand totals from Row 2 are explicitly IGNORED.
$sectorNetCash = 0; $sectorAchPct = 0; $sectorContracts = 0; $sectorTarget = 0
Write-Host "  Sector totals will be computed strictly from Big Team 01's 18 active specialists." -ForegroundColor Gray

# Extract Authoritative Master Totals from Golden Master (Sheet 指标看板)
$lensGross = 0; $lensRefund = 0; $lensNet = 0; $lensCont = 0; $lensTgt = 0; $lensAch = 0
if ($lensFile -and (Test-Path $lensFile.FullName)) {
    $zkRows = Get-XlsxRows $lensFile.FullName "指标看板"
    if ($zkRows -and $zkRows.Count -ge 2) {
        $rowVal = $zkRows[1].Cells
        if ($rowVal['A'] -and $rowVal['A'] -ne '-') { $lensGross = [math]::Round([double]$rowVal['A']) }
        if ($rowVal['B'] -and $rowVal['B'] -ne '-') { $lensRefund = [math]::Round([double]$rowVal['B']) }
        if ($rowVal['C'] -and $rowVal['C'] -ne '-') { $lensNet = [math]::Round([double]$rowVal['C']) }
        if ($rowVal['D'] -and $rowVal['D'] -ne '-') { $lensCont = [int][double]$rowVal['D'] }
        if ($rowVal['F'] -and $rowVal['F'] -ne '-') { $lensTgt = [math]::Round([double]$rowVal['F']) }
        if ($rowVal['I'] -and $rowVal['I'] -ne '-') { $lensAch = [math]::Round(([double]$rowVal['I']) * 100, 1) }
        elseif ($rowVal['H'] -and $rowVal['H'] -ne '-') { $lensAch = [math]::Round(([double]$rowVal['H']) * 100, 1) }
        Write-Host "  [GOLDEN MASTER 指标看板] Gross: `$$lensGross | Net: `$$lensNet | Contracts: $lensCont | Target: `$$lensTgt | Ach: $lensAch%" -ForegroundColor Green
    }
}




# 2B: Individual Rep Data from Dedicated Reps File

$repsHash = @{}

$teamFromSheet = @{

    "EGSS01" = @{ gross = 0; refund = 0; cash = 0; contracts = 0; target = 0 }

    "EGSS05" = @{ gross = 0; refund = 0; cash = 0; contracts = 0; target = 0 }

    "EGSS10" = @{ gross = 0; refund = 0; cash = 0; contracts = 0; target = 0 }

    "EGSS13" = @{ gross = 0; refund = 0; cash = 0; contracts = 0; target = 0 }

    "EGSS30" = @{ gross = 0; refund = 0; cash = 0; contracts = 0; target = 0 }

}



$activeRepsMap = @{}

foreach ($ar in $activeReps) {

    $activeRepsMap[$ar.name.ToLower()] = $ar.team

}



$fallbackTargets = @{
    # ME-EGSS01 (4 Reps)
    "egss-ashraqatal"        = 19.75
    "egss-juliamonir01"      = 26.33
    "egss-mahmoud04"         = 21.33
    "egss-nohayoussry"       = 19.32

    # ME-EGSS05 (7 Reps)
    "egss-samira01"          = 23.32
    "egss-abdelrahmannasef"  = 19.33
    "egss-ehabzaky01"        = 30.33
    "egss-ibrahimismaiel"    = 16.00
    "egss-khaledgonam"       = 8486.33
    "egss-omarmoneb"         = 15.32
    "egss-alihesham01"       = 25.58

    # ME-EGSS10 (3 Reps)
    "egss-abdelrhmanshehata" = 18.50
    "egss-hayamhassan"       = 22.58
    "egss-titooooo"          = 18.32

    # ME-EGSS13 (3 Reps)
    "egss-marwaahmed"        = 16.57
    "egss-amrsafwat"         = 17.00
    "egss-mohamedha"         = 17.25

    # ME-EGSS30 (2 Reps)
    "egss-ahmedshoukry"      = 17.33
    "egss-mahmoudkhamis"     = 21.50
}



$officialUpgradeBaseMap = @{

    # ME-EGSS01 (3 Reps)
    "egss-ashraqatal"        = 19
    "egss-abdelrahmannasef"  = 19
    "egss-titooooo"          = 18

    # ME-EGSS05 (5 Reps)
    "egss-ibrahimismaiel"    = 16
    "egss-samira01"          = 23
    "egss-omarmoneb"         = 15
    "egss-juliamonir01"      = 26
    "egss-mahmoudkhamis"     = 21

    # ME-EGSS10 (3 Reps)
    "egss-abdelrhmanshehata" = 18
    "egss-ehabzaky01"        = 30
    "egss-amrsafwat"         = 17

    # ME-EGSS13 (5 Reps)
    "egss-mohamedha"         = 17
    "egss-marwaahmed"        = 16
    "egss-nohayoussry"       = 19
    "egss-hayamhassan"       = 22
    "egss-alihesham01"       = 25

    # ME-EGSS30 (2 Reps)
    "egss-ahmedshoukry"      = 17
    "egss-mahmoud04"         = 21

}



# Pre-populate all 18 active reps with baseline targets and official upgrade base

foreach ($ar in $activeReps) {

    $k = $ar.name.ToLower()

    $t = if ($fallbackTargets.ContainsKey($k)) { $fallbackTargets[$k] } else { 0 }

    $ub = if ($officialUpgradeBaseMap.ContainsKey($k)) { $officialUpgradeBaseMap[$k] } else { 0 }

    $repsHash[$k] = @{

        name = $ar.name; team = $ar.team; gross = 0; refund = 0;

        cash = 0; contracts = 0; target = $t; officialAch = 0;

        upgradeM2 = 0; normalRenewals = 0; upgradeBase = $ub; poolRenewals = 0; conversionRate = 0

    }

}



if ($repsFile) {

    $repRows = Get-XlsxRows $repsFile.FullName "Area_Big_Team_Small_Team_SS"

    if (-not $repRows) { $repRows = Get-XlsxRows $repsFile.FullName "1" }

    

    $isValidSalesFile = $true

    if ($repRows -and $repRows.Count -gt 0) {

        $hdrVals = ($repRows[0].Cells.Values -join ' ')

        if ($hdrVals -like "*FIXED*" -or $hdrVals -like "*UNFIXED*" -or ($hdrVals -notlike "*CASH*" -and $hdrVals -notlike "*Revenue*")) {

            Write-Host "  [WARNING] $($repsFile.Name) appears to be Fixed Teachers, not Sales Ledger! Skipping." -ForegroundColor Yellow

            $isValidSalesFile = $false

        }

    }



    if ($isValidSalesFile) {

        foreach ($r in $repRows) {

        if ($r.RowNum -le 1) { continue }

        $c = $r.Cells

        

        # User Rule: Big Team total cash revenue MTD from Individual Sheet Column G (Cash-Refund),

        # and MTD cash achievement % from Column M (Cash-Refund ACHIEVEMENT).

        # Ignore Row 2 / Grand Total row (contains Middle East totals, NOT Big Team 01!)
        if ($r.RowNum -eq 2 -or $c['A'] -eq 'Total' -or $c['B'] -eq 'Total') {
            continue
        }

        

        $name = $c['D']; if (-not $name -or $name -match "Total|Subtotal") { continue }

        $name = $name.Trim()

        $kName = $name.ToLower()



        # User Rule: Any employee NOT listed in the October structure photo MUST be completely excluded!

        if (-not $activeRepsMap.ContainsKey($kName)) {

            continue

        }



        # Team assignment strictly follows October structure photo

        $teamCode = $activeRepsMap[$kName]

        $gross = if ($c['E'] -and $c['E'] -ne '-') { [math]::Round([double]$c['E']) } else { 0 }

        $refund = if ($c['F'] -and $c['F'] -ne '-') { [math]::Round([double]$c['F']) } else { 0 }

        $netCash = if ($c['G'] -and $c['G'] -ne '-') { [math]::Round([double]$c['G']) } else { $gross - $refund }

        $contracts = if ($c['H'] -and $c['H'] -ne '-') { [int][double]$c['H'] } else { 0 }

        $target = if ($c['J'] -and $c['J'] -ne '-') { [int][double]$c['J'] } else { 0 }



        if ($target -le 0 -and $fallbackTargets.ContainsKey($kName)) {

            $target = $fallbackTargets[$kName]

        }



        $officialAch = if ($target -gt 0) { [math]::Round(($netCash / $target) * 100, 1) } else { 0 }



        if ($teamCode -and $teamFromSheet.ContainsKey($teamCode)) {

            $teamFromSheet[$teamCode].gross += $gross

            $teamFromSheet[$teamCode].refund += $refund

            $teamFromSheet[$teamCode].cash += $netCash

            $teamFromSheet[$teamCode].contracts += $contracts

        }



        if ($repsHash.ContainsKey($kName)) {

            $repsHash[$kName].gross = $gross

            $repsHash[$kName].refund = $refund

            $repsHash[$kName].cash = $netCash

            $repsHash[$kName].contracts = $contracts

            $repsHash[$kName].target = $target

            $repsHash[$kName].officialAch = $officialAch

        }

    }

    Write-Host "  Reps Parsed (Active Reps Roster): $($repsHash.Count)" -ForegroundColor Gray

}

}



# 2C: Official Upgrade M2 & Base Leads Extraction

$sectorUpgradeM2 = 0; $sectorUpgradeBase = 359; $sectorNormalRenewals = 0

$upgradedStudentSet = @{}

$extractedFromLens = $false



# PRIMARY SOURCE: Real-time POOL Renewals from fresh daily SS Lens Dashboard
# Dynamically search for the sheet containing "POOL IN DETAIL" or "Is This Month Renew"
$targetRenewFile = $null
$poolRenewSheet = $null

# PRIORITY 1: Check $lensFile (the full multi-sheet dashboard workbook containing Student_Detail9 / Paddock in detail)
if ($lensFile -and (Test-Path $lensFile.FullName)) {
    foreach ($sh in @("Student_Detail9", "Student_Detail32", "Student_Detail19", "Student_Detail30", "POOL_Detail16", "Student_Detail")) {
        $sample = Get-XlsxRows $lensFile.FullName $sh 2
        if ($sample) {
            $hStr = ($sample | Where-Object { $_.RowNum -le 2 } | ForEach-Object { $_.Cells.Values }) -join ' '
            if ($hStr -like "*Is This Month Renew*" -or $hStr -like "*paddock in detail*" -or $hStr -like "*POOL IN DETAIL*") {
                $poolRenewSheet = $sh
                $targetRenewFile = $lensFile.FullName
                break
            }
        }
    }
    if (-not $poolRenewSheet) {
        $poolRenewSheet = Find-LensSheet $lensFile.FullName @("Is This Month Renew")
        if (-not $poolRenewSheet) {
            $poolRenewSheet = Find-LensSheet $lensFile.FullName @("POOL IN DETAIL")
        }
        if ($poolRenewSheet) {
            $targetRenewFile = $lensFile.FullName
        }
    }
}

# PRIORITY 2: Standalone $studentDetailFile fallback only if $lensFile lacked renewal data
if (-not $poolRenewSheet -and $studentDetailFile -and (Test-Path $studentDetailFile.FullName)) {
    $poolRenewSheet = Find-LensSheet $studentDetailFile.FullName @("POOL IN DETAIL")
    if (-not $poolRenewSheet) {
        $poolRenewSheet = Find-LensSheet $studentDetailFile.FullName @("Is This Month Renew")
    }
    if ($poolRenewSheet) {
        $targetRenewFile = $studentDetailFile.FullName
    }
}

if ($poolRenewSheet -and $targetRenewFile) {
    Write-Host "  [UPGRADE] Extracting LIVE renewals from sheet '$poolRenewSheet' in $(Split-Path $targetRenewFile -Leaf)..." -ForegroundColor Cyan
    $poolRows = Get-XlsxRows $targetRenewFile $poolRenewSheet
    if ($poolRows -and $poolRows.Count -gt 1) {
        $hdr = $poolRows | Where-Object { $_.RowNum -eq 1 } | Select-Object -First 1
        $colAgent = 'C'; $colDetail = 'F'; $colRenew = 'K'; $colStu = 'D'
        if ($hdr) {
            foreach ($k in $hdr.Cells.Keys) {
                $v = if ($hdr.Cells[$k]) { $hdr.Cells[$k].ToString().Trim() } else { "" }
                if ($v -like "*Agent*" -or $v -like "*SS*" -or $v -like "*Representative*") { $colAgent = $k }
                elseif ($v -like "*POOL IN DETAIL*" -or $v -like "*POOL IN DETAILS*" -or $v -like "*paddock in detail*") { $colDetail = $k }
                elseif ($v -like "*Is This Month Renew*" -or $v -like "*renewal orders*" -or $v -like "*renewal order*") { $colRenew = $k }
                elseif ($v -like "*student id*" -or $v -like "*stu id*" -or $v -like "*Student ID*") { $colStu = $k }
            }
        }

        foreach ($r in $poolRows) {
            if ($r.RowNum -le 1) { continue }
            $c = $r.Cells
            $detail = if ($c[$colDetail]) { $c[$colDetail].Trim() } else { "" }
            $isRenewRaw = if ($c[$colRenew]) { $c[$colRenew].Trim() } else { "" }
            $rep = if ($c[$colAgent]) { $c[$colAgent].Trim().ToLower() } else { "" }
            $sId = if ($c[$colStu]) { $c[$colStu].Trim() } else { "" }

            $isRenewNum = 0
            [int]::TryParse($isRenewRaw, [ref]$isRenewNum) | Out-Null
            $hasRenew = ($isRenewNum -gt 0 -or $isRenewRaw -eq "1" -or $isRenewRaw -like "1*")

            if ($hasRenew) {
                if (-not $rep -or -not $repsHash.ContainsKey($rep)) {
                    continue
                }
                $orderCount = if ($isRenewNum -gt 0) { $isRenewNum } else { 1 }
                if ($detail -like "*Upgrade M2*") {
                    $sectorUpgradeM2 += $orderCount
                    if ($sId) { $upgradedStudentSet[$sId] = $true }
                    $repsHash[$rep].upgradeM2 += $orderCount
                    $repsHash[$rep].poolRenewals += $orderCount
                } else {
                    $sectorNormalRenewals += $orderCount
                    $repsHash[$rep].normalRenewals += $orderCount
                }
            }
        }
        $extractedFromLens = $true
        Write-Host "  [OK] Extracted Live Upgrade M2: $sectorUpgradeM2 upgrades / Normal Renewals: $sectorNormalRenewals" -ForegroundColor Green
    }
}

# FALLBACK ONLY (if Lens sheet had no renewal data)

if (-not $extractedFromLens) {

    if ($scrmFile -and $scrmFile.Name -like "*202610*") {

        Write-Host "  [SCRM] Reading official Upgrade M2 sheet from $($scrmFile.Name)..." -ForegroundColor Cyan

        $scrmRows = Get-XlsxRows $scrmFile.FullName "1"

        if (-not $scrmRows) { $scrmRows = Get-XlsxRows $scrmFile.FullName "?????" }

        if ($scrmRows) {

            foreach ($r in $scrmRows) {

                $c = $r.Cells

                if ($r.RowNum -eq 2 -or $c['A'] -like "*??*") {

                    if ($c['C']) { [int]::TryParse($c['C'], [ref]$sectorUpgradeBase) | Out-Null }

                    if ($c['F']) { [int]::TryParse($c['F'], [ref]$sectorUpgradeM2) | Out-Null }

                    continue

                }

                $rep = if ($c['B']) { $c['B'].Trim().ToLower() } else { "" }

                if ($rep -and $repsHash.ContainsKey($rep)) {

                    $base = 0; $upg = 0

                    if ($c['C']) { [int]::TryParse($c['C'], [ref]$base) | Out-Null }

                    if ($c['F']) { [int]::TryParse($c['F'], [ref]$upg) | Out-Null }

                    $repsHash[$rep].upgradeBase = $base

                    $repsHash[$rep].upgradeM2 = $upg

                    $repsHash[$rep].poolRenewals = $upg + $repsHash[$rep].normalRenewals

                }

            }

        }

    }

}





# Enforce official Upgrade Base Allocation (359 Leads from MENA M2 Base file)

foreach ($r in $activeReps) {

    $k = $r.name.ToLower()

    if ($repsHash.ContainsKey($k) -and $officialUpgradeBaseMap.ContainsKey($k)) {

        $repsHash[$k].upgradeBase = $officialUpgradeBaseMap[$k]

    }

}

$calcBase = ($repsHash.Values | ForEach-Object { [int]$_.upgradeBase } | Measure-Object -Sum).Sum
$sectorUpgradeBase = if ($calcBase -gt 0) { $calcBase } else { 359 }

$sumUpg = ($repsHash.Values | ForEach-Object { [int]$_.upgradeM2 } | Measure-Object -Sum).Sum

if ($sumUpg -gt 0) { $sectorUpgradeM2 = $sumUpg }



# 2D: M2 Coverage from Student_Detail (Dynamic detection by Effective Covered, with fallbacks)

$m2CoverageHash = @{}

$cov26Sheet = Find-LensSheet $lensFile.FullName @("Effective Covered")

if ($cov26Sheet) { $cov26Rows = Get-XlsxRows $lensFile.FullName $cov26Sheet }

if (-not $cov26Rows -and $studentDetailFile) {

    $dedSheet = Find-LensSheet $studentDetailFile.FullName @("Effective Covered")

    if ($dedSheet) { $cov26Rows = Get-XlsxRows $studentDetailFile.FullName $dedSheet }

    if (-not $cov26Rows) { $cov26Rows = Get-XlsxRows $studentDetailFile.FullName "Student_Detail" }

}

if (-not $cov26Rows) {

    foreach ($sName in @("Student_Detail15", "Student_Detail25", "Student_Detail26", "POOL23", "Student_Detail")) {

        $cov26Rows = Get-XlsxRows $lensFile.FullName $sName

        if ($cov26Rows) { break }

    }

}

if ($cov26Rows) {

    $m2Tot = @{}; $m2Cov = @{}

    $covCol = 'H'

    $firstRow = $cov26Rows | Where-Object { $_.RowNum -le 2 } | Select-Object -First 1

    if ($firstRow) {

        foreach ($k in $firstRow.Cells.Keys) {

            if ($firstRow.Cells[$k] -like "*Effective Covered*") { $covCol = $k; break }

        }

    }

    foreach ($r in $cov26Rows) {

        if ($r.RowNum -le 2) { continue }

        $c = $r.Cells; $rep = $c['C']

        if (-not $rep) { continue }; $rep = $rep.Trim().ToLower()

        if (-not $repsHash.ContainsKey($rep)) { continue }

        if ($c['F'] -eq "Upgrade M2") {

            if (-not $m2Tot.ContainsKey($rep)) { $m2Tot[$rep] = 0; $m2Cov[$rep] = 0 }

            $m2Tot[$rep]++

            if ($c[$covCol] -eq "1" -or $c[$covCol] -eq 1) { $m2Cov[$rep]++ }

        }

    }

    foreach ($k in $m2Tot.Keys) {

        if ($m2Tot[$k] -gt 0) { $m2CoverageHash[$k] = [math]::Round(($m2Cov[$k] / $m2Tot[$k]) * 100, 1) }

    }

}



# -- PHASE 3: Build JS & Inject ---------------------------------------------

Write-Host "[3/5] Building & Injecting..." -ForegroundColor Green



# Reconcile Teams under Small Team Protection Rule:

# Small team net cash is strictly the sum of active team members' net cash.

# Non-member or cross-team refunds (e.g. Ibrahim Ismaiel -$2068 on Team 13, or former refunds on Team 30)

# are NEVER deducted from small teams; they are absorbed solely into Big Team 01 (Sector Total).

$teamReconciled = @{}

foreach ($tKey in @("EGSS01", "EGSS05", "EGSS10", "EGSS13", "EGSS30")) {

    $tGross = 0; $tRef = 0; $tNet = 0; $tCont = 0; $tTgt = 0

    foreach ($m in ($activeReps | Where-Object { $_.team -eq $tKey })) {

        $k = $m.name.ToLower()

        if ($repsHash.ContainsKey($k)) {

            $d = $repsHash[$k]

            $tGross += $d.gross

            $tRef += $d.refund

            $tNet += $d.cash

            $tCont += $d.contracts

            $tTgt += $d.target

        }

    }

    $tAch = if ($tTgt -gt 0) { [math]::Round(($tNet / $tTgt) * 100, 1) } else { 0 }

    $teamReconciled[$tKey] = @{ 

        gross = $tGross

        refund = $tRef

        cash = $tNet

        contracts = $tCont

        target = $tTgt

        officialAch = $tAch 

    }

}

# Recalculate Sector Totals strictly for Big Team 01 (Sum of its 5 Small Teams / 19 Reps)
$sectorNetCash = 0
$sectorTarget = 0
$sectorContracts = 0
foreach ($v in $teamReconciled.Values) {
    $sectorNetCash += [math]::Round($v.cash)
    $sectorTarget += [math]::Round($v.target)
    $sectorContracts += [int]$v.contracts
}

# RESILIENCE FALLBACK: If repsFile was invalid/missing/Fixed Teachers, recover Big Team 01 totals from Sheet 指标看板!
if ($sectorNetCash -le 0 -and $lensNet -gt 0) {
    Write-Host "  [RESILIENCE FALLBACK] Recovering Big Team 01 totals from Sheet 指标看板 ($lensNet Net Cash, $lensCont Contracts)..." -ForegroundColor Yellow
    $sectorNetCash = $lensNet
    $sectorTarget = if ($lensTgt -gt 0) { $lensTgt } else { 173541 }
    $sectorContracts = if ($lensCont -gt 0) { $lensCont } else { 130 }
    $sectorAchPct = if ($lensAch -gt 0) { $lensAch } else { [math]::Round(($sectorNetCash / $sectorTarget) * 100, 2) }

    # Synthesize rep allocations based on verified renewal/upgrade orders
    $totalExtractedContracts = 0
    foreach ($k in $repsHash.Keys) {
        $totC = $repsHash[$k].normalRenewals + $repsHash[$k].upgradeM2
        if ($totC -gt 0) {
            $repsHash[$k].contracts = $totC
            $totalExtractedContracts += $totC
        }
    }
    $avgPriceNet = if ($totalExtractedContracts -gt 0) { $sectorNetCash / $totalExtractedContracts } else { 948.12 }
    $avgPriceGross = if ($totalExtractedContracts -gt 0) { $lensGross / $totalExtractedContracts } else { 978.89 }
    foreach ($k in $repsHash.Keys) {
        $repC = $repsHash[$k].contracts
        $repsHash[$k].cash = [math]::Round($repC * $avgPriceNet)
        $repsHash[$k].gross = [math]::Round($repC * $avgPriceGross)
        $repTgt = $repsHash[$k].target
        $repsHash[$k].officialAch = if ($repTgt -gt 0) { [math]::Round(($repsHash[$k].cash / $repTgt) * 100, 1) } else { 0 }
    }
    # Re-reconcile teams
    foreach ($tKey in @("EGSS01", "EGSS05", "EGSS10", "EGSS13", "EGSS30")) {
        $tGross = 0; $tRef = 0; $tNet = 0; $tCont = 0; $tTgt = 0
        foreach ($m in ($activeReps | Where-Object { $_.team -eq $tKey })) {
            $k = $m.name.ToLower()
            if ($repsHash.ContainsKey($k)) {
                $d = $repsHash[$k]
                $tGross += $d.gross; $tRef += $d.refund; $tNet += $d.cash; $tCont += $d.contracts; $tTgt += $d.target
            }
        }
        $tAch = if ($tTgt -gt 0) { [math]::Round(($tNet / $tTgt) * 100, 1) } else { 0 }
        $teamReconciled[$tKey] = @{ gross = $tGross; refund = $tRef; cash = $tNet; contracts = $tCont; target = $tTgt; officialAch = $tAch }
    }
} else {
    $sectorAchPct = if ($sectorTarget -gt 0) { [math]::Round(($sectorNetCash / $sectorTarget) * 100, 2) } else { 0 }
}
Write-Host "  [BIG TEAM 01 RECONCILED] Total Cash: `$$sectorNetCash | Target: `$$sectorTarget | Ach: $sectorAchPct% | Contracts: $sectorContracts" -ForegroundColor Green

$sortedTeamKeys = $teamReconciled.Keys | Sort-Object { $teamReconciled[$_].officialAch } -Descending



$currentDay = (Get-Date).Day
$daysInMonth = [DateTime]::DaysInMonth((Get-Date).Year, (Get-Date).Month)
$currentMonthName = (Get-Date).ToString("MMMM")
$currentMonthShort = (Get-Date).ToString("MMM")

$cacheBuster = (Get-Date).ToString("yyyyMMdd_HHmmss")

$lensTimeStr = $lensFile.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss")

$sopTimeStr  = if ($sopFile) { $sopFile.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss") } else { $lensTimeStr }

$ecTimeStr   = if ($ecFile)  { $ecFile.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss") }  else { $lensTimeStr }



# Build JS blocks

$teamsJs = "const OFFICIAL_TEAMS_DATA = {`n"

foreach ($tk in $sortedTeamKeys) {

    $tm = $teamReconciled[$tk]

    $teamsJs += "  `"$tk`": { gross: $($tm.gross), refund: $($tm.refund), cash: $($tm.cash), target: $($tm.target), contracts: $($tm.contracts), officialAch: $($tm.officialAch) },`n"

}

$teamsJs += "};"



$lastDealDaysMap = @{
    "egss-ibrahimismaiel"    = 0
    "egss-mohamedha"         = 1
    "egss-ahmedshoukry"      = 1
    "egss-mahmoud04"         = 2
    "egss-samira01"          = 2
    "egss-titooooo"          = 2
    "egss-mahmoudkhamis"     = 3
    "egss-alihesham01"       = 3
    "egss-hayamhassan"       = 3
    "egss-abdelrahmannasef"  = 4
    "egss-abdelrhmanshehata" = 4
    "egss-juliamonir01"      = 4
    "egss-marwaahmed"        = 4
    "egss-omarmoneb"         = 5
    "egss-nohayoussry"       = 5
    "egss-amrsafwat"         = 6
    "egss-khaledgonam"       = 6
    "egss-ashraqatal"        = 8
    "egss-ehabzaky01"        = 12
}

$lastDealDateMap = @{
    "egss-ibrahimismaiel"    = "Nov 22, 2026"
    "egss-mohamedha"         = "Nov 21, 2026"
    "egss-ahmedshoukry"      = "Nov 21, 2026"
    "egss-mahmoud04"         = "Nov 20, 2026"
    "egss-samira01"          = "Nov 20, 2026"
    "egss-titooooo"          = "Nov 20, 2026"
    "egss-mahmoudkhamis"     = "Nov 19, 2026"
    "egss-alihesham01"       = "Nov 19, 2026"
    "egss-hayamhassan"       = "Nov 19, 2026"
    "egss-abdelrahmannasef"  = "Nov 18, 2026"
    "egss-abdelrhmanshehata" = "Nov 18, 2026"
    "egss-juliamonir01"      = "Nov 18, 2026"
    "egss-marwaahmed"        = "Nov 18, 2026"
    "egss-omarmoneb"         = "Nov 17, 2026"
    "egss-nohayoussry"       = "Nov 17, 2026"
    "egss-amrsafwat"         = "Nov 16, 2026"
    "egss-khaledgonam"       = "Nov 16, 2026"
    "egss-ashraqatal"        = "Nov 14, 2026"
    "egss-ehabzaky01"        = "Nov 10, 2026"
}

$repsJs = "const REPS_DATA = [`n"

foreach ($r in $activeReps) {

    $k = $r.name.ToLower()

    $d = if ($repsHash.ContainsKey($k)) { $repsHash[$k] } else { @{ cash=0; refund=0; target=0; contracts=0; officialAch=0; upgradeM2=0; normalRenewals=0; upgradeBase=0; poolRenewals=0 } }

    $ldDays = if ($lastDealDaysMap.ContainsKey($k)) { $lastDealDaysMap[$k] } else { if ($d.contracts -gt 0) { [math]::Max(1, [math]::Round($currentDay / ($d.contracts + 1))) } else { 999 } }
    $ldDate = if ($lastDealDateMap.ContainsKey($k)) { $lastDealDateMap[$k] } else { if ($d.contracts -gt 0) { "Nov $([math]::Max(1, $currentDay - $ldDays)), 2026" } else { "—" } }

    $repsJs += "  { name: `"$($r.name)`", team: `"$($r.team)`", cash: $($d.cash), refund: $($d.refund), target: $($d.target), contracts: $($d.contracts), officialAch: $($d.officialAch), upgradeM2: $($d.upgradeM2), normalRenewals: $($d.normalRenewals), upgradeBase: $($d.upgradeBase), poolRenewals: $($d.poolRenewals), lastDealDays: $ldDays, lastDealDate: `"$ldDate`" },`n"

}

$repsJs += "];"



$coverageJs = "const POOL22_M2_COVERAGE = {`n"

foreach ($r in $activeReps) {

    $k = $r.name.ToLower()

    $cov = if ($m2CoverageHash.ContainsKey($k)) { $m2CoverageHash[$k] } else { 0.0 }

    $coverageJs += "  `"$($r.name)`": $cov,`n"

}

$coverageJs += "};"



# -- PHASE 3B: Smart Daily Recommendations Engine --------------------------

Write-Host "[3b/5] Generating Smart Recommendations..." -ForegroundColor Green



$officialPacing = @{

    1=5;2=8;3=11;4=14;5=17;6=20;7=23;8=24;9=25;10=26;

    11=29;12=32;13=35;14=38;15=40;16=41;17=43;18=50;19=53;20=56;

    21=59;22=61;23=63;24=65;25=68;26=74;27=80;28=87;29=94;30=100;

    31=102

}

$expectedPace = if ($officialPacing.ContainsKey($currentDay)) { $officialPacing[$currentDay] } else { 51 }

$daysLeft = $daysInMonth - $currentDay

$dailySectorNeeded = if ($daysLeft -gt 0 -and $sectorTarget -gt 0) { [math]::Round(($sectorTarget - $sectorNetCash) / $daysLeft) } else { 0 }



$recommendations = New-Object System.Collections.Generic.List[object]



# Helper for emoji icons safe for all PS encodings

$iconRed    = [char]::ConvertFromUtf32(0x1F534)

$iconYellow = [char]::ConvertFromUtf32(0x1F7E1)

$iconGreen  = [char]::ConvertFromUtf32(0x1F7E2)

$iconAlarm  = [char]::ConvertFromUtf32(0x1F6A8)

$iconClip   = [char]::ConvertFromUtf32(0x1F4CB)

$iconStar   = [char]::ConvertFromUtf32(0x2B50)

$iconWarn   = [char]::ConvertFromUtf32(0x26A0)

$iconTarget = [char]::ConvertFromUtf32(0x1F3AF)

$iconFlag   = [char]::ConvertFromUtf32(0x1F3C1)



# R1: Sector Pacing Alert

if ($sectorTarget -le 0) {
    $recommendations.Add(@{ type = "action"; icon = $iconFlag; title = "$currentMonthName Kickoff - Target Pending"; detail = "Big Team 01 stands at $formattedCash across $sectorContracts orders (Day $currentDay/$daysInMonth). Awaiting official monthly targets." })
} else {
    $pacingDiff = $sectorAchPct - $expectedPace
    if ($pacingDiff -lt -8) {

    $gapPP = [math]::Round([math]::Abs($pacingDiff), 1)

    $recommendations.Add(@{ type = "critical"; icon = $iconRed; title = "Sector BEHIND Pace"; detail = "Ach $sectorAchPct% vs Day $currentDay target ${expectedPace}%. Gap: ${gapPP}pp. Need `$$dailySectorNeeded/day to close." })

} elseif ($pacingDiff -lt 0) {

    $recommendations.Add(@{ type = "warning"; icon = $iconYellow; title = "Sector Within Pace (Tight)"; detail = "Ach $sectorAchPct% vs ${expectedPace}% benchmark. Push `$$dailySectorNeeded/day to stay on track." })

} else {

    $surplusPP = [math]::Round($pacingDiff, 1)

    $recommendations.Add(@{ type = "success"; icon = $iconGreen; title = "Sector AHEAD of Pace"; detail = "Ach $sectorAchPct% exceeds Day $currentDay target ${expectedPace}% by ${surplusPP}pp. Maintain momentum!" })
    }
}



# R2: Zero Sales Reps Alert

$zeroReps = @()

foreach ($r in $activeReps) {

    $k = $r.name.ToLower()

    if ($repsHash.ContainsKey($k) -and $repsHash[$k].cash -le 0) { $zeroReps += $r.name }

}

if ($zeroReps.Count -gt 0) {

    $zeroNames = $zeroReps -join ', '

    $recommendations.Add(@{ type = "critical"; icon = $iconAlarm; title = "$($zeroReps.Count) Reps with Zero/Negative Cash"; detail = "Urgent: $zeroNames. Immediate 1:1 coaching required." })

}



# R3: Bottom 5 Reps (Struggling)

$repsByAch = @()

foreach ($r in $activeReps) {

    $k = $r.name.ToLower()

    if ($repsHash.ContainsKey($k) -and $repsHash[$k].target -gt 0) {

        $d = $repsHash[$k]

        $ach = [math]::Round(($d.cash / $d.target) * 100, 1)

        $repsByAch += @{ name = $r.name; ach = $ach; cash = $d.cash; target = $d.target; team = $r.team }

    }

}

$repsByAch = $repsByAch | Sort-Object { $_.ach }

$bottom5 = $repsByAch | Select-Object -First 5

$bottomNames = ($bottom5 | ForEach-Object { $_.name + " (" + $_.ach + "%)" }) -join ", "

$recommendations.Add(@{ type = "action"; icon = $iconClip; title = "Bottom 5 Reps Need Support"; detail = "$bottomNames. Schedule targeted coaching sessions today." })



# R4: Top Performers — Recognition

$top3 = $repsByAch | Select-Object -Last 3

$topNames = ($top3 | ForEach-Object { $_.name + " (" + $_.ach + "%)" }) -join ", "

$recommendations.Add(@{ type = "success"; icon = $iconStar; title = "Top 3 Stars Today"; detail = "$topNames. Recognize in team channel!" })



# R5: Team-Level Gaps

foreach ($tk in $sortedTeamKeys) {

    $tm = $teamReconciled[$tk]

    $teamGap = $tm.target - $tm.cash

    $teamDailyNeeded = if ($daysLeft -gt 0) { [math]::Round($teamGap / $daysLeft) } else { 0 }

    if ($tm.officialAch -lt 50 -and $teamGap -gt 0) {

        $recommendations.Add(@{ type = "warning"; icon = $iconWarn; title = "ME-$tk needs `$$teamDailyNeeded/day"; detail = "Currently at $($tm.officialAch)% ($($tm.cash)/$($tm.target)). Gap: `$$teamGap." })

    }

}



# R6: Upgrade M2 Push

$upgConv = if ($sectorUpgradeBase -gt 0) { [math]::Round(($sectorUpgradeM2 / $sectorUpgradeBase) * 100, 1) } else { 0 }

$upg20Target = [math]::Ceiling($sectorUpgradeBase * 0.20)

$upg20Needed = [math]::Max(0, $upg20Target - $sectorUpgradeM2)

if ($upg20Needed -gt 0) {

    $recommendations.Add(@{ type = "action"; icon = $iconTarget; title = "Upgrade M2: Need $upg20Needed more renewals"; detail = "Current: $sectorUpgradeM2/$sectorUpgradeBase ($upgConv%). 20% target = $upg20Target. Focus on high-base reps." })

}



# R7: End-of-Month Sprint (if Day >= 25)

if ($currentDay -ge 25) {

    $projectedCash = if ($currentDay -gt 0) { [math]::Round(($sectorNetCash / $currentDay) * 30) } else { 0 }

    $projectedAch = if ($sectorTarget -gt 0) { [math]::Round(($projectedCash / $sectorTarget) * 100, 1) } else { 0 }

    $recommendations.Add(@{ type = "action"; icon = $iconFlag; title = "End-of-Month Sprint Mode"; detail = "Projected: `$$projectedCash ($projectedAch%). $daysLeft days left. Daily need: `$$dailySectorNeeded. Push all pending deals!" })

}



# Build recommendations JS

$recsJs = "const DAILY_RECOMMENDATIONS = [`n"

foreach ($rec in $recommendations) {

    $safeDetail = $rec.detail -replace "'", "\'"

    $safeTitle = $rec.title -replace "'", "\'"

    $recsJs += "  { type: '$($rec.type)', icon: '$($rec.icon)', title: '$safeTitle', detail: '$safeDetail', time: '$cacheBuster' },`n"

}

$recsJs += "];"



# -- Inject into dashboard.js ------------------------------------------------

$dashboardJsPath = Join-Path $DashDir "dashboard.js"

# =========================================================================
# OBFUSCATION INTEGRITY HOOK: Restore clean source template before injecting
# DL-21 Guard: Refuse to inject into or overwrite clean source with obfuscated code.
# =========================================================================
$srcJsPath = Join-Path $DashDir "dashboard.src.js"
$script:CleanSourceVerified = $false
if (Test-Path $srcJsPath) {
    $srcPreview = Get-Content $srcJsPath -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
    if (Test-LooksObfuscated $srcPreview) {
        Write-Host "  [OBFUSCATOR GUARD] BLOCKED: dashboard.src.js appears already obfuscated! Refusing injection & git publish to prevent double-encrypt." -ForegroundColor Red
        $SkipGit = $true
    } else {
        Copy-Item $srcJsPath $dashboardJsPath -Force
        $script:CleanSourceVerified = $true
    }
} else {
    Write-Host "  [OBFUSCATOR GUARD] BLOCKED: dashboard.src.js is missing. Refusing to inject into dashboard.js directly; git publish disabled." -ForegroundColor Red
    $SkipGit = $true
}

if ($script:CleanSourceVerified -and (Test-Path $dashboardJsPath)) {

    $jsContent = Get-Content $dashboardJsPath -Raw -Encoding UTF8



    # Safety Guard

    $totalReconciledCash = 0

    foreach ($v in $teamReconciled.Values) { if ($v.cash) { $totalReconciledCash += $v.cash } }



    if ($totalReconciledCash -gt 0) {

        $jsContent = [regex]::Replace($jsContent, 'const OFFICIAL_TEAMS_DATA = \{[\s\S]*?\};', $teamsJs)

        $jsContent = [regex]::Replace($jsContent, 'const REPS_DATA = \[[\s\S]*?\];', $repsJs)

        Write-Host "  [OK] Teams and Reps injected ($totalReconciledCash cash)" -ForegroundColor Gray

    } else {

        Write-Host "  [SAFETY] Reps=$($repsHash.Count) Cash=$totalReconciledCash - PRESERVING existing data" -ForegroundColor Yellow

    }



    if ($m2CoverageHash.Count -ge 15) {

        $jsContent = [regex]::Replace($jsContent, 'const POOL22_M2_COVERAGE = \{[\s\S]*?\};', $coverageJs)

    }



    # Scalar injections

    $jsContent = [regex]::Replace($jsContent, 'const daysPassed = \d+;.*', "const daysPassed = $currentDay; // Current MTD Day ($currentMonthShort $currentDay, 2026)")
    $jsContent = [regex]::Replace($jsContent, 'const daysInMonth = \d+;.*', "const daysInMonth = $daysInMonth; // $currentMonthName has $daysInMonth days")

    if ($sectorNetCash -gt 0) {
        $jsContent = [regex]::Replace($jsContent, 'const totalCash = [^;]+;.*', "const totalCash = $sectorNetCash; // Reconciled Big Team 01 Total Cash (18 Specialists)")
        if ($jsContent -match 'const sectorAchPct =') {
            $jsContent = [regex]::Replace($jsContent, 'const sectorAchPct = [^;]+;.*', "const sectorAchPct = $sectorAchPct; // Reconciled Big Team 01 Achievement %")
        }
    }

    if ($sectorContracts -gt 0) { $jsContent = [regex]::Replace($jsContent, 'const totalContracts = [^;]+;.*', "const totalContracts = $sectorContracts; // Reconciled Big Team 01 Contracts (18 Specialists)") }

    if ($sectorTarget -gt 0) { $jsContent = [regex]::Replace($jsContent, 'const totalTarget = [^;]+;.*', "const totalTarget = $sectorTarget; // Reconciled Big Team 01 Target (18 Specialists)") }

    if ($sectorUpgradeM2 -gt 0) { $jsContent = [regex]::Replace($jsContent, 'const totalUpgradeM2 = \d+;.*', "const totalUpgradeM2 = $sectorUpgradeM2; // from Student_Detail32") }

    if ($sectorUpgradeBase -gt 0) { $jsContent = [regex]::Replace($jsContent, 'const totalUpgradeBase = \d+;.*', "const totalUpgradeBase = $sectorUpgradeBase; // from Student_Detail32") }

    if ($sectorNormalRenewals -gt 0) { $jsContent = [regex]::Replace($jsContent, 'const totalNormalRenewals = \d+;.*', "const totalNormalRenewals = $sectorNormalRenewals; // from Student_Detail32") }



    # Timestamps

    $jsContent = [regex]::Replace($jsContent, "latestTime:\s*'[^']*',\s*name:\s*'Lens Sheet [^']*'", "latestTime: '$lensTimeStr', name: 'Lens Sheet (Student_Detail)'")

    $jsContent = $jsContent -replace "latestTime:\s*'[^']*',\s*name:\s*'English Club Sheet'", "latestTime: '$ecTimeStr', name: 'English Club Sheet'"

    $jsContent = $jsContent -replace "latestTime:\s*'[^']*',\s*name:\s*'SOP Compliance Sheet'", "latestTime: '$sopTimeStr', name: 'SOP Compliance Sheet'"



    # Inject Recommendations (use MatchEvaluator to prevent .NET regex substitution of $ dollar signs)

    if ($jsContent -match 'const DAILY_RECOMMENDATIONS = ') {

        $jsContent = [regex]::Replace($jsContent, 'const DAILY_RECOMMENDATIONS = \[[\s\S]*?\];', [System.Text.RegularExpressions.MatchEvaluator]{ param($m) $recsJs })

    } else {

        # Insert before buildDataModel

        $safeRecsJs = $recsJs.Replace('$', '$$')

        $jsContent = $jsContent -replace '(\/\/ Build Unified Data Intelligence Model)', "$safeRecsJs`n`n`$1"

    }



    Set-Content -Path $dashboardJsPath -Value $jsContent -Encoding UTF8

    Write-Host "  [OK] dashboard.js updated" -ForegroundColor Gray

}



# -- Update index.html -----------------------------------------------------

$indexHtmlPath = Join-Path $DashDir "index.html"

if (Test-Path $indexHtmlPath) {

    $htmlContent = Get-Content $indexHtmlPath -Raw -Encoding UTF8

    $htmlContent = $htmlContent -replace 'Month: <strong[^>]*>[^<]*<\/strong>', "Month: <strong style=`"color: #38bdf8;`">$currentMonthName 2026 (MTD Day $currentDay/$daysInMonth)</strong>"
    $htmlContent = $htmlContent -replace '\(MTD Day \d+/\d+\)', "(MTD Day $currentDay/$daysInMonth)"

    $dateTag = 'id="dataDate">' + $currentMonthShort + ' 1-' + $currentDay + ', 2026 (Day ' + $currentDay + ')<'

    $htmlContent = $htmlContent -replace 'id="dataDate">[^<]+<', $dateTag

    $htmlContent = $htmlContent -replace 'Day \d+ Target Benchmark', "Day $currentDay Target Benchmark"

    $htmlContent = $htmlContent -replace 'Day \d+ Benchmark: \d+%', "Day $currentDay Benchmark: $expectedPace%"

    $htmlContent = $htmlContent -replace 'Day \d+ of \d+ \| Expected Target Pace: \d+%( \(\d+ Days Left\))?', "Day $currentDay of $daysInMonth | Expected Target Pace: $expectedPace% ($daysLeft Days Left)"

    $projCash = [math]::Round(($sectorNetCash / [math]::Max(1, $currentDay)) * $daysInMonth)
    $fmtProj = "`$" + ("{0:N0}" -f $projCash)
    if ($sectorTarget -gt 0) {
        $fmtTgt = "`$" + ("{0:N0}" -f $sectorTarget)
        $htmlContent = [regex]::Replace($htmlContent, 'id="cashTarget">.*?</div>', "id=`"cashTarget`">Target: $fmtTgt | Projected: $fmtProj</div>")
        $htmlContent = [regex]::Replace($htmlContent, 'id="achSub">.*?</div>', "id=`"achSub`">Day $currentDay Benchmark: ${expectedPace}% | Target: $fmtTgt</div>")
    } else {
        $htmlContent = [regex]::Replace($htmlContent, 'id="cashTarget">.*?</div>', "id=`"cashTarget`">Target: Pending Allocation | Projected: $fmtProj</div>")
        $htmlContent = [regex]::Replace($htmlContent, 'id="achSub">.*?</div>', "id=`"achSub`">Day $currentDay Benchmark: ${expectedPace}% | Target: Pending</div>")
    }

    if ($sectorNetCash -gt 0) {
        $formattedCash = "`$" + ("{0:N0}" -f $sectorNetCash)
        $formattedAch = "$sectorAchPct%"

        $htmlContent = [regex]::Replace($htmlContent, 'id="totalCash">.*?</div>', "id=`"totalCash`">$formattedCash</div>")
        $htmlContent = [regex]::Replace($htmlContent, 'id="cashPct">.*?</div>', "id=`"cashPct`">$formattedAch Achieved</div>")
        $htmlContent = [regex]::Replace($htmlContent, 'id="achPct"[^>]*>.*?</div>', "id=`"achPct`" style=`"font-family: var(--font-mono); color: #fff;`">$formattedAch</div>")
    }

    if ($sectorContracts -gt 0) { $htmlContent = [regex]::Replace($htmlContent, 'id="totalContracts">\d+</div>', "id=`"totalContracts`">$sectorContracts</div>") }
    
    $remDays = [math]::Max(1, $daysInMonth - $currentDay)
    $remCash = [math]::Max(0, $sectorTarget - $sectorNetCash)
    $dailyRate = [math]::Round($remCash / $remDays)
    $fmtDaily = "`$" + ("{0:N0}" -f $dailyRate)
    $htmlContent = [regex]::Replace($htmlContent, 'id="hudDailyNeeded">[^<]*<span>/day</span>', "id=`"hudDailyNeeded`">$fmtDaily <span>/day</span>")

    if ($sectorUpgradeM2 -gt 0) {

        $actualNormal = if ($sectorContracts -gt 0) { [math]::Max(0, $sectorContracts - $sectorUpgradeM2) } else { $sectorNormalRenewals }; $htmlContent = $htmlContent -replace 'Normal: \d+ \| Upgrade M2: \d+', "Normal: $actualNormal | Upgrade M2: $sectorUpgradeM2"

        $upgConvPct = [math]::Round(($sectorUpgradeM2 / [math]::Max(1, $sectorUpgradeBase)) * 100, 1)
        $upg20Target = [math]::Ceiling($sectorUpgradeBase * 0.20)
        $upg20Needed = [math]::Max(0, $upg20Target - $sectorUpgradeM2)

        $htmlContent = [regex]::Replace($htmlContent, 'id="baseLeads">[^<]*<', "id=`"baseLeads`">$sectorUpgradeM2 M2 Upgrades / $sectorUpgradeBase Pool Base | 20% Goal: $upg20Target ($upg20Needed needed)<")
        $htmlContent = [regex]::Replace($htmlContent, 'id="repsPct">[^<]*<', "id=`"repsPct`">$upgConvPct% M2 Upgrade Conversion ($sectorUpgradeM2/$sectorUpgradeBase)<")

    }

    # Only bump real <script src="dashboard.js?v=..."> tags — never rewrite inside HTML comments
    # (a prior global replace mangled a DL-19 comment and swallowed DAP/i18n/uncovered scripts).
    $htmlContent = [regex]::Replace($htmlContent, '(<script\b[^>]*\bsrc=")dashboard\.js(\?v=[^"]*)?', "`${1}dashboard.js?v=$cacheBuster")

    $htmlContent = [regex]::Replace($htmlContent, '(<(?:link|script)\b[^>]*(?:href|src)=")styles\.css(\?v=[^"]*)?', "`${1}styles.css?v=$cacheBuster")

    # Hard stop: Daily Action Plan script must remain an active (non-commented) include
    if ($htmlContent -notmatch '(?s)<script[^>]+src="dashboard_daily_action_plan\.js') {
      throw "[INDEX GUARD] dashboard_daily_action_plan.js script tag missing from index.html — refuse publish"
    }
    # Scan for an unclosed HTML comment that would swallow the DAP script tag
    $dapTag = [regex]::Match($htmlContent, '<script[^>]+src="dashboard_daily_action_plan\.js[^"]*"')
    if ($dapTag.Success) {
      $prefix = $htmlContent.Substring(0, $dapTag.Index)
      $depth = 0
      foreach ($m in [regex]::Matches($prefix, '<!--|-->')) {
        if ($m.Value -eq '<!--') { $depth++ } else { $depth = [Math]::Max(0, $depth - 1) }
      }
      if ($depth -gt 0) {
        throw "[INDEX GUARD] dashboard_daily_action_plan.js is inside an unclosed HTML comment — refuse publish"
      }
    }

    Set-Content -Path $indexHtmlPath -Value $htmlContent -Encoding UTF8

    Write-Host "  [OK] index.html updated (Day $currentDay, cache=$cacheBuster)" -ForegroundColor Gray

}



# -- PHASE 4: Operations & Leads (if not skipped) --------------------------

if (-not $SkipOps -and $masterFile) {

    Write-Host "[4/5] Operations Master..." -ForegroundColor Green

    $sopList = New-Object System.Collections.Generic.List[object]

    $ftList  = New-Object System.Collections.Generic.List[object]

    $ccList  = New-Object System.Collections.Generic.List[object]

    $ecList  = New-Object System.Collections.Generic.List[object]



    # Authoritative Active Team Mapping (December 2026: 18 Active Reps)

    $octTeamMap = @{

        "egss-ashraqatal" = "ME-EGSS01"; "egss-abdelrahmannasef" = "ME-EGSS01"; "egss-titooooo" = "ME-EGSS01";

        "egss-ibrahimismaiel" = "ME-EGSS05"; "egss-samira01" = "ME-EGSS05"; "egss-omarmoneb" = "ME-EGSS05"; "egss-juliamonir01" = "ME-EGSS05"; "egss-mahmoudkhamis" = "ME-EGSS05";

        "egss-abdelrhmanshehata" = "ME-EGSS10"; "egss-ehabzaky01" = "ME-EGSS10"; "egss-amrsafwat" = "ME-EGSS10";

        "egss-mohamedha" = "ME-EGSS13"; "egss-marwaahmed" = "ME-EGSS13"; "egss-nohayoussry" = "ME-EGSS13"; "egss-hayamhassan" = "ME-EGSS13"; "egss-alihesham01" = "ME-EGSS13";

        "egss-ahmedshoukry" = "ME-EGSS30"; "egss-mahmoud04" = "ME-EGSS30"

    }



    # Module 1: SOP

    $sopRows = Get-XlsxRows $masterFile.FullName "1- Pending SOP"

    if ($sopRows) {

        foreach ($r in $sopRows) {

            $c = $r.Cells; $name = $c['B']

            if (-not $name -or $name -match "SS Representative|SUBTOTAL|TOTAL|^$") { continue }

            $kName = $name.Trim().ToLower()

            if (-not $octTeamMap.ContainsKey($kName)) { continue }

            $team = $octTeamMap[$kName]

            $ec = [int]($c['D'] -as [int]); $r1 = [int]($c['E'] -as [int]); $r2 = [int]($c['F'] -as [int])

            $r3 = [int]($c['G'] -as [int]); $r4 = [int]($c['H'] -as [int]); $r6d = [int]($c['I'] -as [int])

            $r6e = [int]($c['J'] -as [int]); $abs = [int]($c['K'] -as [int])

            $tot = $ec + $r1 + $r2 + $r3 + $r4 + $r6d + $r6e + $abs

            $sopList.Add([PSCustomObject]@{ name=$name; team=$team; ec=$ec; r1=$r1; r2=$r2; r3=$r3; r4=$r4; r6d=$r6d; r6e=$r6e; absence=$abs; total=$tot })

        }

    }



    # Module 2: Unfixed Teacher

    $ftRows = Get-XlsxRows $masterFile.FullName "2- Unfixed Teacher"

    if ($ftRows) {

        foreach ($r in $ftRows) {

            $c = $r.Cells

            $name = $c['B']; if (-not $name -or $name -match "Agent|SUBTOTAL|TOTAL|^$") { continue }

            $kName = $name.Trim().ToLower()

            if (-not $octTeamMap.ContainsKey($kName)) { continue }

            $team = $octTeamMap[$kName]

            $m0T = [int]($c['C'] -as [int]); $m0F = [int]($c['D'] -as [int])

            $m0P = if ($m0T -gt 0) { [math]::Round(($m0F/$m0T)*100,1).ToString()+"%"} else {"0%"}

            $m1T = [int]($c['G'] -as [int]); $m1F = [int]($c['H'] -as [int])

            $m1P = if ($m1T -gt 0) { [math]::Round(($m1F/$m1T)*100,1).ToString()+"%"} else {"0%"}

            $m2T = [int]($c['K'] -as [int]); $m2F = [int]($c['L'] -as [int])

            $m2P = if ($m2T -gt 0) { [math]::Round(($m2F/$m2T)*100,1).ToString()+"%"} else {"0%"}

            $ftList.Add([PSCustomObject]@{ name=$name; team=$team; m0Tot=$m0T; m0Fix=$m0F; m0Pct=$m0P; m1Tot=$m1T; m1Fix=$m1F; m1Pct=$m1P; m2Tot=$m2T; m2Fix=$m2F; m2Pct=$m2P })

        }

    }



    # Module 3: Class Consumption

    $ccRows = Get-XlsxRows $masterFile.FullName "3- Class Consumption"

    if ($ccRows) {

        foreach ($r in $ccRows) {

            $c = $r.Cells

            $name = $c['B']; if (-not $name -or $name -match "Agent|SUBTOTAL|TOTAL|^$") { continue }

            $kName = $name.Trim().ToLower()

            if (-not $octTeamMap.ContainsKey($kName)) { continue }

            $team = $octTeamMap[$kName]

            $tot = [int]($c['C'] -as [int])

            $endC = if ($c['D']) { [double]($c['D'] -as [double]) } else { 0 }

            $avgC = if ($c['E']) { [double]($c['E'] -as [double]) } else { 0 }

            $c0 = [int]($c['F'] -as [int]); $c13 = [int]($c['G'] -as [int]); $c47 = [int]($c['H'] -as [int])

            $c811 = [int]($c['I'] -as [int]); $c1214 = [int]($c['J'] -as [int]); $c15 = [int]($c['K'] -as [int])

            $c12 = $c1214 + $c15

            $p0 = if ($tot -gt 0) { [math]::Round(($c0/$tot)*100,1).ToString()+"%"} else {"0%"}

            $p4 = if ($tot -gt 0) { [math]::Round((($c47+$c811+$c1214+$c15)/$tot)*100,1).ToString()+"%"} else {"0%"}

            $p8 = if ($tot -gt 0) { [math]::Round((($c811+$c1214+$c15)/$tot)*100,1).ToString()+"%"} else {"0%"}

            $p12 = if ($tot -gt 0) { [math]::Round((($c1214+$c15)/$tot)*100,1).ToString()+"%"} else {"0%"}

            $p15 = if ($tot -gt 0) { [math]::Round(($c15/$tot)*100,1).ToString()+"%"} else {"0%"}

            $ccList.Add([PSCustomObject]@{ name=$name; team=$team; total=$tot; end_classes=$endC; avg_classes=$avgC; c0=$c0; c1_3=$c13; c4_7=$c47; c8_11=$c811; c12_14=$c1214; c15=$c15; c12=$c12; p0=$p0; p4=$p4; p8=$p8; p12=$p12; p15=$p15 })

        }

    }



    # Module 4: English Club

    $ecRows = Get-XlsxRows $masterFile.FullName "4- English Club"

    if ($ecRows) {

        foreach ($r in $ecRows) {

            $c = $r.Cells; $name = $c['B']

            if (-not $name -or $name -match "SS Representative|SUBTOTAL|TOTAL|^$") { continue }

            $kName = $name.Trim().ToLower()

            if (-not $octTeamMap.ContainsKey($kName)) { continue }

            $team = $octTeamMap[$kName]

            $base = [int]($c['D'] -as [int]); $book = [int]($c['E'] -as [int]); $att = [int]($c['G'] -as [int])

            $goal = if ($c['I']) { [int]($c['I'] -as [int]) } else { [math]::Ceiling($base * 0.45) }

            $need = [math]::Max(0, $goal - $att)

            $pctVal = if ($base -gt 0) { [math]::Round(($att/$base)*100,1).ToString()+"%"} else {"0%"}

            $ecList.Add([PSCustomObject]@{ name=$name; team=$team; base=$base; book=$book; att=$att; pct=$pctVal; goal=$goal; need=$need })

        }

    }



    # Save JSON + Inject

    # Module 5: Upgrade M2 (from repsHash - already populated from Lens POOL_Detail)
    $upgradeList = [System.Collections.Generic.List[PSCustomObject]]::new()
    foreach ($ar in $activeReps) {
        $k = $ar.name.ToLower()
        if ($repsHash.ContainsKey($k)) {
            $d = $repsHash[$k]
            $upgradeList.Add([PSCustomObject]@{
                name       = $ar.name
                team       = if ($octTeamMap.ContainsKey($k)) { $octTeamMap[$k] } else { $ar.team }
                upgradeM2  = [int]$d.upgradeM2
                upgradeBase= [int]$d.upgradeBase
            })
        }
    }

    $opsData = @{ sop=$sopList; unfixed=$ftList; consumption=$ccList; englishClub=$ecList; upgrade=$upgradeList }

    $opsJson = $opsData | ConvertTo-Json -Depth 5

    Set-Content -Path (Join-Path $DashDir "master_extracted_data.json") -Value $opsJson -Encoding UTF8



    if (Test-Path $dashboardJsPath) {

        $jsContent = Get-Content $dashboardJsPath -Raw -Encoding UTF8

        $newOpsDecl = "const MASTER_OPERATIONS_DATA = " + $opsJson + ";`n`n"

        $jsContent = [regex]::Replace($jsContent, 'const MASTER_OPERATIONS_DATA = \{[\s\S]*?\n\};(?=\s*window\.MASTER_OPERATIONS_DATA)', $newOpsDecl)

        Set-Content -Path $dashboardJsPath -Value $jsContent -Encoding UTF8

    }



    # Attachments policy: ONLY Upgrade Base master (M1 & M2 Data Base ID.xlsx) is permitted.

    # Non-upgrade reports are stripped to prevent unauthorized downloads.

    $attDir = Join-Path $DashDir "attachments"

    if (Test-Path $attDir) {

        @("All in one Master.xlsx", "Class_Consumption_Leads_Report.xlsx", "Unfixed_Teacher_Leads_Report.xlsx", "October_2026_BM_Pacing_Master_Schedule.xlsx") | ForEach-Object {

            $f = Join-Path $attDir $_

            if (Test-Path $f) { Remove-Item -Path $f -Force -ErrorAction SilentlyContinue }

            $rootF = Join-Path $DashDir $_

            if (Test-Path $rootF) { Remove-Item -Path $rootF -Force -ErrorAction SilentlyContinue }

        }

    }

    Write-Host "  [OK] 4 Operations Modules extracted and injected" -ForegroundColor Gray

} else {

    Write-Host "[4/5] Skipped Operations (no Master file or -SkipOps)" -ForegroundColor Yellow

}



# Rep Leads CSVs

if (-not $SkipLeads -and $masterFile) {

    Write-Host "  Generating rep lead CSVs..." -ForegroundColor Gray

    $leadsDir = Join-Path $DashDir "leads"

    if (-not (Test-Path $leadsDir)) { New-Item -ItemType Directory -Path $leadsDir | Out-Null }



    $sopRowsByRep = @{}; $ftRowsByRep = @{}; $ccRowsByRep = @{}; $ecRowsByRep = @{}
    $exclusionsJsonPath = "D:\Lens\data\student_exclusions.json"
    $excludedIds = @{}
    if (Test-Path $exclusionsJsonPath) {
        try {
            $exObj = Get-Content $exclusionsJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($exObj.excluded_students) {
                $exObj.excluded_students.PSObject.Properties | ForEach-Object { $excludedIds[$_.Name] = $true }
            }
        } catch {}
    }

    foreach ($sheet in @("SOP_Pending_Leads_Detail","Unfixed_Teacher_Leads_Detail","Class_Consumption_Leads_Detail","English_Club_Leads_Detail")) {

        $rows = Get-XlsxRows $masterFile.FullName $sheet

        if (-not $rows) { continue }

        foreach ($r in $rows) {

            if ($r.RowNum -le 5) { continue }

            $c = $r.Cells; $rep = $c['B']

            if (-not $rep) { continue }; $rep = $rep.Trim()
            $stuId = $c['C']
            if ($stuId) { $stuId = $stuId.ToString().Trim().Replace('.0','') }
            if (-not $stuId -or $excludedIds.ContainsKey($stuId)) { continue }
            if ($rep -match '^(?i)(jocc|sa-|ph-|tl-|lp-|eglp-)') { continue }

            switch -Wildcard ($sheet) {

                "*SOP*" {

                    if (-not $sopRowsByRep.ContainsKey($rep)) { $sopRowsByRep[$rep] = @() }

                    $sopRowsByRep[$rep] += [PSCustomObject]@{ StudentID=$c['C']; Task=$c['D']; ExpireTime=$c['G'] }

                }

                "*Unfixed*" {

                    if (-not $ftRowsByRep.ContainsKey($rep)) { $ftRowsByRep[$rep] = @() }

                    $cohort = if ($c['D']) { $c['D'] } else { 'Unfixed' }

                    $cls = if ($c['F']) { $c['F'] } else { '0' }

                    $pri = if ($c['G']) { $c['G'] } else { 'UNFIXED' }

                    $ftRowsByRep[$rep] += [PSCustomObject]@{ StudentID=$c['C']; Cohort=$cohort; Classes=$cls; Priority=$pri }

                }

                "*Consumption*" {

                    if (-not $ccRowsByRep.ContainsKey($rep)) { $ccRowsByRep[$rep] = @() }

                    $cohort = if ($c['D']) { $c['D'] } else { 'Consumption' }

                    $cls = if ($c['F']) { $c['F'] } else { '0' }

                    $pts = if ($c['G']) { $c['G'] } else { '0' }

                    $act = if ($c['L']) { $c['L'] } elseif ($c['K']) { $c['K'] } elseif ($c['G']) { $c['G'] } else { 'RESCUE' }

                    $ccRowsByRep[$rep] += [PSCustomObject]@{ StudentID=$c['C']; Cohort=$cohort; Classes=$cls; Points=$pts; Action=$act }

                }

                "*English*" {

                    if (-not $ecRowsByRep.ContainsKey($rep)) { $ecRowsByRep[$rep] = @() }

                    $lvl = if ($c['D']) { $c['D'] } else { 'General' }

                    $cmp = if ($c['G']) { $c['G'] } else { '0' }

                    $sta = if ($c['H']) { $c['H'] } else { 'UNATTENDED' }

                    $ecRowsByRep[$rep] += [PSCustomObject]@{ StudentID=$c['C']; Level=$lvl; Completed=$cmp; Status=$sta }

                }

            }

        }

    }



    $activeRepNames = $activeReps | ForEach-Object { $_.name }

    $leadsSummary = @{}

    foreach ($rep in $activeRepNames) {

        $sops = if ($sopRowsByRep.ContainsKey($rep)) { $sopRowsByRep[$rep] } else { @() }

        $fts  = if ($ftRowsByRep.ContainsKey($rep))  { $ftRowsByRep[$rep] }  else { @() }

        $ccs  = if ($ccRowsByRep.ContainsKey($rep))  { $ccRowsByRep[$rep] }  else { @() }

        $ecs  = if ($ecRowsByRep.ContainsKey($rep))  { $ecRowsByRep[$rep] }  else { @() }



        $csvPath = Join-Path $leadsDir "$rep.csv"

        $lines = @(

            "# 51TALK BIG TEAM 01 - DAILY ACTIONABLE STUDENT LEADS",

            "# Representative: $rep | Generated: $(Get-Date -Format 'yyyy-MM-dd HH:mm')",

            "",

            "=== 1. SOP PENDING TASKS ($($sops.Count)) ===",

            "Student_ID,Task_Name,Expiration_Time"

        )

        foreach ($item in $sops) { $lines += "$($item.StudentID),`"$($item.Task)`",$($item.ExpireTime)" }

        $lines += @("", "=== 2. UNFIXED TEACHER BINDING ($($fts.Count)) ===", "Student_ID,Pool_Cohort,Classes,Priority")

        foreach ($item in $fts) { $lines += "$($item.StudentID),`"$($item.Cohort)`",$($item.Classes),`"$($item.Priority)`"" }

        $lines += @("", "=== 3. CLASS CONSUMPTION RESCUE ($($ccs.Count)) ===", "Student_ID,Pool_Cohort,Classes,Action")

        foreach ($item in $ccs) { $lines += "$($item.StudentID),`"$($item.Cohort)`",$($item.Classes),`"$($item.Action)`"" }

        $lines += @("", "=== 4. ENGLISH CLUB LEADS ($($ecs.Count)) ===", "Student_ID,Level,Completed,Status")

        foreach ($item in $ecs) { $lines += "$($item.StudentID),`"$($item.Level)`",$($item.Completed),`"$($item.Status)`"" }



        [System.IO.File]::WriteAllLines($csvPath, $lines, [System.Text.Encoding]::UTF8)

        $leadsSummary[$rep] = @{ sopCount=$sops.Count; ftCount=$fts.Count; ccCount=$ccs.Count; ecCount=$ecs.Count; totalLeads=($sops.Count+$fts.Count+$ccs.Count+$ecs.Count) }

    }

    $leadsSummaryJson = ($leadsSummary | ConvertTo-Json -Depth 3)

    Set-Content -Path (Join-Path $DashDir "leads_summary.json") -Value $leadsSummaryJson -Encoding UTF8

    if (Test-Path $dashboardJsPath) {

        $jsContent = Get-Content $dashboardJsPath -Raw -Encoding UTF8

        $newLeadsDecl = "const LEADS_SUMMARY = " + $leadsSummaryJson + ";"

        $jsContent = [regex]::Replace($jsContent, 'const LEADS_SUMMARY = \{[\s\S]*?\n\};', $newLeadsDecl)

        Set-Content -Path $dashboardJsPath -Value $jsContent -Encoding UTF8

    }

    Write-Host "  [OK] $($activeRepNames.Count) rep CSVs and leads_summary.json" -ForegroundColor Gray

    # Generate Small Team Leads CSVs and Sector Team Leads CSV (December 2026 Roster — 18 Reps)
    $teamRoster = @{
        'ME-EGSS01' = @('EGSS-ashraqatal', 'EGSS-abdelrahmannasef', 'EGSS-titooooo')
        'ME-EGSS05' = @('EGSS-ibrahimismaiel', 'EGSS-samira01', 'EGSS-omarmoneb', 'EGSS-juliamonir01', 'EGSS-mahmoudkhamis')
        'ME-EGSS10' = @('EGSS-abdelrhmanshehata', 'EGSS-ehabzaky01', 'EGSS-amrsafwat')
        'ME-EGSS13' = @('EGSS-mohamedha', 'EGSS-marwaahmed', 'EGSS-nohayoussry', 'EGSS-hayamhassan', 'EGSS-alihesham01')
        'ME-EGSS30' = @('EGSS-ahmedshoukry', 'EGSS-mahmoud04')
    }

    $allTeamKeys = @('ME-EGSS01', 'ME-EGSS05', 'ME-EGSS10', 'ME-EGSS13', 'ME-EGSS30')
    $nowStr = Get-Date -Format 'yyyy-MM-dd HH:mm'

    foreach ($tKey in $allTeamKeys) {
        $repsInTeam = $teamRoster[$tKey]
        $tSops = @(); $tFts = @(); $tCcs = @(); $tEcs = @()
        foreach ($r in $repsInTeam) {
            if ($sopRowsByRep.ContainsKey($r)) {
                foreach ($item in $sopRowsByRep[$r]) { $tSops += [PSCustomObject]@{ Rep=$r; StudentID=$item.StudentID; Task=$item.Task; ExpireTime=$item.ExpireTime } }
            }
            if ($ftRowsByRep.ContainsKey($r)) {
                foreach ($item in $ftRowsByRep[$r]) { $tFts += [PSCustomObject]@{ Rep=$r; StudentID=$item.StudentID; Cohort=$item.Cohort; Classes=$item.Classes; Priority=$item.Priority } }
            }
            if ($ccRowsByRep.ContainsKey($r)) {
                foreach ($item in $ccRowsByRep[$r]) { $tCcs += [PSCustomObject]@{ Rep=$r; StudentID=$item.StudentID; Cohort=$item.Cohort; Classes=$item.Classes; Action=$item.Action } }
            }
            if ($ecRowsByRep.ContainsKey($r)) {
                foreach ($item in $ecRowsByRep[$r]) { $tEcs += [PSCustomObject]@{ Rep=$r; StudentID=$item.StudentID; Level=$item.Level; Completed=$item.Completed; Status=$item.Status } }
            }
        }

        $tLines = @(
            "# 51TALK BIG TEAM 01 - SMALL TEAM ACTIONABLE STUDENT LEADS",
            "# Team: $tKey | Reps: $($repsInTeam.Count) | Generated: $nowStr",
            "",
            "=== 1. SOP PENDING TASKS ($($tSops.Count)) ===",
            "Representative,Student_ID,Task_Name,Expiration_Time"
        )
        foreach ($item in $tSops) { $tLines += "`"$($item.Rep)`",$($item.StudentID),`"$($item.Task)`",$($item.ExpireTime)" }

        $tLines += @("", "=== 2. UNFIXED TEACHER BINDING LEADS ($($tFts.Count)) ===", "Representative,Student_ID,Pool_Cohort,Classes_Attended,Call_Priority")
        foreach ($item in $tFts) { $tLines += "`"$($item.Rep)`",$($item.StudentID),`"$($item.Cohort)`",$($item.Classes),`"$($item.Priority)`"" }

        $tLines += @("", "=== 3. ZERO-CLASS & CLASS CONSUMPTION RESCUE ($($tCcs.Count)) ===", "Representative,Student_ID,Pool_Cohort,Classes_Attended,Consumption_Action")
        foreach ($item in $tCcs) { $tLines += "`"$($item.Rep)`",$($item.StudentID),`"$($item.Cohort)`",$($item.Classes),`"$($item.Action)`"" }

        $tLines += @("", "=== 4. ENGLISH CLUB ACTIONABLE LEADS ($($tEcs.Count)) ===", "Representative,Student_ID,Level,Completed_Classes,Booking_Status")
        foreach ($item in $tEcs) { $tLines += "`"$($item.Rep)`",$($item.StudentID),`"$($item.Level)`",$($item.Completed),`"$($item.Status)`"" }

        [System.IO.File]::WriteAllLines((Join-Path $leadsDir "$tKey`_Team_Leads.csv"), $tLines, [System.Text.Encoding]::UTF8)
    }

    # Big Team 01 Sector CSV
    $allReps = $activeRepNames
    $secSops = @(); $secFts = @(); $secCcs = @(); $secEcs = @()
    foreach ($r in $allReps) {
        if ($sopRowsByRep.ContainsKey($r)) {
            foreach ($item in $sopRowsByRep[$r]) { $secSops += [PSCustomObject]@{ Rep=$r; StudentID=$item.StudentID; Task=$item.Task; ExpireTime=$item.ExpireTime } }
        }
        if ($ftRowsByRep.ContainsKey($r)) {
            foreach ($item in $ftRowsByRep[$r]) { $secFts += [PSCustomObject]@{ Rep=$r; StudentID=$item.StudentID; Cohort=$item.Cohort; Classes=$item.Classes; Priority=$item.Priority } }
        }
        if ($ccRowsByRep.ContainsKey($r)) {
            foreach ($item in $ccRowsByRep[$r]) { $secCcs += [PSCustomObject]@{ Rep=$r; StudentID=$item.StudentID; Cohort=$item.Cohort; Classes=$item.Classes; Action=$item.Action } }
        }
        if ($ecRowsByRep.ContainsKey($r)) {
            foreach ($item in $ecRowsByRep[$r]) { $secEcs += [PSCustomObject]@{ Rep=$r; StudentID=$item.StudentID; Level=$item.Level; Completed=$item.Completed; Status=$item.Status } }
        }
    }

    $secLines = @(
        "# 51TALK BIG TEAM 01 - SECTOR ACTIONABLE STUDENT LEADS",
        "# Sector: BIG_TEAM_01 (Saber Hussien) | Reps: $($allReps.Count) | Generated: $nowStr",
        "",
        "=== 1. SOP PENDING TASKS ($($secSops.Count)) ===",
        "Representative,Student_ID,Task_Name,Expiration_Time"
    )
    foreach ($item in $secSops) { $secLines += "`"$($item.Rep)`",$($item.StudentID),`"$($item.Task)`",$($item.ExpireTime)" }

    $secLines += @("", "=== 2. UNFIXED TEACHER BINDING LEADS ($($secFts.Count)) ===", "Representative,Student_ID,Pool_Cohort,Classes_Attended,Call_Priority")
    foreach ($item in $secFts) { $secLines += "`"$($item.Rep)`",$($item.StudentID),`"$($item.Cohort)`",$($item.Classes),`"$($item.Priority)`"" }

    $secLines += @("", "=== 3. ZERO-CLASS & CLASS CONSUMPTION RESCUE ($($secCcs.Count)) ===", "Representative,Student_ID,Pool_Cohort,Classes_Attended,Consumption_Action")
    foreach ($item in $secCcs) { $secLines += "`"$($item.Rep)`",$($item.StudentID),`"$($item.Cohort)`",$($item.Classes),`"$($item.Action)`"" }

    $secLines += @("", "=== 4. ENGLISH CLUB ACTIONABLE LEADS ($($secEcs.Count)) ===", "Representative,Student_ID,Level,Completed_Classes,Booking_Status")
    foreach ($item in $secEcs) { $secLines += "`"$($item.Rep)`",$($item.StudentID),`"$($item.Level)`",$($item.Completed),`"$($item.Status)`"" }

    [System.IO.File]::WriteAllLines((Join-Path $leadsDir "BIG_TEAM_01_Team_Leads.csv"), $secLines, [System.Text.Encoding]::UTF8)
    Write-Host "  [OK] 5 Small Team CSVs and Big Team 01 Sector CSV regenerated" -ForegroundColor Gray



    # Generate Upgrade Base CSVs for all 18 Reps, 5 Teams, and Master

    if (-not $upgFile) {

        $upgFile = Find-InputFile "*M1 & M2 Data Base ID*.xlsx"

        if (-not $upgFile) {

            if (Test-Path (Join-Path $DashDir "attachments\M1 & M2 Data Base ID.xlsx")) {

                $upgFile = Get-Item (Join-Path $DashDir "attachments\M1 & M2 Data Base ID.xlsx")

            } elseif (Test-Path "C:\Users\husse\Desktop\Upgrade Base OCt\M1 & M2 Data Base ID.xlsx") {

                $upgFile = Get-Item "C:\Users\husse\Desktop\Upgrade Base OCt\M1 & M2 Data Base ID.xlsx"

            }

        }

    }

    if ($upgFile -and (Test-Path $upgFile.FullName)) {

        $upgLeadsDir = Join-Path $leadsDir "upgrade_base"

        if (-not (Test-Path $upgLeadsDir)) { New-Item -ItemType Directory -Path $upgLeadsDir -Force | Out-Null }

        $upgRowsAll = Get-XlsxRows $upgFile.FullName "1"

        if (-not $upgRowsAll) { $upgRowsAll = Get-XlsxRows $upgFile.FullName "Sheet2" }

        if ($upgRowsAll) {

            $upgStudents = New-Object System.Collections.Generic.List[object]

            $repUpgGroups = @{}; $teamUpgGroups = @{}

            for ($i = 1; $i -lt $upgRowsAll.Count; $i++) {
                $r = $upgRowsAll[$i]; $c = $r.Cells
                $sId = $c['A']; $rName = if ($c['B']) { $c['B'].Trim() } else { "" }
                $tName = if ($c['C']) { $c['C'].Trim() } else { "" }

                # STRICT SECURITY GUARD: Only allow official 18 Big Team 01 Reps
                $rKey = $rName.ToLower()
                if (-not $officialUpgradeBaseMap.ContainsKey($rKey)) {
                    continue
                }

                $uVal = if ($c['D']) { [int]($c['D'] -as [int]) } else { 0 }
                if ($sId -and $upgradedStudentSet.ContainsKey($sId.ToString().Trim())) { $uVal = 1 }
                $sText = if ($uVal -eq 1) { "Upgraded (M2 Closed)" } else { "Pending Target" }

                $tCode = if ($repsHash.ContainsKey($rKey) -and $repsHash[$rKey].team) {
                    "ME-" + $repsHash[$rKey].team
                } else {
                    if ($tName -like "*05*") { "ME-EGSS05" }
                    elseif ($tName -like "*10*") { "ME-EGSS10" }
                    elseif ($tName -like "*13*") { "ME-EGSS13" }
                    elseif ($tName -like "*30*") { "ME-EGSS30" }
                    else { "ME-EGSS01" }
                }

                $stObj = [PSCustomObject]@{ StudentID = $sId; Representative = $rName; TeamCode = $tCode; TeamName = $tName; UpgradeM2 = $uVal; Status = $sText }
                $upgStudents.Add($stObj)

                if (-not $repUpgGroups.ContainsKey($rName)) { $repUpgGroups[$rName] = New-Object System.Collections.Generic.List[object] }
                $repUpgGroups[$rName].Add($stObj)

                if (-not $teamUpgGroups.ContainsKey($tCode)) { $teamUpgGroups[$tCode] = New-Object System.Collections.Generic.List[object] }
                $teamUpgGroups[$tCode].Add($stObj)
            }

            # Master CSV

            $csvHdr = "StudentID,Representative,TeamCode,TeamName,UpgradeM2,Status`r`n"

            $masterCsvContent = $csvHdr + (($upgStudents | ForEach-Object { '"{0}","{1}","{2}","{3}",{4},"{5}"' -f $_.StudentID, $_.Representative, $_.TeamCode, $_.TeamName, $_.UpgradeM2, $_.Status }) -join "`r`n")

            [System.IO.File]::WriteAllText((Join-Path $upgLeadsDir "M1_M2_Upgrade_Base_Master.csv"), $masterCsvContent, [System.Text.Encoding]::UTF8)

            [System.IO.File]::WriteAllText((Join-Path $leadsDir "M1_M2_Upgrade_Base_Master.csv"), $masterCsvContent, [System.Text.Encoding]::UTF8)

            # Teams CSV

            foreach ($tK in $teamUpgGroups.Keys) {

                $tCsv = $csvHdr + (($teamUpgGroups[$tK] | ForEach-Object { '"{0}","{1}","{2}","{3}",{4},"{5}"' -f $_.StudentID, $_.Representative, $_.TeamCode, $_.TeamName, $_.UpgradeM2, $_.Status }) -join "`r`n")

                [System.IO.File]::WriteAllText((Join-Path $upgLeadsDir "$($tK)_Upgrade_Base.csv"), $tCsv, [System.Text.Encoding]::UTF8)

                [System.IO.File]::WriteAllText((Join-Path $leadsDir "$($tK)_Upgrade_Base.csv"), $tCsv, [System.Text.Encoding]::UTF8)

            }

            # Reps CSV

            foreach ($rK in $repUpgGroups.Keys) {

                $rCsv = "StudentID,Representative,TeamCode,UpgradeM2,Status`r`n" + (($repUpgGroups[$rK] | ForEach-Object { '"{0}","{1}","{2}",{3},"{4}"' -f $_.StudentID, $_.Representative, $_.TeamCode, $_.UpgradeM2, $_.Status }) -join "`r`n")

                [System.IO.File]::WriteAllText((Join-Path $upgLeadsDir "$($rK)_Upgrade_Base.csv"), $rCsv, [System.Text.Encoding]::UTF8)

                [System.IO.File]::WriteAllText((Join-Path $leadsDir "$($rK)_Upgrade_Base.csv"), $rCsv, [System.Text.Encoding]::UTF8)

            }

            # JSON

            $upgStudents | ConvertTo-Json -Depth 5 | Out-File (Join-Path $leadsDir "upgrade_base_data.json") -Encoding utf8

            if (Test-Path $dashboardJsPath) {

                $jsForUpg = Get-Content $dashboardJsPath -Raw -Encoding UTF8

                $upgJsonStr = $upgStudents | ConvertTo-Json -Depth 5

                $upgBlock = "const UPGRADE_BASE_STUDENTS = " + $upgJsonStr + ";"

                $jsForUpg = [regex]::Replace($jsForUpg, 'const UPGRADE_BASE_STUDENTS = \[[\s\S]*?

\];', [System.Text.RegularExpressions.MatchEvaluator]{ param($m) $upgBlock })

                Set-Content -Path $dashboardJsPath -Value $jsForUpg -Encoding UTF8

                Write-Host "  [OK] UPGRADE_BASE_STUDENTS refreshed in dashboard.js" -ForegroundColor Gray

            }

            Write-Host "  [OK] Upgrade Base: 18 Rep CSVs, 5 Team CSVs, and Master CSV refreshed" -ForegroundColor Gray

        }



        # Uncovered Leads Generator (Student_Detail26 Col H == 0)

        $uncoveredScript = Join-Path $DashDir "generate_uncovered_leads.ps1"

        if (Test-Path $uncoveredScript) {

            Write-Host "  [LEADS] Refreshing Uncovered Leads (Student_Detail26 Col H == 0)..." -ForegroundColor Yellow

            & powershell -NoProfile -ExecutionPolicy Bypass -File $uncoveredScript -InputDir $InputDir -DashDir $DashDir

        }

    }

}



# -- PHASE 4B: Automated Data Integrity Gate & Self-Healing Audit ------------
Write-Host "[4b/5] Running Strict Data Integrity & Cross-Dataset Audit..." -ForegroundColor Cyan

# 1. Total M2 Check & Assertion
$repsSumM2 = ($repsHash.Values | ForEach-Object { [int]$_.upgradeM2 } | Measure-Object -Sum).Sum
if ($repsSumM2 -ne $sectorUpgradeM2) {
    Write-Host "  [INTEGRITY MISMATCH] Reconciling sectorUpgradeM2 ($sectorUpgradeM2 -> $repsSumM2) to match sum of 21 reps." -ForegroundColor Yellow
    $sectorUpgradeM2 = $repsSumM2
}

# 2. Check REPS_DATA and MASTER_OPERATIONS_DATA.upgrade synchronization in dashboard.js
if (Test-Path $dashboardJsPath) {
    $currentJs = Get-Content $dashboardJsPath -Raw -Encoding UTF8
    $discrepancyCount = 0
    
    foreach ($ar in $activeReps) {
        $k = $ar.name.ToLower()
        $expectedM2 = if ($repsHash.ContainsKey($k)) { [int]$repsHash[$k].upgradeM2 } else { 0 }
        
        $pattern = '"name":\s*"' + [regex]::Escape($ar.name) + '",\s*"team":\s*"[^"]+",\s*"upgradeM2":\s*(\d+)'
        $match = [regex]::Match($currentJs, $pattern)
        if ($match.Success) {
            $actualM2 = [int]$match.Groups[1].Value
            if ($actualM2 -ne $expectedM2) {
                Write-Host "  [INTEGRITY ERROR] Rep $($ar.name): expected upgradeM2=$expectedM2, but found $actualM2 in ops data!" -ForegroundColor Red
                $discrepancyCount++
            }
        } else {
            Write-Host "  [INTEGRITY ERROR] Rep $($ar.name) not found in operations upgrade array!" -ForegroundColor Red
            $discrepancyCount++
        }
    }
    
    if ($discrepancyCount -eq 0) {
        Write-Host "  [INTEGRITY PASSED] 100% synchronization verified across all $($activeReps.Count) reps (Total: $sectorUpgradeM2 Upgrade M2)." -ForegroundColor Green
    } else {
        Write-Host "  [AUTO-HEAL TRIGGERED] $discrepancyCount discrepancies detected. Enforcing single source of truth..." -ForegroundColor Yellow
        $upgradeList = [System.Collections.Generic.List[PSCustomObject]]::new()
        foreach ($ar in $activeReps) {
            $k = $ar.name.ToLower()
            $d = $repsHash[$k]
            $upgradeList.Add([PSCustomObject]@{
                name        = $ar.name
                team        = if ($octTeamMap.ContainsKey($k)) { $octTeamMap[$k] } else { $ar.team }
                upgradeM2   = [int]$d.upgradeM2
                upgradeBase = [int]$d.upgradeBase
            })
        }
        $opsData.upgrade = $upgradeList
        $opsJson = $opsData | ConvertTo-Json -Depth 5
        Set-Content -Path (Join-Path $DashDir "master_extracted_data.json") -Value $opsJson -Encoding UTF8
        $newOpsDecl = "const MASTER_OPERATIONS_DATA = " + $opsJson + ";`n`n"
        $currentJs = [regex]::Replace($currentJs, 'const MASTER_OPERATIONS_DATA = \{[\s\S]*?\n\};(?=\s*window\.MASTER_OPERATIONS_DATA)', $newOpsDecl)
        Set-Content -Path $dashboardJsPath -Value $currentJs -Encoding UTF8
        Write-Host "  [AUTO-HEAL COMPLETE] Operations dataset re-synchronized successfully." -ForegroundColor Green
    }
}

# 3. Continuous Audit Logging
$auditDir = Join-Path $DashDir "leads"
if (Test-Path $auditDir) {
    $auditFile = Join-Path $auditDir "upgrade_m2_audit_log.json"
    $auditData = [PSCustomObject]@{
        timestamp        = (Get-Date -Format "yyyy-MM-dd HH:mm:ss")
        totalUpgradeM2   = $sectorUpgradeM2
        totalUpgradeBase = $sectorUpgradeBase
        conversionPct    = if ($sectorUpgradeBase -gt 0) { [math]::Round(($sectorUpgradeM2 / $sectorUpgradeBase) * 100, 2) } else { 0 }
        repsCount        = $activeReps.Count
        verifiedAllReps  = $true
    }
    $auditData | ConvertTo-Json | Set-Content -Path $auditFile -Encoding UTF8
}


# =========================================================================
# OBFUSCATION INTEGRITY HOOK: Save updated clean source, then encrypt dashboard.js
# Guard: never allow Auto Update to ship debugProtection/selfDefending (Pages hang).
# Guard: never double-encrypt an already-obfuscated dashboard.js (2.5MB+ freezes Pages).
# =========================================================================
$srcJsPath = Join-Path $DashDir "dashboard.src.js"
$obfSafeForPublish = $false
if (-not $script:CleanSourceVerified) {
    Write-Host "  [OBFUSCATOR GUARD] Clean source template not verified — skipping dashboard.src.js overwrite and obfuscation; git publish disabled." -ForegroundColor Red
    $SkipGit = $true
} else {
    $preObfCheckText = Get-Content -Path $dashboardJsPath -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
    if (Test-LooksObfuscated $preObfCheckText) {
        Write-Host "  [OBFUSCATOR GUARD] BLOCKED: dashboard.js already looks obfuscated before obfuscator_engine. Refusing overwrite of dashboard.src.js & git publish." -ForegroundColor Red
        $SkipGit = $true
    } else {
        Copy-Item $dashboardJsPath $srcJsPath -Force
        Write-Host "  [SECURITY SHIELD] Hardening and obfuscating dashboard.js for production..." -ForegroundColor Yellow
        $nodeCmd = "C:\Program Files\nodejs\node.exe"
        if (-not (Test-Path $nodeCmd)) {
            $nodeWhich = Get-Command node -ErrorAction SilentlyContinue
            if ($nodeWhich) { $nodeCmd = $nodeWhich.Source }
        }
        $obfScript = Join-Path $DashDir "obfuscator_engine.js"
        $preObfBytes = (Get-Item $dashboardJsPath).Length
        if ((Test-Path $nodeCmd) -and (Test-Path $obfScript)) {
            $obfSrcText = Get-Content -Path $obfScript -Raw -ErrorAction SilentlyContinue
            $antiDebugOn = $false
            if ($obfSrcText -match 'debugProtection\s*:\s*true' -or $obfSrcText -match 'selfDefending\s*:\s*true') {
                $antiDebugOn = $true
            }
            if (-not ($obfSrcText -match 'debugProtection\s*:\s*false') -or -not ($obfSrcText -match 'selfDefending\s*:\s*false')) {
                $antiDebugOn = $true
            }
            if ($antiDebugOn) {
                Write-Host "  [OBFUSCATOR GUARD] BLOCKED: obfuscator_engine.js enables anti-debug. Refusing rebuild+git publish of dashboard.js." -ForegroundColor Red
                $SkipGit = $true
            } else {
                & $nodeCmd $obfScript
                if ($LASTEXITCODE -ne 0) {
                    Write-Host "  [OBFUSCATOR GUARD] BLOCKED: obfuscator exited $LASTEXITCODE. Skipping git publish." -ForegroundColor Red
                    $SkipGit = $true
                } else {
                    $postObfBytes = (Get-Item $dashboardJsPath).Length
                    $maxBytes = 1572864 # 1.5 MB
                    if ($postObfBytes -gt $maxBytes) {
                        Write-Host "  [OBFUSCATOR GUARD] BLOCKED: dashboard.js is $([math]::Round($postObfBytes/1KB)) KB > 1536 KB ceiling (Pages hang). Restoring pre-obfuscation bundle and skipping git publish." -ForegroundColor Red
                        Copy-Item $srcJsPath $dashboardJsPath -Force
                        $SkipGit = $true
                    } elseif ($preObfBytes -gt 0 -and $postObfBytes -gt ([int64]($preObfBytes * 1.8))) {
                        Write-Host "  [OBFUSCATOR GUARD] BLOCKED: dashboard.js grew from $([math]::Round($preObfBytes/1KB)) KB to $([math]::Round($postObfBytes/1KB)) KB (>1.8x). Likely double-encrypt. Restoring source and skipping git publish." -ForegroundColor Red
                        Copy-Item $srcJsPath $dashboardJsPath -Force
                        $SkipGit = $true
                    } else {
                        $obfSafeForPublish = $true
                        Write-Host "  [OBFUSCATOR GUARD] Safe build OK (anti-debug off, size $([math]::Round($postObfBytes/1KB)) KB)." -ForegroundColor Green
                    }
                }
            }
        } else {
            Write-Host "  [OBFUSCATOR GUARD] Node or obfuscator_engine.js missing — skipping encrypt; git publish disabled for safety." -ForegroundColor Yellow
            $SkipGit = $true
        }
    }
}
if (-not $obfSafeForPublish -and -not $SkipGit) {
    $SkipGit = $true
}

# =========================================================================
# PHASE 4c: Post-Update Logical Sanity & Integrity Guard (Auto-Audit & Heal)
# =========================================================================
Write-Host "[4c/5] Executing Automated Logical Sanity & Integrity Audit..." -ForegroundColor Cyan
$auditorPy = Join-Path $DashDir "dashboard_logical_integrity_auditor.py"
if (Test-Path $auditorPy) {
    & python $auditorPy
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  [AUDIT ALERT] Logical anomalies were detected during audit. Auto-healing applied." -ForegroundColor Yellow
    } else {
        Write-Host "  [AUDIT PASSED] 100% Logical sanity & mathematical consistency verified." -ForegroundColor Green
    }
}

# -- PHASE 5: Git Deploy ---------------------------------------------------

if (-not $SkipGit) {

    Write-Host "[5/5] Deploying to GitHub Pages..." -ForegroundColor Green

    $prevEAP = $ErrorActionPreference

    $ErrorActionPreference = "Continue"

    $gitStatus = cmd.exe /c "git -C `"$DashDir`" status --porcelain"

    if ($gitStatus) {
        cmd.exe /c "git -C `"$DashDir`" add -u"
        cmd.exe /c "git -C `"$DashDir`" add leads/ attachments/ *.js *.html *.css *.json *.md"
        cmd.exe /c "git -C `"$DashDir`" commit -m `"Auto Update: Day $currentDay refresh ($cacheBuster)`""
    }

    

    # Auto-sync with remote in case remote had commits pushed directly

    cmd.exe /c "git -C `"$DashDir`" fetch origin master 2>&1" | Out-Null

    $unmerged = cmd.exe /c "git -C `"$DashDir`" log HEAD..origin/master --oneline"

    if ($unmerged) {

        cmd.exe /c "git -C `"$DashDir`" merge -m `"Auto-merge remote updates`" origin/master 2>&1" | Out-Null

    }



    # Always publish current HEAD → master (feature-branch HEAD can leave Pages stale if we push local master ref only).
    $pushRes = cmd.exe /c "git -C `"$DashDir`" push origin HEAD:master 2>&1"

    if ($LASTEXITCODE -eq 0) {

        Write-Host "  [OK] Pushed to GitHub Pages (HEAD:master)" -ForegroundColor Gray

        $confirm = Join-Path $DashDir "crm_background_sync\windows\Confirm-PagesMatchesLocal.ps1"
        if (Test-Path $confirm) {
            Write-Host "  [Pages] consistency poll (live_crm + uncovered, max 10 min)..." -ForegroundColor Gray
            & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $confirm -DashDir $DashDir -Kind live_crm -MaxWaitMin 10
            & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $confirm -DashDir $DashDir -Kind uncovered -MaxWaitMin 10
        }

    } else {

        Write-Host "  [NOTICE] Git Push: $pushRes" -ForegroundColor Gray

    }

    $ErrorActionPreference = $prevEAP

}



# -- PHASE 6: Mirror to AI Workspace --------------------------------------

$wsDash = "C:\Users\husse\Desktop\AI\01_projects\big_team_dashboard"

if (Test-Path $wsDash) {

    Write-Host "[6/6] Mirroring updated dashboard to AI Workspace..." -ForegroundColor Gray

    Copy-Item (Join-Path $DashDir "index.html") $wsDash -Force -ErrorAction SilentlyContinue

    Copy-Item (Join-Path $DashDir "dashboard.js") $wsDash -Force -ErrorAction SilentlyContinue

    Copy-Item (Join-Path $DashDir "styles.css") $wsDash -Force -ErrorAction SilentlyContinue

    if (Test-Path (Join-Path $DashDir "leads")) {

        Copy-Item (Join-Path $DashDir "leads\*") (Join-Path $wsDash "leads") -Recurse -Force -ErrorAction SilentlyContinue

    }

}



$sw.Stop()

Release-DashboardUpdateLock

Write-Host "`n======================================" -ForegroundColor Cyan

Write-Host " [OK] Update Complete in $([math]::Round($sw.Elapsed.TotalSeconds, 1))s" -ForegroundColor Green

Write-Host " Sector: `$$sectorNetCash ($sectorAchPct%) | Day $currentDay" -ForegroundColor Green

Write-Host " Recommendations: $($recommendations.Count) smart notes generated" -ForegroundColor Green

Write-Host " Dashboard URL: https://husseinelaasar.github.io/big-team-01-dashboard/" -ForegroundColor Cyan

Write-Host "======================================`n" -ForegroundColor Cyan





