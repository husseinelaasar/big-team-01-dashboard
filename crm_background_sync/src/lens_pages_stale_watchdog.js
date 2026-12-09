'use strict';

/**
 * Watchdog: if published Pages/live cash is older than ~20 min vs Lens truth
 * (header last scrape, Area xlsx, or last_good), try self-heal publish without
 * depending on Disabled 51Talk_ExpandAll_Master_Publish.
 *
 * Usage:
 *   node src/lens_pages_stale_watchdog.js [--max-age-min=20] [--publish]
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { rootDir } = require('./config');
const { loadLive } = require('./patch_live_cash_headline');
const { findFreshMatchingSalesExport, DOWNLOADS_DIR, exporterTargetDir, downloadWatchDirs } = require('./export_hierarchy_cash');

const STATE = path.join(rootDir, 'state');
const REPO = path.join(rootDir, '..');

function parseArgs(argv) {
  const get = (k, d) => {
    const hit = argv.find((a) => a.startsWith(k + '='));
    return hit ? hit.slice(k.length + 1) : d;
  };
  return {
    maxAgeMin: Number(get('--max-age-min', '20')) || 20,
    publish: argv.includes('--publish'),
    livePath: get('--live-file', path.join(REPO, 'live_crm_data.js')),
  };
}

function ageMinFromStamp(stamp) {
  if (!stamp) return Infinity;
  // Accept "YYYY-MM-DD HH:mm:ss" Cairo wall or ISO
  const s = String(stamp).trim();
  let d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + '+02:00');
  if (Number.isNaN(d.getTime())) d = new Date(s);
  if (Number.isNaN(d.getTime())) return Infinity;
  return (Date.now() - d.getTime()) / 60000;
}

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (_) {
    return null;
  }
}

function newestAreaHintCash() {
  const matched = findFreshMatchingSalesExport(
    [path.join(REPO, 'Data Center'), path.join(STATE, 'hierarchy_exports'), DOWNLOADS_DIR].concat(
      downloadWatchDirs(exporterTargetDir())
    ),
    null,
    { maxAgeMs: 6 * 60 * 60 * 1000 }
  );
  // findFreshMatchingSalesExport requires headerCash match — use direct newest parse via list
  // Fallback: header_last + scrape debug
  return null;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const live = loadLive(args.livePath).live;
  const meta = (live && live.meta) || {};
  const syncedAt = meta.lensCashSyncedAt || (meta.sourceTimestamps && meta.sourceTimestamps.lensExpandAll) || meta.generatedAt;
  const ageMin = ageMinFromStamp(syncedAt);
  const pagesCash = Number(live.kpis && live.kpis.totalCash) || 0;

  const scrape = readJson(path.join(STATE, 'lens_cash_expand_scrape_debug.json')) || {};
  const headerLast = readJson(path.join(STATE, 'lens_cash_header_last.json')) || {};
  const lensCash = Number(
    (scrape.header && scrape.header.cash) || headerLast.cash || pagesCash
  );
  const lensContracts = Number(
    (scrape.header && scrape.header.contracts) || headerLast.contracts || (live.kpis && live.kpis.totalContracts) || 0
  );

  const report = {
    at: new Date().toISOString(),
    pagesCash,
    lensCash,
    lensContracts,
    syncedAt,
    ageMin: Math.round(ageMin * 10) / 10,
    maxAgeMin: args.maxAgeMin,
    stale: ageMin > args.maxAgeMin || (lensCash > 0 && pagesCash > 0 && pagesCash !== lensCash),
    gap: lensCash - pagesCash,
  };
  fs.writeFileSync(path.join(STATE, 'lens_pages_watchdog_last.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log('[watchdog] ' + JSON.stringify(report));

  if (!report.stale) {
    console.log('[watchdog] OK — Pages fresh vs Lens');
    process.exit(0);
  }

  console.log(
    '[watchdog] STALE — ageMin=' +
      report.ageMin +
      ' gap=' +
      report.gap +
      ' — triggering FastCashSync self-heal'
  );
  // Alert file for dashboard / operators (no DingTalk from publish path)
  fs.writeFileSync(
    path.join(STATE, 'lens_cash_stale.json'),
    JSON.stringify(
      {
        stale: true,
        since: syncedAt || report.at,
        reason: 'watchdog: Pages older than ' + args.maxAgeMin + 'm or cash!=Lens header',
        pagesCash,
        lensCash,
        ageMin: report.ageMin,
      },
      null,
      2
    ),
    'utf8'
  );

  if (!args.publish) {
    console.log('[watchdog] pass --publish to run Lens header sync now');
    process.exit(2);
  }

  const wrapper = path.join(rootDir, 'windows', 'Run-LensCashHeaderSync.ps1');
  const r = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', wrapper, '-ForceClearRunLock'],
    { cwd: REPO, stdio: 'inherit' }
  );
  process.exit(r.status == null ? 1 : r.status);
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error('[watchdog] FAIL: ' + e.message);
    process.exit(1);
  }
}

module.exports = { ageMinFromStamp };
