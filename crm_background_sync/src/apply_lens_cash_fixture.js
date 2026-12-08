'use strict';

/**
 * Apply ME Lens Expand-all cash fixture onto live_crm_data.js (website publish input).
 * Writes consistent kpis + per-SS reps so sum(reps.cash) === header REVENUE CASH.
 *
 * Usage:
 *   node src/apply_lens_cash_fixture.js [--live=../live_crm_data.js] [--fixture=...]
 */

const fs = require('fs');
const path = require('path');
const { rootDir } = require('./config');
const { loadLiveCrm, writeLiveCrm } = require('./live_crm_io');
const { ensureDecCashTargets } = require('./restore_dec_cash_targets');

const repoRoot = path.join(rootDir, '..');

function parseArgs(argv) {
  const out = {
    live: path.join(repoRoot, 'live_crm_data.js'),
    fixture: path.join(rootDir, 'fixtures', 'lens_cash_achievement_2026-12-02.json'),
  };
  for (const a of argv) {
    if (a.startsWith('--live=')) out.live = path.resolve(a.slice(7));
    if (a.startsWith('--fixture=')) out.fixture = path.resolve(a.slice(10));
  }
  return out;
}

function normName(n) {
  let s = String(n || '').toLowerCase();
  if (s.startsWith('egss-')) s = s.slice(5);
  return s.replace(/[^a-z0-9]/g, '');
}

function loadLive(filePath) {
  return loadLiveCrm(filePath).live;
}

/** Africa/Cairo calendar stamp so today/tomorrow BM labels stay on the real day. */
function getEgyptDateParts(dateObj = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(dateObj).map((p) => [p.type, p.value]));
  const year = parseInt(parts.year, 10);
  const month = parseInt(parts.month, 10);
  const day = parseInt(parts.day, 10);
  const daysInMonth = new Date(year, month, 0).getDate();
  const ymd = `${parts.year}-${parts.month}-${parts.day}`;
  const yestObj = new Date(dateObj.getTime() - 86400000);
  const yParts = Object.fromEntries(fmt.formatToParts(yestObj).map((p) => [p.type, p.value]));
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return {
    year,
    month,
    day,
    daysInMonth,
    ymd,
    yesterdayYmd: `${yParts.year}-${yParts.month}-${yParts.day}`,
    monthStart: `${parts.year}-${parts.month}-01`,
    monthLabel: `${monthNames[month - 1]} ${year}`,
    monthShort: shortMonths[month - 1],
    timestamp: `${ymd} ${parts.hour}:${parts.minute}:${parts.second}`,
  };
}

function stampEgyptCalendar(live, dateObj = new Date()) {
  const d = getEgyptDateParts(dateObj);
  if (!live.meta) live.meta = {};
  if (!live.kpis) live.kpis = {};
  live.meta.ymd = d.ymd;
  live.meta.yesterdayYmd = d.yesterdayYmd;
  live.meta.monthStart = d.monthStart;
  live.meta.dayOfMonth = d.day;
  live.meta.daysInMonth = d.daysInMonth;
  live.meta.year = d.year;
  live.meta.monthNum = d.month;
  live.meta.monthLabel = d.monthLabel;
  live.meta.monthShort = d.monthShort;
  live.meta.generatedAt = d.timestamp;
  live.kpis.dayOfMonth = d.day;
  live.kpis.daysInMonth = d.daysInMonth;
  const curve = live.pacingCurve || {};
  const bm = Number(curve[String(d.day)] ?? curve[d.day] ?? live.kpis.expectedPctByToday ?? 0);
  if (Number.isFinite(bm) && bm > 0) {
    live.kpis.expectedPctByToday = bm;
    if (live.kpis.sectorAchPct != null) {
      live.kpis.paceDeltaPct = Math.round((Number(live.kpis.sectorAchPct) - bm) * 10) / 10;
    }
  }
  return d;
}

/**
 * Mutates `live` in place from an Expand-all fixture. Throws on checksum fail.
 * @param {object} live
 * @param {object} fixture
 * @param {{ sourceLabel?: string }} [opts]
 */
function applyFixtureToLive(live, fixture, opts = {}) {
  if (!live.kpis) live.kpis = {};
  if (!live.meta) live.meta = {};
  // Refresh calendar BEFORE BM math so day N / N+1 use Cairo today, not a stale CRM stamp.
  stampEgyptCalendar(live);
  const hdr = fixture.header;
  if (!hdr || hdr.revenueCash == null) {
    throw new Error('Fixture missing header.revenueCash');
  }

  const ssMap = new Map();
  const teamMap = new Map();
  for (const team of (fixture.hierarchy && fixture.hierarchy.teams) || []) {
    teamMap.set(team.teamCode, team);
    for (const ss of team.ss || []) ssMap.set(normName(ss.name), ss);
  }

  for (const r of live.reps || []) {
    const hit = ssMap.get(normName(r.name));
    if (hit) {
      r.cash = hit.revenueCash;
      r.contracts = hit.contracts;
      r.orders = hit.contracts;
    } else {
      r.cash = 0;
      r.contracts = 0;
      r.orders = 0;
    }
    r.officialAch = r.target ? Math.round((r.cash / r.target) * 1000) / 10 : 0;
  }

  for (const [code, td] of Object.entries(live.officialTeamsData || {})) {
    const team = teamMap.get(code);
    if (team) {
      td.cash = team.revenueCash;
      td.gross = team.revenueCash;
      td.contracts = team.contracts;
    } else {
      td.cash = 0;
      td.gross = 0;
      td.contracts = 0;
    }
    td.officialAch = td.target ? Math.round((td.cash / td.target) * 1000) / 10 : 0;
  }

  for (const row of live.teamLeaderboard || []) {
    const team = teamMap.get(row.team);
    if (team) {
      row.cash = team.revenueCash;
      row.contracts = team.contracts;
    } else {
      row.cash = 0;
      row.contracts = 0;
    }
    row.officialAch = row.target ? Math.round((row.cash / row.target) * 1000) / 10 : 0;
  }

  live.kpis.totalCash = hdr.revenueCash;
  live.kpis.totalContracts = hdr.contracts;
  if (hdr.unitPrice != null) live.kpis.avgTicket = hdr.unitPrice;
  else if (hdr.contracts) {
    live.kpis.avgTicket = Math.round(hdr.revenueCash / hdr.contracts);
  }
  live.kpis.sectorAchPct = live.kpis.totalTarget
    ? Math.round((live.kpis.totalCash / live.kpis.totalTarget) * 1000) / 10
    : 0;
  const bm = Number(live.pacingCurve?.[String(live.kpis.dayOfMonth || 2)] ?? 6.5);
  live.kpis.expectedPctByToday = bm;
  live.kpis.paceDeltaPct = Math.round((live.kpis.sectorAchPct - bm) * 10) / 10;

  // Consistent Expand-all apply — clear any split headline markers.
  live.meta.lensExpandAllReconciled = true;
  live.meta.lensExpandAllCash = hdr.revenueCash;
  live.meta.lensExpandAllContracts = hdr.contracts;
  live.meta.lensHeaderCash = hdr.revenueCash;
  live.meta.lensHeaderContracts = hdr.contracts;
  live.meta.cashHeadlineSource = 'lens_expand_all_dom';
  delete live.meta.cashHeadlineNote;
  live.meta.lensExpandAllSource =
    opts.sourceLabel ||
    (fixture.source ? String(fixture.source) : 'expand_all_fixture');
  live.meta.reconcileNote =
    'Cash/contracts from ME Lens Expand-all (header === sum SS). No headline-only split.';
  live.meta.cashConsistent = true;

  const mtd = live.mtdTimeline || [];
  if (mtd.length) {
    const total = hdr.revenueCash;
    const today = Number(live.kpis.todayCash) || 0;
    if (mtd.length === 1) {
      mtd[0].dailyCash = total;
      mtd[0].cumCash = total;
      mtd[0].dailyContracts = hdr.contracts;
      mtd[0].cumContracts = hdr.contracts;
    } else {
      const prev = mtd[mtd.length - 2];
      const last = mtd[mtd.length - 1];
      if (today > 0 && today <= total) {
        prev.cumCash = total - today;
        if (mtd.length === 2) prev.dailyCash = prev.cumCash;
        last.dailyCash = today;
        last.cumCash = total;
      } else {
        last.cumCash = total;
        last.dailyCash = Math.max(0, total - Number(prev.cumCash || 0));
      }
      last.cumContracts = hdr.contracts;
    }
    live.meta.mtdTimelineReconciledToLensCash = true;
  }

  const sumCash = (live.reps || []).reduce((a, r) => a + (r.cash || 0), 0);
  const sumContracts = (live.reps || []).reduce((a, r) => a + (r.contracts || 0), 0);
  if (sumCash !== hdr.revenueCash || sumContracts !== hdr.contracts) {
    throw new Error(`Checksum fail sumCash=${sumCash} sumContracts=${sumContracts}`);
  }

  // Expand-all must never leave ACH% at 0 because targets were wiped (seen after PR #16).
  const targetsGuard = ensureDecCashTargets(live);
  if (targetsGuard.applied) {
    live.meta.decCashTargetsReappliedAfterExpandAll = true;
  }

  return {
    revenueCash: hdr.revenueCash,
    contracts: hdr.contracts,
    ssPatched: ssMap.size,
    sumCash,
    sumContracts,
    targetsGuard,
  };
}

function writeLive(filePath, live) {
  // Always write JS + sibling live_crm_snapshot.json so cash-consistency can
  // read canonical JSON after obfuscator breaks the JS wrapper.
  return writeLiveCrm(filePath, live);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const snapSibling = path.join(path.dirname(args.live), 'live_crm_snapshot.json');
  if (!fs.existsSync(args.live) && !fs.existsSync(snapSibling)) {
    throw new Error('Missing live file: ' + args.live + ' (and no ' + snapSibling + ')');
  }
  if (!fs.existsSync(args.fixture)) throw new Error('Missing fixture: ' + args.fixture);

  const live = loadLive(args.live);
  const fixture = JSON.parse(fs.readFileSync(args.fixture, 'utf8'));
  const summary = applyFixtureToLive(live, fixture, {
    sourceLabel: path.relative(repoRoot, args.fixture),
  });
  const wrote = writeLive(args.live, live);
  console.log(`[lens-apply] Wrote ${wrote.livePath}`);
  console.log(`[lens-apply] Wrote snapshot ${wrote.snapshotPath}`);
  console.log(
    `[lens-apply] totalCash=${summary.revenueCash} contracts=${summary.contracts} repsPatched=${summary.ssPatched}`
  );
  console.log('[lens-apply] DONE OK — merge/publish to master for GitHub Pages');
}

module.exports = {
  applyFixtureToLive,
  stampEgyptCalendar,
  getEgyptDateParts,
  loadLive,
  writeLive,
  normName,
  parseArgs,
};

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error('[lens-apply] FAIL: ' + e.message);
    process.exit(1);
  }
}
