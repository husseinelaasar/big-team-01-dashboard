# CRM background sync

Unattended (no interactive Chrome) client for **proven** 51Talk mid-platform gateway APIs.

**Hard scope:** refresh the **live dashboard website** only. Do **not** send/share files with anyone (no third-party uploads, no emailing exports, no distributing data). Heartbeat and caches stay machine-local.

## What refreshes the site now vs Excel-only

| Website input | Source today |
| --- | --- |
| `crm_live_overlay.js` / `crm_live_status.js` (sync strip + calculator enrichment) | **CRM API + QuickBI ticket gate** via `npm run refresh-site` |
| Per-student orders / lifecycle / asset counts (sanitized, no mobile/name) | **CRM API** (watchlist) |
| QuickBI embed ticket **readiness** for known `works_id`s | **API** (`hasTicket` only — raw ticket never written) |
| Team KPIs, `REPS_DATA`, MTD, SOP matrix, Lens/EC Excel sheets, leads CSVs | **Still Excel / Master pipeline** (`51Talk_2Hourly_Master_Pipeline`) |
| **Near-realtime cash match** (`kpis.totalCash` **and** per-SS `reps`) | **Lens Expand-all → BI XHR JSON → DOM scrape** via `npm run cash-header:live` (Export xlsx opt-in `--try-export` only) → `cash-consistency` gate → publish. Headline-only split publishes are **rejected**. |
| Full QuickBI workbook row export | **Still Puppeteer exporter or IT AccessKey** |

**API truth check (2026-12-02):** proven igateway student endpoints do **not** return ME Lens `REVENUE CASH`. Near-realtime path reads the Lens header + Expand-all BI XHR JSON / DOM SS rows in Chrome (Export off by default). `--probe-only` writes `state/lens_cash_api_probe.json` + `state/lens_cash_network_ss_debug.json`.

Leave **`51Talk_Dashboard_Hourly_Update` disabled** while Master is the active KPI producer.

## Commands

```bash
cd crm_background_sync
cp .env.example .env
# fill CRM_BEARER_TOKEN + CRM_USER_ID locally (never paste into chat)
# optional: CRM_REFRESH_STUDENT_IDS=63735670  or watchlist.json

npm run healthcheck      # auth + probes only
npm run refresh-site     # write local website overlay
npm run refresh-site:dry # stub write without network
npm run expand-sim       # simulate Expand-all catalog + Lens cash fixture vs live_crm_data.js
npm run expand-sim:strict
npm run expand-plan      # DL-2 plan: all hierarchical tabs needing Expand-all
npm run expand-master:gate
npm run cash-consistency       # hard gate: sum(reps) must equal kpis.totalCash / Lens
npm run cash-headline:patch -- --cash=20280 --dry-run   # blocked unless --allow-split (diag only)
# On Master Windows only (logged-in automation profile):
# npm run expand-master:live
# npm run cash-header:live      # Expand-all + network JSON / DOM SS + gate + publish
# npm run cash-header:probe     # capture BI URLs + EGSS body parse debug
```

Expand-all catalog + fixtures: `fixtures/`. Report: `state/expand_all_simulation_report.json`.
Unattended live Expand-all runs on the **Master Windows** Puppeteer profile — not via chat screenshots.

### DL-2 Master Expand-all publish (Windows)

1. Profile: `D:\Lens\automation_chrome_profile` logged into `lp.51talkjr.com`
2. Plan: `npm run expand-plan`
3. Live: `windows\Run-ExpandAllMasterPublish.ps1` (Expand-all all catalog tabs → `crm_auto_exporter.js` → `update_dashboard.ps1` → expand-sim gate)
4. Register: `windows\Register-ExpandAllMasterTask.ps1` → task `51Talk_ExpandAll_Master_Publish`
5. Keep Master running; keep Hourly **disabled**; no DingTalk/file sharing in this path
6. **Hourly site cadence (:10):** run `windows\Set-MasterPipelineHourlyAt10.ps1` so Master publishes every 60 minutes at :10 — do **not** enable `51Talk_Dashboard_Hourly_Update`
7. **Locked / sleep:** `Enable-RunWhenLocked.ps1`, `Enable-AlwaysOnPublish.ps1` (prefer Sleep over Shut down)
8. **Fully powered off:** local publish stops; site keeps last snapshot — use always-on secondary (`windows/ALWAYS_ON_SECONDARY.md`) or accept stale until boot

Windows:

- `windows\Run-LocalHealthcheck.cmd`
- `windows\Run-LocalSiteRefresh.cmd`
- `windows\Register-BackgroundTask.ps1` (default Mode=`refresh`)
- `windows\Set-MasterPipelineHourlyAt10.ps1` / `.cmd` (Master → every hour at :10)
- `windows\Enable-RunWhenLocked.ps1` / `.cmd`
- `windows\Enable-AlwaysOnPublish.ps1`
- `windows\Run-ExpandAllMasterPublish.ps1`
- `windows\Register-ExpandAllMasterTask.ps1` (default every hour at :05)
- `windows\Run-LensCashHeaderSync.ps1` / `.cmd` (`-Prep` soft start; network+DOM; `-TryExport` optional)
- `windows\Register-LensCashHeaderSyncTask.ps1` (default every **5** minutes)

PowerShell env syntax (quotes required):

```powershell
$env:CRM_USER_ID="4119820"
$env:CRM_BEARER_TOKEN="paste_token_here"
node src\refresh_site.js
```

## Proven endpoints

| Path | Status |
| --- | --- |
| `POST …/login/account/v1` | Reachable; EGSS sales users → `71011` (prefer bearer) |
| `GET …/getUserOrderList` | Proven |
| `GET …/base_info` | Proven |
| `GET …/getUserAssetList` | Proven |
| `GET …/quickbi/ticket?works_id=` | Proven for lens + secondary UUIDs |

## Auth notes

Preferred: **`CRM_BEARER_TOKEN`** + **`CRM_USER_ID`** from LP Local Storage while logged into `lp.51talkjr.com`.

Never print, commit, or paste tokens/passwords into chat/git.
