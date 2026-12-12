# Save one end-of-day per-rep snapshot (cash, classes, schedule fix, English Club).
# Writes under crm_background_sync/state/daily_history/ (gitignored) — does not bloat the repo.
# Idempotent per calendar day: overwrites YYYY-MM-DD.json for today.
#
# Usage:
#   .\Save-DailyRepSnapshot.ps1
#   .\Save-DailyRepSnapshot.ps1 -DashboardRoot "D:\Lens\Dashboard" -Force

param(
  [string]$DashboardRoot = "D:\Lens\Dashboard",
  [switch]$Force
)

$ErrorActionPreference = "Stop"
$livePath = Join-Path $DashboardRoot "live_crm_data.js"
$histDir = Join-Path $DashboardRoot "crm_background_sync\state\daily_history"
New-Item -ItemType Directory -Force -Path $histDir | Out-Null

if (-not (Test-Path $livePath)) { throw "Missing $livePath" }

$nodeScript = @'
const fs = require("fs");
const livePath = process.argv[2];
const outPath = process.argv[3];
const raw = fs.readFileSync(livePath, "utf8");
const json = JSON.parse(raw.replace(/^window\.__LIVE_CRM_DATA__\s*=\s*/, "").replace(/;?\s*$/, ""));
const meta = json.meta || {};
const reps = Array.isArray(json.reps) ? json.reps : [];
const ops = json.operations || {};
const byName = (arr) => {
  const m = {};
  for (const row of arr || []) {
    if (row && row.name) m[String(row.name).toLowerCase()] = row;
  }
  return m;
};
const cons = byName(ops.consumption);
const unfixed = byName(ops.unfixed);
const ec = byName(ops.englishClub);

const rows = reps.map((r) => {
  const key = String(r.name || r.opName || "").toLowerCase();
  const c = cons[key] || {};
  const u = unfixed[key] || {};
  const e = ec[key] || {};
  const total = Number(c.total) || 0;
  const c0 = Number(c.c0) || 0;
  const activeRate = total > 0 ? +(((total - c0) / total) * 100).toFixed(2) : null;
  const ge8 = total > 0
    ? +((((Number(c.c8_11) || 0) + (Number(c.c12_14) || 0) + (Number(c.c15) || 0) + (Number(c.c12) || 0)) / total) * 100).toFixed(2)
    : null;
  return {
    name: r.name || r.opName || "",
    team: r.team || r.teamFull || "",
    empId: r.empId || "",
    cash: r.cash ?? null,
    target: r.target ?? r.exactTarget ?? null,
    contracts: r.contracts ?? null,
    todayCash: r.todayCash ?? null,
    todayContracts: r.todayContracts ?? null,
    classes: {
      total,
      end_classes: c.end_classes ?? null,
      avg_classes: c.avg_classes ?? null,
      activeRatePct: activeRate,
      ge8Pct: ge8,
      p8: c.p8 ?? null
    },
    scheduleFix: {
      valid: u.valid ?? null,
      fixed: u.fixed ?? null,
      unfixed: u.unfixed ?? null,
      overallFixPct: u.pct ?? null,
      m0Pct: u.m0Pct ?? null,
      m1Pct: u.m1Pct ?? null,
      m2Pct: u.m2Pct ?? null
    },
    englishClub: {
      base: e.base ?? null,
      att: e.att ?? null,
      goal: e.goal ?? null,
      pct: e.pct ?? null,
      coveragePct: e.coveragePct ?? null,
      attendancePct: e.attendancePct ?? null
    }
  };
});

const ymd = (meta.ymd || new Date().toISOString().slice(0, 10));
const payload = {
  ymd,
  capturedAt: new Date().toISOString(),
  generatedAt: meta.generatedAt || null,
  source: "live_crm_data.js",
  totals: {
    cash: json.kpis?.totalCash ?? json.meta?.totalCash ?? null,
    contracts: json.kpis?.totalContracts ?? null,
    repCount: rows.length
  },
  reps: rows
};
fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), "utf8");
process.stdout.write(`OK ${ymd} reps=${rows.length} -> ${outPath}\n`);
'@

$tmpJs = Join-Path $env:TEMP ("daily_rep_snapshot_" + [guid]::NewGuid().ToString("n") + ".js")
Set-Content -LiteralPath $tmpJs -Value $nodeScript -Encoding UTF8

try {
  $ymd = (Get-Date).ToString("yyyy-MM-dd")
  # Prefer meta.ymd from live file if present
  $head = Get-Content -LiteralPath $livePath -TotalCount 1 -Encoding UTF8
  if ($head -match '"ymd"\s*:\s*"(\d{4}-\d{2}-\d{2})"') { $ymd = $Matches[1] }

  $outPath = Join-Path $histDir "$ymd.json"
  if ((Test-Path $outPath) -and -not $Force) {
    Write-Host "Snapshot already exists for $ymd (use -Force to overwrite): $outPath"
  }

  node $tmpJs $livePath $outPath
  if ($LASTEXITCODE -ne 0) { throw "node snapshot failed exit=$LASTEXITCODE" }

  # Keep only last 45 day files to avoid local disk bloat (still gitignored)
  Get-ChildItem -LiteralPath $histDir -Filter "*.json" |
    Sort-Object Name -Descending |
    Select-Object -Skip 45 |
    ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force }
}
finally {
  Remove-Item -LiteralPath $tmpJs -Force -ErrorAction SilentlyContinue
}
