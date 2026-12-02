/**
 * Slim CRM live status stub — rewritten by refresh_site alongside the overlay.
 */
window.CRM_LIVE_STATUS = {
  "ok": false,
  "refreshedAt": null,
  "authSource": null,
  "kpiSource": "master_excel_fallback",
  "quickbi": {},
  "students": {
    "requested": 0,
    "ok": 0,
    "failed": 0,
    "watchlistSource": "stub"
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
  "note": "Stub until crm_background_sync refresh_site runs locally. KPIs remain Master Excel."
};
