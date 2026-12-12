# Lens cash without Chrome (API-first)

## Goal

Read ME Lens **REVENUE CASH** (Cash − Refund MTD on SA-SSdata / works `9255940d-…`) every ~5 minutes **without** depending on WhatsApp modal / BI iframe, then publish through `Publish-LiveCrmHeadline.ps1` (PR #44 master-tip fallback).

## What is already proven

| Step | Endpoint | Notes |
| --- | --- | --- |
| Ticket | `GET igateway…/quickbi/ticket?works_id=` | Needs LP bearer (`CRM_BEARER_TOKEN`) |
| OLAP | `POST bi.aliyuncs.com/api/v2/olap/query` (+ `queryByPollKey`) | Captured live on Master when BI loads; SS rows + cash cells |
| Gate | `sum(SS cash) === header REVENUE CASH` | Unchanged — refuse publish on mismatch |
| CRM student APIs | order/base_info/assets | **Do not** expose Lens headline REVENUE CASH |

## Bootstrap (one-time)

1. Put a fresh LP JWT in env `CRM_BEARER_TOKEN` (+ `CRM_USER_ID`) — never commit it.
2. On the next successful Chrome/BI load, save the **POST body** of `/api/v2/olap/query` to  
   `crm_background_sync/state/lens_cash_olap_request_template.json` (gitignored if it contains tickets).
3. `node src/lens_cash_http_sync.js --probe-only` must print `ok:true` with live cash before Chrome is demoted to fallback.

## Runtime order (`Run-LensCashHeaderSync.ps1`)

1. HTTP-first probe  
2. Chrome Lens sync (WhatsApp modal auto-confirm of **prefilled** phone only; no localStorage wipe)  
3. One Chrome retry  
4. Optional fresh Area self-heal  
5. If still failing → `scratch/stale_alert.json` (no silent “success” on morning Area)

## Cannot fully automate yet without bootstrap

- Decrypting Chrome v10/v20 cookies on this Master did not yield a usable JWT this session.
- OLAP request body is not inventable; it must be captured from a real BI query.
- Publishing a number Hussein sees in his personal Chrome (e.g. 63,482) without a gated read is forbidden.
