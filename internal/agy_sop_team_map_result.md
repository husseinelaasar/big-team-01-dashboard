# All in one Master — SOP Pending Tasks Team Grouping Fix

**Date:** 2026-12-10 (Cairo)  
**Symptom:** `All in one Master.xlsx` (`1- Pending SOP` sheet, header `BIG TEAM 01 - SOP PENDING TASKS DASHBOARD (0 待处理 ONGOING/PENDING)`) grouped reps under **November's 19-rep team structure** (including `Team 05 — 7 Reps` with resigned `EGSS-KhaledGonam`) instead of the **December 2026 18-rep / 5-team roster**.

---

## 1. Root Cause & Mapping Source

- **Mapping source:** `master_builder.py` groups all sheets (`1- Pending SOP`, `2- Unfixed Teacher`, `3- Class Consumption`, `4- English Club`, and `*_Detail`) strictly via its hardcoded `TEAMS` / `REP_TO_TEAM` dictionary (it does **not** group by the `org_name 小组` column in `海外NEW_SOP_*.xlsx`, which already carried the correct December 2026 teams).
- **Dec 5 fix (`2026-12-05`):**
  - Dashboard commits `a07a8d0f` (`2026-12-05 12:07:26`) and `b9fe0456` (`2026-12-05 12:07:49`) updated `generate_uncovered_leads.py` and the live dashboard to the **December 2026 Roster (18 Reps / 5 Teams)**.
  - At `2026-12-05 11:53:34`, `D:\Lens\All in one master\master_builder.py` (and `New folder\master_builder.py`) was updated with `DECEMBER_TEAMS` (18 reps / 5 teams).

## 2. Why It Returned Today (`2026-12-10`)

- Earlier today at **12:31 PM**, scheduled task `\51Talk_Master_Dashboard_Daily_130PM` (`D:\Lens\All in one master\run_master.bat` -> `C:\Users\husse\Desktop\AI\03_workflows\auto_crm_downloader.py`) executed `D:\Lens\All in one master\master_builder.py` and produced the **correct** December 2026 18-rep structure (verified in `Class_Consumption_Leads_Report.xlsx` built at `12:31:09–13`).
- However, at **13:21:49–13:21:58** (followed by `13:22:45–46` mirroring `dashboard.js` and `index.html` into `D:\51Talk_Workspace\01_projects\big_team_dashboard\`), a legacy launcher (`D:\51Talk_Workspace\03_workflows\master_runner.py`, invoked by `C:\Users\husse\Desktop\51TALK_MASTER_CONTROL.bat`) executed **`D:\51Talk_Workspace\01_projects\all_in_one_master\master_builder.py`** (last modified `2026-11-22`, still hardcoded with `OCTOBER_TEAMS` = November 19-rep roster including `EGSS-KhaledGonam` and `Team 05 — 7 Reps`) because `master_runner.py` checked `PROJECTS_DIR / "all_in_one_master" / "master_builder.py"` **before** `D:\Lens\All in one master\master_builder.py`.
- That stale copy overwrote all 4 canonical `All in one Master.xlsx` paths (`D:\Lens\All in one Master.xlsx`, `D:\Lens\All in one master\All in one Master.xlsx`, `D:\Lens\Dashboard\Dashboard_Input_Files\All in one Master.xlsx`, `C:\Users\husse\Desktop\All in one Master.xlsx`) with the November roster.
- A second stale November copy also existed at `C:\Users\husse\Desktop\AI\01_projects\crm_automation\02_master_builders\master_builder.py`, and `C:\Users\husse\Desktop\AI\01_projects\all_in_one_master\master_builder.py` lacked the Dec 5 SOP extraction updates and roster regression guard.
- Additionally, `D:\Lens\All in one master\master_builder.py` still aliased `OCTOBER_TEAMS = DECEMBER_TEAMS` / `SEPTEMBER_TEAMS = DECEMBER_TEAMS` and had **no regression guard** checking roster month vs calendar month or builder mapping vs the live Dashboard December roster.

---

## 3. Verification Table — Wrong (Nov Roster @ 13:21) vs Fixed (Dec 2026 Roster)

### Rep-level changes

| SS Representative | Wrong Team (13:21 Nov Build) | Fixed Team (Dec 2026 / Live Dashboard) | Change |
|---|---|---|---|
| `EGSS-KhaledGonam` | `ME-EGSS05` (Team 05) | *(Removed — inactive in Dec)* | Removed |
| `EGSS-abdelrahmannasef` | `ME-EGSS05` (Team 05) | `ME-EGSS01` (Team 01) | Moved `05 -> 01` |
| `EGSS-ehabzaky01` | `ME-EGSS05` (Team 05) | `ME-EGSS10` (Team 10) | Moved `05 -> 10` |
| `EGSS-alihesham01` | `ME-EGSS05` (Team 05) | `ME-EGSS13` (Team 13) | Moved `05 -> 13` |
| `EGSS-juliamonir01` | `ME-EGSS01` (Team 01) | `ME-EGSS05` (Team 05) | Moved `01 -> 05` |
| `EGSS-nohayoussry` | `ME-EGSS01` (Team 01) | `ME-EGSS13` (Team 13) | Moved `01 -> 13` |
| `EGSS-mahmoud04` | `ME-EGSS01` (Team 01) | `ME-EGSS30` (Team 30) | Moved `01 -> 30` |
| `EGSS-amrsafwat` | `ME-EGSS13` (Team 13) | `ME-EGSS10` (Team 10) | Moved `13 -> 10` |
| `EGSS-mahmoudkhamis` | `ME-EGSS30` (Team 30) | `ME-EGSS05` (Team 05) | Moved `30 -> 05` |
| `EGSS-hayamhassan` | `ME-EGSS10` (Team 10) | `ME-EGSS13` (Team 13) | Moved `10 -> 13` |
| `EGSS-titooooo` | `ME-EGSS10` (Team 10) | `ME-EGSS01` (Team 01) | Moved `10 -> 01` |

*(Unchanged 8 reps: `EGSS-samira01`, `EGSS-ibrahimismaiel`, `EGSS-omarmoneb` in `ME-EGSS05`; `EGSS-ashraqatal` in `ME-EGSS01`; `EGSS-marwaahmed`, `EGSS-mohamedha` in `ME-EGSS13`; `EGSS-ahmedshoukry` in `ME-EGSS30`; `EGSS-abdelrhmanshehata` in `ME-EGSS10`.)*

### Team summary counts

| Team Code | Wrong Count (Nov) | Fixed Count (Dec 2026) | Fixed Rep List |
|---|---|---|---|
| `ME-EGSS05` | 7 Reps | 5 Reps | `EGSS-ibrahimismaiel`, `EGSS-samira01`, `EGSS-omarmoneb`, `EGSS-juliamonir01`, `EGSS-mahmoudkhamis` |
| `ME-EGSS01` | 4 Reps | 3 Reps | `EGSS-ashraqatal`, `EGSS-abdelrahmannasef`, `EGSS-titooooo` |
| `ME-EGSS13` | 3 Reps | 5 Reps | `EGSS-mohamedha`, `EGSS-marwaahmed`, `EGSS-nohayoussry`, `EGSS-hayamhassan`, `EGSS-alihesham01` |
| `ME-EGSS30` | 2 Reps | 2 Reps | `EGSS-ahmedshoukry`, `EGSS-mahmoud04` |
| `ME-EGSS10` | 3 Reps | 3 Reps | `EGSS-abdelrhmanshehata`, `EGSS-ehabzaky01`, `EGSS-amrsafwat` |
| **Total** | **19 Reps** | **18 Reps** | **5 Teams** |

---

## 4. Files Changed

1. `D:\Lens\All in one master\master_builder.py` (canonical builder):
   - Removed stale `OCTOBER_TEAMS` / `SEPTEMBER_TEAMS` aliases; replaced all loops/counts with `TEAMS` (`DECEMBER_TEAMS`) and explicit `ROSTER_YEAR = 2026`, `ROSTER_MONTH = 12`, `ROSTER_LABEL = "December 2026"`.
   - Added `validate_team_roster_regression()` (runs at startup):
     - Fails if `(ROSTER_YEAR, ROSTER_MONTH) < (today.year, today.month)` (calendar rollover guard; override only with `--allow-stale-roster`).
     - Cross-checks `REP_TO_TEAM` against `D:\Lens\Dashboard\live_crm_data.js` (`reps`) and `D:\Lens\Dashboard\generate_uncovered_leads.py` (`active_reps_map`); fails on any missing, extra, or mismatched rep->team assignment.
   - Added live SOP `org_name 小组` mismatch warning during SOP parsing if CRM's `org_name` ever diverges from `REP_TO_TEAM`.
2. Synced canonical `D:\Lens\All in one master\master_builder.py` to all shadow/duplicate locations so no stale November copy remains:
   - `D:\Lens\All in one master\New folder\master_builder.py`
   - `D:\51Talk_Workspace\01_projects\all_in_one_master\master_builder.py`
   - `C:\Users\husse\Desktop\AI\01_projects\all_in_one_master\master_builder.py`
   - `C:\Users\husse\Desktop\AI\01_projects\crm_automation\02_master_builders\master_builder.py`
3. Updated runner priority to check `D:\Lens\All in one master\master_builder.py` **first**:
   - `D:\51Talk_Workspace\03_workflows\master_runner.py` (Stage 2)
   - `C:\Users\husse\Desktop\AI\03_workflows\master_runner.py` (Stage 2)

---

## 5. Corrected Output Paths & Verification

Regenerated via `D:\Lens\All in one master\master_builder.py` (no DingTalk/Mega share/upload performed):
- `D:\Lens\All in one master\All in one Master.xlsx`
- `D:\Lens\All in one Master.xlsx`
- `D:\Lens\Dashboard\Dashboard_Input_Files\All in one Master.xlsx`
- `C:\Users\husse\Desktop\All in one Master.xlsx`
- `C:\Users\husse\OneDrive\Desktop\All in one Master.xlsx`

Checks verified after final edit & regeneration:
- `[ROSTER GUARD PASS] December 2026 (18 reps / 5 teams) verified vs calendar 2026-12 and ['live_crm_data.js', 'generate_uncovered_leads.py']`
- All 4 primary output `All in one Master.xlsx` files verified: `Teams=5 | Reps=18 | Khaled=False`.
- `SOP_Pending_Leads_Detail` (1,460 rows, 17 reps with pending SOP tasks) verified: `0` mismatches vs `D:\Lens\Dashboard\live_crm_data.js` (`EGSS-amrsafwat` has 0 pending SOP tasks today and appears with 0s on `1- Pending SOP`).
- Regression guard negative tests verified in Python: both `ROSTER_MONTH=11` (month < current month) and extra `egss-khaledgonam` raise `RuntimeError` (`[ROSTER GUARD FAIL]`).
