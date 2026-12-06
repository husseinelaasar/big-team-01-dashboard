---
trigger: model_decision
description: "Use when changing hourly publish, Expand-all, Lens cash, the Antigravity orchestrator, or the Master scheduler."
---

# Publish path

Live numbers are not a chat task.

- `51Talk_ExpandAll_Master_Publish` runs at :05 via `crm_background_sync/windows/Run-ExpandAllMasterPublish.ps1`.
- Master publishes the site hourly at :10. Set that with `windows/Set-MasterPipelineHourlyAt10.ps1`.
- Lens cash header sync is about every 5 minutes via `windows/Run-LensCashHeaderSync.ps1`.
- `51Talk_Dashboard_Hourly_Update` stays disabled. It delegates to `D:\Lens\Dashboard\antigravity_dashboard_orchestrator.ps1 -Mode QuickRebuild` and races the Master publisher.
- Headline-only cash writes are rejected. `sum(reps)` must match `kpis.totalCash`.
- Do not add DingTalk or file sharing to this path.
- Do not paste CRM tokens. Healthcheck and dry runs are local.

If the request is "the cash looks wrong" within two hours of an Expand-all or Auto Update commit, fix the named code path only. Leave the generated numbers to the next scheduled run.