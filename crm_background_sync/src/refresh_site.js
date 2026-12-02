'use strict';

/**
 * Phase B: map CRM API + QuickBI ticket reads → local dashboard website artifacts.
 *
 * Scope:
 *  - Refresh crm_live_overlay.js / crm_live_status.js for the local site
 *  - Enrich calculator lookup with sanitized per-student CRM fields
 *  - Prove QuickBI ticket gate for known works_ids (ticket value never written)
 *
 * Out of scope:
 *  - Replacing Master Excel → REPS_DATA / MTD / SOP team KPIs in dashboard.js
 *  - File sharing, DingTalk, email, third-party uploads
 *
 * Exit codes: 0 OK · 2 missing credentials · 3 auth failure · 4 refresh partial/fail
 */

const fs = require('fs');
const path = require('path');
const { getConfig, getEnvDiagnostics, requiredEnvNamesForPasswordLogin, rootDir } = require('./config');
const { resolveAuth } = require('./auth');
const {
  getUserOrderList,
  getStudentBaseInfo,
  getUserAssetList,
  getQuickBiTicket,
  isAuthFailure,
} = require('./igateway');
const { resolveWatchlist } = require('./watchlist');
const { sanitizeStudentSnapshot, sanitizeQuickBiTicket } = require('./sanitize_student');
const { writeSiteRefreshArtifacts } = require('./write_site_files');

const repoRoot = path.join(rootDir, '..');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseArgs(argv) {
  const args = { dryRun: false, force: false };
  for (const a of argv) {
    if (a === '--dry-run') args.dryRun = true;
    if (a === '--force') args.force = true;
  }
  return args;
}

async function fetchStudentBundle(cfg, token, studentId) {
  const [orders, base, assets] = await Promise.all([
    getUserOrderList(cfg, token, studentId, { pageNo: 1, pageSize: 5 }),
    getStudentBaseInfo(cfg, token, studentId),
    getUserAssetList(cfg, token, studentId),
  ]);

  const authFail =
    isAuthFailure(orders) || isAuthFailure(base) || isAuthFailure(assets);
  if (authFail) {
    const err = new Error('AUTH_FAILED_MID_REFRESH');
    err.code = 'AUTH_FAILED';
    err.orders = orders;
    throw err;
  }

  const ordersOk = Number(orders.data && orders.data.code) === 10000;
  const baseOk = Number(base.data && base.data.code) === 10000;
  const assetsOk = Number(assets.data && assets.data.code) === 10000;
  const ok = ordersOk && baseOk && assetsOk;

  return sanitizeStudentSnapshot({
    studentId,
    ok,
    error: ok
      ? null
      : `orders=${orders.data && orders.data.code} base=${base.data && base.data.code} assets=${assets.data && assets.data.code}`,
    orders: orders.data && orders.data.res,
    baseInfo: base.data && base.data.res,
    assets: assets.data && assets.data.res,
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cfg = getConfig();
  const envDiag = getEnvDiagnostics();
  const startedAt = new Date().toISOString();
  const siteRoot = cfg.siteRoot || repoRoot;

  console.log('[crm-bg] Starting local dashboard website refresh (no file sharing)...');
  console.log(`[crm-bg] Site root: ${siteRoot}`);
  console.log(
    `[crm-bg] .env loaded=${envDiag.envFileLoaded} bearerSet=${envDiag.bearerTokenSet} userIdSet=${envDiag.crmUserIdSet}`
  );

  const canRefreshNow = [
    'per-student orders (sanitized)',
    'per-student base_info lifecycle/age (no mobile/name)',
    'per-student asset enable/disable/expired counts',
    'QuickBI embed ticket gate (works_id lens + secondary; ticket value not stored)',
    'crm_live_overlay.js + crm_live_status.js website inputs',
  ];
  const stillExcelOnly = [
    'team KPIs / REPS_DATA / NEW_TARGETS in dashboard.js',
    'MTD timeline & pacing curves',
    'SOP compliance matrix workbook numbers',
    'English Club / Lens Student_Detail Excel sheets',
    'leads CSVs / uncovered leads datasets',
    'full QuickBI workbook row export (needs IT AccessKey or Puppeteer exporter)',
  ];

  if (args.dryRun) {
    const overlay = {
      ok: false,
      mode: 'crm_background_site_refresh',
      dryRun: true,
      refreshedAt: startedAt,
      authSource: null,
      kpiSource: 'master_excel_fallback',
      quickbi: {},
      students: { requested: 0, ok: 0, failed: 0, byId: {}, watchlistSource: 'dry-run' },
      canRefreshNow,
      stillExcelOnly,
      note: 'Dry run only — no CRM calls. Master pipeline remains KPI producer.',
    };
    const paths = writeSiteRefreshArtifacts({
      siteRoot,
      stateDir: cfg.stateDir,
      overlay,
      detail: { startedAt, dryRun: true, finishedAt: new Date().toISOString() },
    });
    console.log('[crm-bg] DRY-RUN wrote', paths.overlayPath);
    console.log('[crm-bg] DONE OK (dry-run)');
    process.exit(0);
  }

  let auth;
  try {
    auth = await resolveAuth(cfg);
  } catch (e) {
    if (e.code === 'MISSING_CREDENTIALS') {
      console.error(
        '[crm-bg] MISSING credentials:',
        [...requiredEnvNamesForPasswordLogin(), 'CRM_BEARER_TOKEN'].join(' / ')
      );
      process.exit(2);
    }
    console.error('[crm-bg] AUTH FAILED', e.code || e.message);
    process.exit(3);
  }

  console.log(`[crm-bg] Auth OK via ${auth.source}`);
  const cfgAuthed = { ...cfg, crmUserId: auth.crmUserId || cfg.crmUserId };

  const watch = resolveWatchlist(cfg, { repoRoot });
  console.log(
    `[crm-bg] Watchlist source=${watch.source} count=${watch.studentIds.length}${watch.capped ? ' (capped)' : ''}`
  );

  const quickbi = {};
  const worksPairs = [
    ['lens', cfg.quickbiWorksIdLens || cfg.quickbiWorksId],
    ['secondary', cfg.quickbiWorksIdSecondary],
  ].filter(([, id]) => Boolean(id));

  for (const [label, worksId] of worksPairs) {
    const ticket = await getQuickBiTicket(cfgAuthed, auth.token, worksId);
    quickbi[label] = sanitizeQuickBiTicket(label, worksId, ticket);
    console.log(
      `[crm-bg] quickbi/${label} code=${quickbi[label].code} hasTicket=${quickbi[label].hasTicket}`
    );
    if (isAuthFailure(ticket)) {
      console.error('[crm-bg] AUTH FAILED on quickbi ticket');
      process.exit(3);
    }
  }

  const byId = {};
  let okCount = 0;
  let failCount = 0;
  const delayMs = Math.max(0, Number(cfg.refreshDelayMs || 120));

  for (let i = 0; i < watch.studentIds.length; i++) {
    const studentId = watch.studentIds[i];
    try {
      const snap = await fetchStudentBundle(cfgAuthed, auth.token, studentId);
      byId[studentId] = snap;
      if (snap.ok) okCount += 1;
      else failCount += 1;
      console.log(
        `[crm-bg] student ${i + 1}/${watch.studentIds.length} id=${studentId} ok=${snap.ok}`
      );
    } catch (err) {
      if (err.code === 'AUTH_FAILED') {
        console.error('[crm-bg] AUTH FAILED mid-refresh');
        process.exit(3);
      }
      byId[studentId] = sanitizeStudentSnapshot({
        studentId,
        ok: false,
        error: err.message || 'fetch_failed',
        orders: null,
        baseInfo: null,
        assets: null,
      });
      failCount += 1;
      console.log(`[crm-bg] student id=${studentId} FAILED`);
    }
    if (delayMs && i + 1 < watch.studentIds.length) await sleep(delayMs);
  }

  const quickbiOk = Object.values(quickbi).every((q) => q && q.ok);
  const studentsOk = watch.studentIds.length === 0 ? true : okCount > 0;
  const overallOk = quickbiOk && studentsOk;

  const overlay = {
    ok: overallOk,
    mode: 'crm_background_site_refresh',
    refreshedAt: new Date().toISOString(),
    authSource: auth.source,
    kpiSource: 'master_excel_fallback',
    quickbi,
    students: {
      requested: watch.studentIds.length,
      ok: okCount,
      failed: failCount,
      watchlistSource: watch.source,
      byId,
    },
    canRefreshNow,
    stillExcelOnly,
    note:
      'Team KPIs stay on 51Talk_2Hourly_Master_Pipeline Excel path. This overlay refreshes CRM API + QuickBI ticket readiness for the local website only.',
  };

  const detail = {
    startedAt,
    finishedAt: new Date().toISOString(),
    ok: overallOk,
    authSource: auth.source,
    env: {
      bearerTokenSet: envDiag.bearerTokenSet,
      crmUserIdSet: envDiag.crmUserIdSet,
      envFileLoaded: envDiag.envFileLoaded,
    },
    watchlist: { source: watch.source, ids: watch.studentIds, capped: watch.capped },
    quickbi,
    studentsSummary: { ok: okCount, failed: failCount },
  };

  const paths = writeSiteRefreshArtifacts({
    siteRoot,
    stateDir: cfg.stateDir,
    overlay,
    detail,
  });

  // Also stamp heartbeat for schedulers that already watch heartbeat.json
  try {
    fs.mkdirSync(path.dirname(cfg.heartbeatFile), { recursive: true });
    fs.writeFileSync(
      cfg.heartbeatFile,
      JSON.stringify(
        {
          startedAt,
          finishedAt: detail.finishedAt,
          ok: overallOk,
          mode: 'crm_background_site_refresh',
          authSource: auth.source,
          quickbiOk,
          studentsOk: okCount,
          studentsFailed: failCount,
          overlayPath: paths.overlayPath,
          error: overallOk ? null : 'partial_or_empty_refresh',
        },
        null,
        2
      ),
      'utf8'
    );
  } catch (e) {
    console.warn('[crm-bg] heartbeat write skipped:', e.message);
  }

  console.log(`[crm-bg] Wrote overlay: ${paths.overlayPath}`);
  console.log(`[crm-bg] Wrote status:  ${paths.statusPath}`);
  console.log(`[crm-bg] Local detail:  ${paths.detailPath}`);
  if (overallOk) {
    console.log('[crm-bg] DONE OK — site CRM overlay refreshed (Master remains KPI fallback)');
    process.exit(0);
  }
  console.error('[crm-bg] DONE WITH ERRORS — overlay written; Master KPI path unchanged');
  process.exit(4);
}

main().catch((err) => {
  console.error('[crm-bg] FATAL', err);
  process.exit(4);
});
