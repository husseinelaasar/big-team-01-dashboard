# Always-on secondary (when the main PC is fully powered off)

Local Task Scheduler **cannot** publish while the Master PC is shut down.  
GitHub Pages will keep showing the **last successful** `live_crm_data.js` until a machine publishes again.

## Option A — Preferred if you travel / shut down often

Run the same Master role on a **small always-on PC** (mini PC / old laptop left plugged in):

1. Clone this repo (or sync `D:\Lens\Dashboard`) onto that machine.
2. One-time: log `D:\Lens\automation_chrome_profile` (or a dedicated copy) into `lp.51talkjr.com`.
3. Register:
   - `Set-MasterPipelineHourlyAt10.ps1`
   - `Enable-RunWhenLocked.ps1 -AlsoExpandAll -DisableSleep`
   - `Register-ExpandAllMasterTask.ps1` (if using Expand-all lead)
4. **Only one machine** should publish to `master` at a time (avoid two writers). Disable Master tasks on the laptop you shut down, or use the secondary as the sole publisher.
5. Keep `51Talk_Dashboard_Hourly_Update` disabled on both.

Hard scope stays: website publish only — no DingTalk/file sharing on this path.

## Option B — Main PC sleeps instead of shutting down

On the main PC:

```powershell
.\Enable-AlwaysOnPublish.ps1
.\Set-MasterPipelineHourlyAt10.ps1
.\Enable-RunWhenLocked.ps1 -AlsoExpandAll -DisableSleep
```

Use **Sleep** / lock overnight. Wake timers fire around :10.

## Option C — Cloud-only while offline

Cloud agents / GitHub Actions **cannot** drive Hussein’s Chrome Expand-all profile.  
They can only monitor freshness (see `.github/workflows/dashboard-freshness.yml`).  
Do **not** expect Lens Expand-all cash to update from the cloud alone.

## FAQ — Does linking my phone fix full power-off?

**No.** USB/Wi‑Fi tether or Phone Link only helps when the **PC is already on** (or can wake from sleep):

| Setup | What it does | Fixes shut-down PC? |
| --- | --- | --- |
| Phone hotspot / USB tether | Gives the PC mobile internet | No — PC must be on/sleeping |
| Phone Link / remote desktop from phone | Control/wake if WoL/sleep allows | No if fully powered off |
| Run Master on the phone itself | Not supported (needs Windows + `D:\Lens` + Chrome profile) | No |

Use **Sleep + wake timers**, or an **always-on secondary PC**, for publishes while you are away.
