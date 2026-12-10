# Antigravity playbook — Uncovered Leads hourly freshness

Owner target: Antigravity (`agy`) on Master (`D:\Lens\Dashboard`).
Cairo zone. Do **not** touch cash/targets/wipe-guard. No DingTalk. No tokens in chat.

## What was wrong

- Generator: `generate_uncovered_leads.py` (+ `generate_uncovered_leads.ps1`).
- Intended path: HourlyFull → Expand-all → `update_dashboard.ps1` Phase 4 (only if `-not SkipLeads` and master file present).
- Reality: Expand often exits early / fails / times out **before** Phase 4, so `leads/uncovered_leads_data.js` + `.json` stay stale.
- `51Talk_LensCash_Header_Sync` / FastCashSync: **never** regenerates uncovered (cash header only).

## Correct counts (do not force numbers)

| Number | Meaning |
|--------|---------|
| **1834** | Static HTML placeholder on `index.html` `#uncovCardUncontacted` — **not** CRM. |
| **3785** (cycle-dependent) | Engine truth: Lens Student_Detail Col H==0 minus verified **current-month** CRM/SOP call connections. |
| ~5111 `uncoveredStats.total` | Different aggregate in live CRM ops — not the Uncovered tab KPI. |

## Master wiring (already on disk)

1. `crm_background_sync/windows/Run-UncoveredLeadsRefresh.ps1`  
   Runs generator, bumps `index.html` cache `?v=`, commits + pushes uncovered artifacts (+ index) to `origin/master`.
2. `antigravity_dashboard_orchestrator.ps1` HourlyFull **Step 1b** (after Expand, always):  
   calls `Run-UncoveredLeadsRefresh.ps1` even if Expand failed.  
   Note: root `*.ps1` is gitignored — orchestrator change lives on **Master disk**.

## Exact steps used (manual / future agy ownership)

```powershell
cd D:\Lens\Dashboard

# 1) Regenerate uncovered dataset (no forced numbers)
python .\generate_uncovered_leads.py
# or:
powershell -NoProfile -ExecutionPolicy Bypass -File .\crm_background_sync\windows\Run-UncoveredLeadsRefresh.ps1 -DashDir D:\Lens\Dashboard

# 2) If dashboard.src.js UI changed (stale banner / renderers):
node .\obfuscator_engine.js
# Then commit dashboard.js with the uncovered data publish if needed.

# 3) Cache bump is done inside the generator / runner (index.html ?v=YYYYMMDD_HHMMSS).

# 4) Publish to Pages via master:
git add leads/uncovered_leads_data.js leads/uncovered_leads_data.json index.html
# (+ dashboard.js only if obfuscator ran)
git commit -m "Uncovered leads refresh: <stamp>"
git push origin HEAD:master
```

Or just the runner (preferred): it generate + commit + push.

## Meta freshness contract

`generate_uncovered_leads.py` writes into `meta`:

- `generatedAt` / `generatedAtUtc`
- `freshness` (`fresh` at write time)
- `freshnessMaxAgeHours`: `2`
- `staleWarning`: null when fresh; UI may set when age > 2h
- `source.note1834Placeholder`: explains 1834

Verify Pages:

```powershell
$u = "https://husseinelaasar.github.io/big-team-01-dashboard/leads/uncovered_leads_data.json?t=$(Get-Random)"
(Invoke-WebRequest $u -UseBasicParsing).Content | ConvertFrom-Json | Select-Object -ExpandProperty meta
```

Done = `generatedAt` moves forward after HourlyFull :10 (Step 1b), `freshness=fresh`, total matches engine (not 1834).

## Schedule truth

| Task | Uncovered regen? |
|------|------------------|
| `51Talk_Antigravity_Hourly_Dashboard` :10 HourlyFull | **Yes** via Step 1b → `Run-UncoveredLeadsRefresh.ps1` |
| `51Talk_LensCash_Header_Sync` ~5m FastCash | **No** |
| `51Talk_Dashboard_Hourly_Update` | Must stay **disabled** |

## Local site (:8765) vs Pages

- Disk under `D:\Lens\Dashboard` must match Pages after every publish.
- Start local viewer with `START_DASHBOARD_SERVER.bat` → `http://127.0.0.1:8765/` (server was down during 2026-12-10 check; disk already matched Pages).
- After every push: `Confirm-PagesMatchesLocal.ps1` polls Pages ≤10 min; warns in `crm_background_sync/state/pages_consistency.log` (+ uncovered meta if still mismatch).
- Wired into: `Run-UncoveredLeadsRefresh.ps1`, `Publish-LiveCrmHeadline.ps1` (FastCash), `update_dashboard.ps1` (Expand path uses `git push origin HEAD:master`).

## Smoke / follow-up for agy

Trivial credit check:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.cursor\skills\antigravity-delegate\scripts\send.ps1" -Prompt "Reply with exactly: AGY_OK" -Cwd "D:\Lens\Dashboard" -New -Timeout 3m
```

If `RESOURCE_EXHAUSTED` / quota: Hussein must top up Antigravity / Gemini plan credits (or wait for quota reset) in Google AI / Antigravity billing — Cursor cannot fix that. Playbook stays here until agy returns.
