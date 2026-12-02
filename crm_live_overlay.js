/**
 * CRM live overlay stub — replaced locally by `crm_background_sync` refresh_site.
 * Safe defaults: no secrets, no PII. Master Excel remains the team KPI producer.
 *
 * Verified live (2026-12-02): refresh_site with bearer wrote ok=true for
 * QuickBI lens+secondary tickets + student 63735670 sanitized snapshot.
 * Re-run locally to refresh; do not paste tokens into chat.
 */
window.CRM_LIVE_OVERLAY = {
  "ok": false,
  "mode": "crm_background_site_refresh",
  "refreshedAt": null,
  "authSource": null,
  "kpiSource": "master_excel_fallback",
  "quickbi": {},
  "students": {
    "requested": 0,
    "ok": 0,
    "failed": 0,
    "watchlistSource": "stub",
    "byId": {}
  },
  "canRefreshNow": [
    "per-student orders (sanitized)",
    "per-student base_info lifecycle/age (no mobile/name)",
    "per-student asset enable/disable/expired counts",
    "QuickBI embed ticket gate (works_id lens + secondary; ticket value not stored)",
    "crm_live_overlay.js + crm_live_status.js website inputs"
  ],
  "stillExcelOnly": [
    "team KPIs / REPS_DATA / NEW_TARGETS in dashboard.js",
    "MTD timeline & pacing curves",
    "SOP compliance matrix workbook numbers",
    "English Club / Lens Student_Detail Excel sheets",
    "leads CSVs / uncovered leads datasets",
    "full QuickBI workbook row export (needs IT AccessKey or Puppeteer exporter)"
  ],
  "note": "Run: cd crm_background_sync && npm run refresh-site (machine-local CRM_BEARER_TOKEN). Master pipeline stays KPI fallback."
};
