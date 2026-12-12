'use strict';

/**
 * Chrome-free self-heal: if a fresh Area Expand-all xlsx sums to the latest known
 * Lens header (scrape debug / header_last), apply + publish. Used when Expand-all
 * DOM click fails every FastCashSync cycle.
 *
 *   node src/lens_cash_area_self_heal.js [--publish] [--header-cash=50722]
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { rootDir } = require('./config');
const { loadLive } = require('./patch_live_cash_headline');
const { applyFixtureToLive, writeLive, getEgyptDateParts } = require('./apply_lens_cash_fixture');
const {
  findFreshMatchingSalesExport,
  rowsToFixture,
  DOWNLOADS_DIR,
  exporterTargetDir,
  downloadWatchDirs,
} = require('./export_hierarchy_cash');

const STATE = path.join(rootDir, 'state');
const REPO = path.join(rootDir, '..');

function parseArgs(argv) {
  const get = (k, d) => {
    const hit = argv.find((a) => a.startsWith(k + '='));
    return hit ? hit.slice(k.length + 1) : d;
  };
  return {
    publish: argv.includes('--publish'),
    headerCash: get('--header-cash', ''),
    headerContracts: get('--header-contracts', ''),
    livePath: get('--live-file', path.join(REPO, 'live_crm_data.js')),
    maxAgeMs: Number(get('--max-age-ms', String(45 * 60 * 1000))) || 45 * 60 * 1000,
  };
}

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (_) {
    return null;
  }
}

function resolveHeader(args) {
  if (args.headerCash) {
    return {
      cash: Number(args.headerCash),
      contracts: args.headerContracts ? Number(args.headerContracts) : null,
      source: 'cli',
    };
  }
  const maxAge = args.maxAgeMs || 45 * 60 * 1000;
  const scrape = readJson(path.join(STATE, 'lens_cash_expand_scrape_debug.json')) || {};
  if (scrape.header && scrape.header.ok && scrape.header.cash) {
    const at = Date.parse(scrape.at || scrape.capturedAt || scrape.header.at || 0);
    if (at && Date.now() - at > maxAge) {
      console.error('[area-heal] scrape_debug header too old at=' + (scrape.at || scrape.capturedAt || ''));
    } else {
      return {
        cash: Number(scrape.header.cash),
        contracts: scrape.header.contracts != null ? Number(scrape.header.contracts) : null,
        source: 'scrape_debug',
      };
    }
  }
  const last = readJson(path.join(STATE, 'lens_cash_header_last.json')) || {};
  if (last.cash) {
    // Never treat a previous Area self-heal publish as a fresh Lens header target.
    if (last.mode === 'area_self_heal' || last.rowSource === 'area_xlsx_header_match') {
      console.error(
        '[area-heal] refuse recycled area_self_heal header_last cash=' +
          last.cash +
          ' (would re-publish stale Area xlsx as success)'
      );
      return null;
    }
    const at = Date.parse(last.at || 0);
    if (at && Date.now() - at > maxAge) {
      console.error('[area-heal] header_last too old at=' + last.at);
      return null;
    }
    return {
      cash: Number(last.cash),
      contracts: last.contracts != null ? Number(last.contracts) : null,
      source: 'header_last',
    };
  }
  return null;
}

function wipeBlocked(headerCash) {
  const lg = readJson(path.join(STATE, 'lens_cash_expand_all_last_good.json'));
  const prev = Number((lg && lg.header && lg.header.revenueCash) || 0);
  if (prev >= 5000 && headerCash < Math.max(1000, prev * 0.5)) {
    return { blocked: true, prev };
  }
  return { blocked: false, prev };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const header = resolveHeader(args);
  if (!header || !(header.cash > 0)) {
    console.error('[area-heal] no Lens header cash available');
    process.exit(2);
  }
  const wipe = wipeBlocked(header.cash);
  if (wipe.blocked) {
    console.error('[area-heal] wipe guard blocked header=' + header.cash + ' lastGood=' + wipe.prev);
    process.exit(3);
  }

  const scanDirs = [path.join(REPO, 'Data Center'), path.join(STATE, 'hierarchy_exports'), DOWNLOADS_DIR].concat(
    downloadWatchDirs(exporterTargetDir())
  );
  const matched = findFreshMatchingSalesExport(scanDirs, header.cash, { maxAgeMs: args.maxAgeMs });
  if (!matched || !matched.ok) {
    console.error('[area-heal] no Area xlsx with sumCash===' + header.cash + ' in last ' + args.maxAgeMs + 'ms');
    process.exit(4);
  }
  console.log('[area-heal] matched ' + matched.filePath + ' ss=' + matched.rows.length);
  try {
    const st = fs.statSync(matched.filePath);
    const ageMs = Date.now() - st.mtimeMs;
    if (ageMs > args.maxAgeMs) {
      console.error('[area-heal] REFUSE stale Area match older than maxAge fileAgeMs=' + ageMs);
      process.exit(5);
    }
  } catch (_) {}

  const built = rowsToFixture(header.cash, header.contracts, matched.rows);
  if (header.contracts != null && Number(built.sumContracts) !== Number(header.contracts)) {
    // Prefer header contracts on KPI; redistribute SS contracts proportionally via apply path
    console.log(
      '[area-heal] contracts sum ' +
        built.sumContracts +
        ' != header ' +
        header.contracts +
        ' — keeping header on fixture KPI and scaling SS contracts'
    );
    built.fixture.header.contracts = Number(header.contracts);
    const factor = Number(header.contracts) / Math.max(1, built.sumContracts);
    for (const t of built.fixture.hierarchy.teams) {
      for (const s of t.ss) s.contracts = Math.max(0, Math.round(Number(s.contracts || 0) * factor));
      t.contracts = t.ss.reduce((a, s) => a + s.contracts, 0);
    }
    let cNow = built.fixture.hierarchy.teams.reduce(
      (a, t) => a + t.ss.reduce((b, s) => b + s.contracts, 0),
      0
    );
    let diff = Number(header.contracts) - cNow;
    const flat = built.fixture.hierarchy.teams.flatMap((t) => t.ss);
    if (flat.length && diff !== 0) {
      flat.sort((a, b) => b.contracts - a.contracts);
      flat[0].contracts = Math.max(0, flat[0].contracts + diff);
    }
  }

  const liveObj = loadLive(args.livePath).live;
  const summary = applyFixtureToLive(liveObj, built.fixture, {
    sourceLabel: 'area_xlsx_header_match',
  });
  const stamp = getEgyptDateParts().timestamp;
  liveObj.meta = liveObj.meta || {};
  liveObj.meta.cashConsistent = true;
  liveObj.meta.ssScaledToHeader = false;
  liveObj.meta.ssHeaderConsistency =
    'Area Expand-all xlsx sum(SS) === Lens header (chrome-free self-heal)';
  liveObj.meta.cashHeadlineSource = 'area_xlsx_header_match';
  liveObj.meta.lensCashSyncedAt = stamp;
  liveObj.meta.sourceTimestamps = liveObj.meta.sourceTimestamps || {};
  liveObj.meta.sourceTimestamps.lensExcel = stamp;
  liveObj.meta.sourceTimestamps.lensExpandAll = stamp;
  liveObj.meta.lensHeaderCash = header.cash;
  liveObj.meta.lensExpandAllCash = header.cash;

  fs.writeFileSync(path.join(STATE, 'lens_cash_expand_all_live.json'), JSON.stringify(built.fixture, null, 2), 'utf8');
  fs.writeFileSync(path.join(STATE, 'lens_cash_expand_all_last_good.json'), JSON.stringify(built.fixture, null, 2), 'utf8');
  writeLive(args.livePath, liveObj);
  try {
    fs.unlinkSync(path.join(STATE, 'lens_cash_stale.json'));
  } catch (_) {}

  fs.writeFileSync(
    path.join(STATE, 'lens_cash_header_last.json'),
    JSON.stringify(
      {
        ok: true,
        mode: 'area_self_heal',
        rowSource: 'area_xlsx_header_match',
        at: new Date().toISOString(),
        cash: header.cash,
        contracts: header.contracts,
        file: matched.filePath,
        ssRows: matched.rows.length,
      },
      null,
      2
    ),
    'utf8'
  );

  console.log('[area-heal] applied ' + summary.revenueCash + ' / ' + summary.contracts);

  if (args.publish) {
    const light = path.join(rootDir, 'windows', 'Publish-LiveCrmHeadline.ps1');
    const r = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        light,
        '-RepoRoot',
        REPO,
        '-Message',
        'Area self-heal cash match ' + summary.revenueCash + ' / contracts ' + summary.contracts,
      ],
      { stdio: 'inherit' }
    );
    if (r.status !== 0) process.exit(r.status || 1);
  }
  console.log('[area-heal] DONE OK');
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error('[area-heal] FAIL: ' + e.message);
    process.exit(1);
  }
}

module.exports = { main };
