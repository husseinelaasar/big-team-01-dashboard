# CRM background sync scaffold

Unattended (no interactive Chrome) client for **proven** 51Talk mid-platform gateway APIs.

**Hard scope:** refresh the **live dashboard website** only. Do **not** send/share files with anyone (no third-party uploads, no emailing exports, no distributing data). Heartbeat and caches stay machine-local.

## Proven vs not yet

| Path | Status |
| --- | --- |
| `POST /talk_midplatform_auth_center/user/login/account/v1` | **Proven reachable** (body `{account,password}`; unauth empty → code `71011`) |
| `GET /crm/UserOrderPlatformApi/getUserOrderList` | **Proven** in repo (`Hot_Top_Deposits/scan_deposits.js`); needs bearer token |
| `GET /talk_midplatform_workbench/backend/user/base_info` | **Proven** in repo |
| `GET /talk_midplatform_auth_center/backend/quickbi/ticket` | **Auth-gated endpoint exists** in LP SPA; workbook export mapping still TBD |
| Full SA-SSdata Excel export without UI | **Not proven** — still Puppeteer / needs IT Quick BI AccessKey or deeper ticket→export mapping |

## Auth notes

`CRM_ACCOUNT` / `CRM_PASSWORD` must be a **mid-platform AMS / LP account** for  
`POST /talk_midplatform_auth_center/user/login/account/v1`.

Business code **71011** = account not found. Many `EGSS-*` CRM sales usernames are **not** AMS accounts; for those, use a real LP/AMS login or set `CRM_BEARER_TOKEN` from an already-logged-in session (local only — never commit).

Never print, commit, or write passwords. Prefer machine env vars / local `.env` (gitignored).

## Quick start

```bash
cd crm_background_sync
cp .env.example .env
# fill CRM_ACCOUNT + CRM_PASSWORD (or CRM_BEARER_TOKEN)
# optional: CRM_HEALTHCHECK_STUDENT_ID
npm run healthcheck
```

Windows unattended scheduler (background, not desktop-login-only):

```powershell
cd crm_background_sync\windows
.\Register-BackgroundTask.ps1 -WorkDir "D:\Lens\Dashboard\crm_background_sync"
```

Leave **`51Talk_Dashboard_Hourly_Update` disabled** while **`51Talk_2Hourly_Master_Pipeline`** is the active producer.

## Env var names

See `.env.example`. Never commit real values.
