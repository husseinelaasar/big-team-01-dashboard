'use strict';

/**
 * Watchdog: if published Pages/live cash is older than ~20 min vs Lens truth
 * (header last scrape, Area xlsx, or last_good), try self-heal publish without
 * depending on Disabled 51Talk_ExpandAll_Master_Publish.
 *
 * Also compares disk live_crm generatedAt to the live GitHub Pages stamp so a
 * failed git push (diverged feature branch) cannot look "fresh" just because
 * local meta was rewritten.
 *
 * Usage:
 *   node src/lens_pages_stale_watchdog.js [--max-age-min=20] [--alert-age-min=30] [--publish]
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawnSync } = require('child_process');
const { rootDir } = require('./config');
const { loadLive } = require('./patch_live_cash_headline');

const STATE = path.join(rootDir, 'state');
const REPO = path.join(rootDir, '..');
const DEFAULT_PAGES_URL =
  'https://husseinelaasar.github.io/big-team-01-dashboard/live_crm_data.js';

function parseArgs(argv) {
  const get = (k, d) => {
    const hit = argv.find((a) => a.startsWith(k + '='));
    return hit ? hit.slice(k.length + 1) : d;
  };
  return {
    maxAgeMin: Number(get('--max-age-min', '20')) || 20,
    alertAgeMin: Number(get('--alert-age-min', '30')) || 30,
    publish: argv.includes('--publish'),
    livePath: get('--live-file', path.join(REPO, 'live_crm_data.js')),
    pagesUrl: get('--pages-url', DEFAULT_PAGES_URL),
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

function parseLiveSnippet(text) {
  const generatedAt = (String(text).match(/"generatedAt":"([^"]+)/) || [])[1] || null;
  const totalCash = Number((String(text).match(/"totalCash":(\d+)/) || [])[1] || 0);
  const sectorAchPct = Number((String(text).match(/"sectorAchPct":([0-9.]+)/) || [])[1] || 0);
  return { generatedAt, totalCash, sectorAchPct };
}

function fetchText(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'Cache-Control': 'no-cache' } }, (res) => {
      if (res.statusCode && res.statusCode >= 400) {
        reject(new Error('HTTP ' + res.statusCode));
        res.resume();
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs || 20000, () => {
      req.destroy(new Error('timeout'));
    });
  });
}

function writeAlert(payload) {
  const scratchDir = path.join(REPO, 'scratch');
  try {
    fs.mkdirSync(scratchDir, { recursive: true });
  } catch (_) {}
  const alertPath = path.join(scratchDir, 'stale_alert.json');
  fs.writeFileSync(alertPath, JSON.stringify(payload, null, 2), 'utf8');
  return alertPath;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const live = loadLive(args.livePath).live;
  const meta = (live && live.meta) || {};
  const syncedAt =
    meta.lensCashSyncedAt ||
    (meta.sourceTimestamps && meta.sourceTimestamps.lensExpandAll) ||
    meta.generatedAt;
  const diskAgeMin = ageMinFromStamp(syncedAt);
  const diskCash = Number(live.kpis && live.kpis.totalCash) || 0;

  const scrape = readJson(path.join(STATE, 'lens_cash_expand_scrape_debug.json')) || {};
  const headerLast = readJson(path.join(STATE, 'lens_cash_header_last.json')) || {};
  const lensCash = Number((scrape.header && scrape.header.cash) || headerLast.cash || diskCash);
  const lensContracts = Number(
    (scrape.header && scrape.header.contracts) ||
      headerLast.contracts ||
      (live.kpis && live.kpis.totalContracts) ||
      0
  );

  let pagesRemote = { generatedAt: null, totalCash: 0, sectorAchPct: 0, error: null };
  try {
    const body = await fetchText(args.pagesUrl, 20000);
    pagesRemote = Object.assign({ error: null }, parseLiveSnippet(body));
  } catch (e) {
    pagesRemote.error = e.message || String(e);
  }

  const pagesStamp = pagesRemote.generatedAt;
  const pagesAgeMin = ageMinFromStamp(pagesStamp);
  const pagesCash = pagesRemote.totalCash || diskCash;
  const diskVsPagesLagMin =
    syncedAt && pagesStamp && syncedAt !== pagesStamp
      ? Math.round((ageMinFromStamp(pagesStamp) - ageMinFromStamp(syncedAt)) * 10) / 10
      : 0;

  const cashGap = lensCash - pagesCash;
  const staleByAge = pagesAgeMin > args.maxAgeMin || diskAgeMin > args.maxAgeMin;
  const staleByGap = lensCash > 0 && pagesCash > 0 && pagesCash !== lensCash;
  const staleByUnpublished = Boolean(syncedAt && pagesStamp && syncedAt !== pagesStamp && diskCash === pagesCash);
  const stale = staleByAge || staleByGap || staleByUnpublished;

  const report = {
    at: new Date().toISOString(),
    diskCash,
    pagesCash,
    lensCash,
    lensContracts,
    syncedAt,
    pagesGeneratedAt: pagesStamp,
    diskAgeMin: Math.round(diskAgeMin * 10) / 10,
    pagesAgeMin: Math.round(pagesAgeMin * 10) / 10,
    diskVsPagesLagMin,
    maxAgeMin: args.maxAgeMin,
    alertAgeMin: args.alertAgeMin,
    stale,
    staleByAge,
    staleByGap,
    staleByUnpublished,
    gap: cashGap,
    pagesFetchError: pagesRemote.error,
  };
  fs.writeFileSync(path.join(STATE, 'lens_pages_watchdog_last.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log('[watchdog] ' + JSON.stringify(report));

  const alertWorthy =
    pagesAgeMin > args.alertAgeMin || staleByGap || staleByUnpublished || diskAgeMin > args.alertAgeMin;
  if (alertWorthy) {
    const alertPath = writeAlert({
      stale: true,
      checkedAtCairo: new Date().toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }),
      reason: staleByGap
        ? 'pages_cash_ne_lens'
        : staleByUnpublished
          ? 'disk_stamp_ahead_of_pages_publish_failed'
          : 'generatedAt_older_than_alert_age',
      disk: { generatedAt: syncedAt, totalCash: diskCash },
      pages: { generatedAt: pagesStamp, totalCash: pagesCash, sectorAchPct: pagesRemote.sectorAchPct },
      lens: { cash: lensCash, contracts: lensContracts },
      agesMin: { disk: report.diskAgeMin, pages: report.pagesAgeMin },
      suggestedChannels: ['Cursor chat / Project', 'DingTalk to Hussein (manual only — do not auto-send)'],
      autoSend: false,
    });
    console.log('[watchdog] wrote alert ' + alertPath);
  }

  if (!report.stale) {
    console.log('[watchdog] OK — Pages fresh vs Lens');
    process.exit(0);
  }

  console.log(
    '[watchdog] STALE — pagesAgeMin=' +
      report.pagesAgeMin +
      ' diskAgeMin=' +
      report.diskAgeMin +
      ' gap=' +
      report.gap +
      ' unpublished=' +
      staleByUnpublished +
      ' — triggering FastCashSync self-heal'
  );
  // Alert file for dashboard / operators (no DingTalk from publish path)
  fs.writeFileSync(
    path.join(STATE, 'lens_cash_stale.json'),
    JSON.stringify(
      {
        stale: true,
        since: pagesStamp || syncedAt || report.at,
        reason:
          'watchdog: Pages older than ' +
          args.maxAgeMin +
          'm or cash!=Lens header or disk unpublished vs Pages',
        pagesCash,
        lensCash,
        pagesAgeMin: report.pagesAgeMin,
        diskAgeMin: report.diskAgeMin,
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
  main().catch((e) => {
    console.error('[watchdog] FAIL: ' + e.message);
    process.exit(1);
  });
}

module.exports = { ageMinFromStamp, parseLiveSnippet };
