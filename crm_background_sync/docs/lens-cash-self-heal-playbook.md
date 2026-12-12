# Lens → Pages cash self-heal playbook (unattended)

Owner: Master Windows FastCashSync (`51Talk_LensCash_Header_Sync` → `antigravity_dashboard_orchestrator.ps1 -Mode FastCashSync` → `Run-LensCashHeaderSync.ps1`).

**Do not depend on** `51Talk_ExpandAll_Master_Publish` (often Disabled; needs Admin to Enable).

## Goal

Keep GitHub Pages `live_crm_data.js` cash === live ME Lens REVENUE CASH without Hussein reminders.

## Automatic path (already wired)

1. Scheduled task `51Talk_LensCash_Header_Sync` (Enabled) every ~15 min.
2. Orchestrator `FastCashSync` calls `crm_background_sync/windows/Run-LensCashHeaderSync.ps1`.
3. `lens_cash_header_sync.js --live --publish`:
   - Read Lens header (real).
   - Expand-all (hardened labels) → network JSON → DOM scrape.
   - **Self-heal** if SS miss: Area xlsx in `Data Center/` with `sumCash === header` (≤6h) **or** scale near network SS onto header when `header >= last_good` and delta ≤8% (wipe guard stays).
   - Apply fixture, set `meta.ssHeaderConsistency` / `ssScaledToHeader`, clear stale marker, `Publish-LiveCrmHeadline.ps1` → `git push origin HEAD:master`.
   - If HEAD diverged from `origin/master` (feature-branch Master checkout), publish falls back to a temp worktree on `origin/master` tip and still pushes only headline files (no forced cash numbers).
4. On Chrome failure: wrapper runs `lens_cash_area_self_heal.js --publish` (Chrome-free Area match).
5. Watchdog `lens_pages_stale_watchdog.js --max-age-min=20` fetches live GitHub Pages `generatedAt`, compares disk vs Pages vs Lens cash, writes `scratch/stale_alert.json` when Pages stamp age > 30m or publish lag; dashboard banner shows if stale.

## Manual / Antigravity one-shot

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "D:\Lens\Dashboard\crm_background_sync\windows\Run-LensCashHeaderSync.ps1" -ForceClearRunLock
```

If still exit≠0:

```powershell
node "D:\Lens\Dashboard\crm_background_sync\src\lens_cash_area_self_heal.js" --publish
node "D:\Lens\Dashboard\crm_background_sync\src\lens_pages_stale_watchdog.js" --max-age-min=20
```

## Admin still needed (once)

```powershell
Enable-ScheduledTask -TaskName '51Talk_ExpandAll_Master_Publish'
```

Optional backup at :05; FastCashSync must remain the primary publisher.

## Verify

- `git show origin/master:live_crm_data.js` → `kpis.totalCash` equals Lens header.
- `meta.lensCashSyncedAt` Cairo stamp within 20 minutes.
- Task states: `51Talk_LensCash_Header_Sync` and `51Talk_Antigravity_Hourly_Dashboard` = Ready/Running (not Disabled).
