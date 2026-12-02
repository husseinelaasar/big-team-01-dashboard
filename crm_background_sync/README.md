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
| Full QuickBI workbook row export | **Still Puppeteer exporter or IT AccessKey** |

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
```

Expand-all catalog + fixtures: `fixtures/`. Report: `state/expand_all_simulation_report.json`.
Unattended live Expand-all runs on the **Master Windows** Puppeteer profile — not via chat screenshots.

Windows:

- `windows\Run-LocalHealthcheck.cmd`
- `windows\Run-LocalSiteRefresh.cmd`
- `windows\Register-BackgroundTask.ps1` (default Mode=`refresh`)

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
