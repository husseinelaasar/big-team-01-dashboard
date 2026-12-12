# Master cleanup audit (no deletes — Hussein approval required)

Checked: 2026-12-12 (Africa/Cairo). Recommendation only.

## Disabled Task Scheduler tasks

| Task | Last run | Recommendation |
|------|----------|----------------|
| `51Talk_Dashboard_Hourly_Update` | 2026-10-20 | **Keep disabled.** Calls legacy Antigravity QuickRebuild and fights Master publisher (`AGENTS.md`). |
| `51Talk_ExpandAll_Master_Publish` | 2026-12-06 | **Review.** Expand-all cash still appears via the :10 hourly path today, but this dedicated :05 task is Disabled. Prefer **enable + WakeToRun** if Expand-all should be independent; otherwise leave Disabled and document that Antigravity hourly owns it. |
| `51Talk_2Hourly_Master_Pipeline` | 2026-12-06 | **Keep disabled** if replaced by `51Talk_Antigravity_Hourly_Dashboard` at :10. Confirm no other consumer expects it, then archive/delete later. |
| `51Talk_Master_Dashboard_Daily_130PM` | 2026-12-12 (still shows last run while Disabled) | **Clarify.** Either re-enable if the 12:30 daily is still wanted, or remove the task to avoid confusion. |
| `Daily_9PM_AllInOneMaster_Dispatch` | 2026-12-11 | **Keep for now** if Mega 21:00 dispatch is still used; otherwise disable permanently after one week without need. |

## Branches (stale / leftover)

Local checkout was on `cursor/dap-bm-contrast-table-6e48` (PR 38 already merged) while publishes continued on that tip — **risk of divergent Master worktree**. Prefer publishing from `master`.

| Branch | Recommendation |
|--------|----------------|
| `cursor/dap-bm-contrast-table-6e48` (+ remote) | **Delete after confirming master has the merged commits** and no agent is mid-push on it. |
| `cursor/dailyplan-ux-redesign-6e48` | Likely superseded by later DAP PRs — **delete remote+local** after quick diff vs master. |
| `cursor/dap-comment-fix-6e48` | Same — **delete** if merged/superseded. |
| `cursor/daily-action-plan-6e48` | Same — **delete** if merged/superseded. |
| Older `cursor/m2-*`, `cursor/mega-*`, `cursor/agy-*`, `cursor/uncovered-*`, `cursor/expand-hang-*`, `cursor/local-pages-*` | Batch-review: if PR merged or abandoned >7 days, **delete remote branches**; prune local. |

Do **not** mass-delete until Hussein picks which names to keep.

## Untracked / unused local clutter (Main checkout)

Seen on Master working tree (not committed): many `_agy_prompt_*.txt`, `internal/_dap_*_probe.py`, `Hot_Top_Deposits/` (includes token-like files), lead CSV churn, `__pycache__/`.

| Item | Recommendation |
|------|----------------|
| `Hot_Top_Deposits/*.txt` token/session files | **Do not commit. Delete or move outside repo** after confirming unused (credential risk). |
| `_agy_prompt_*.txt`, `_agy_*_result.txt` at repo root | **Move to `scratch/` or delete** — prompts are disposable. |
| `internal/_dap_*_probe.py`, `_uncov_probe.py`, similar one-off probes | **Keep only if still referenced**; otherwise delete after Hussein OK. |
| Modified `leads/*.csv` noise in `git status` | Publisher/sync side effect — **do not hand-edit**; avoid committing dumps. |

## Safe to leave

- `crm_background_sync/state/` (gitignored) — operational logs/heartbeats.
- Active tasks: `51Talk_Antigravity_Hourly_Dashboard`, `51Talk_LensCash_Header_Sync` (WakeToRun already true).
