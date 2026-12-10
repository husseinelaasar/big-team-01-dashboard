# All in one Master — Single Source of Truth + Mega Resend

**Date:** 2026-12-10 (Cairo)  
**Note:** Antigravity returned `RESOURCE_EXHAUSTED (429)` on this order; work done directly on Master.

## Part 1 — Never again

### Canonical
- **Only real builder:** `D:\Lens\All in one master\master_builder.py`
- Roster guard already runs at import (`validate_team_roster_regression()` before save).

### Shadows → thin wrappers (redirect to Lens or refuse)
| Path | Status |
|------|--------|
| `D:\Lens\All in one master\New folder\master_builder.py` | Wrapper |
| `D:\51Talk_Workspace\01_projects\all_in_one_master\master_builder.py` | Wrapper (proven redirect) |
| `D:\51Talk_Workspace\01_projects\crm_automation\02_master_builders\master_builder.py` | Wrapper |
| `C:\Users\husse\Desktop\AI\01_projects\all_in_one_master\master_builder.py` | Wrapper |
| `C:\Users\husse\Desktop\AI\01_projects\crm_automation\02_master_builders\master_builder.py` | Wrapper |

Stale full copies backed up as `*.STALE_BACKUP_20261210` next to each shadow.

### Launchers refuse non-Lens
- `D:\51Talk_Workspace\03_workflows\master_runner.py` — no Workspace fallback; refuse if canonical missing/mismatch.
- `C:\Users\husse\Desktop\AI\03_workflows\master_runner.py` — same.
- `D:\Lens\All in one master\auto_crm_downloader.py` — same.
- `C:\Users\husse\Desktop\AI\03_workflows\auto_crm_downloader.py` — same (used by `run_master.bat`).
- `D:\51Talk_Workspace\03_workflows\auto_crm_downloader.py` — same.

### Pre-send hard stop
- `send_updated_version_to_mega()` runs roster guard (month + live_crm / generate_uncovered match) **before** DWS send; refuses on fail.

## Part 2 — Mega delivery

- **Path used:** `D:\Lens\All in one master\auto_crm_downloader.py --send-only` → `send_updated_version_to_mega()` via `dingtalk-workspace-cli` (`dws chat +messages-send`).
- **Group:** Big Team Champs - Mega (`cidx9ITXJyqktd2CvhI8op0Ig==`) only.
- **File:** synced from `D:\Lens\All in one Master.xlsx` then sent as relative `All in one Master.xlsx` from `D:\Lens\All in one master\`.
- **Guard:** `[ROSTER GUARD PASS] December 2026 (18 reps / 5 teams)` before send.
- **Result:** ✅ dispatched successfully ~15:40 Cairo (log: `internal/agy_aio_mega_send_log.txt`), duration ~6.8s.
