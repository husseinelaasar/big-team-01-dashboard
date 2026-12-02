'use strict';

/**
 * Apply ME Lens Expand-all cash fixture onto live_crm_data.js (website publish input).
 * Does not need Chrome. Prefer full Master republish when available; this closes
 * the known undercount (e.g. $439 vs Expand-all $18,240) without screenshot handoffs.
 *
 * Usage:
 *   node src/apply_lens_cash_fixture.js [--live=../live_crm_data.js] [--fixture=../fixtures/lens_cash_achievement_2026-12-02.json]
 */

const fs = require('fs');
const path = require('path');
const { rootDir } = require('./config');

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
  const text = fs.readFileSync(filePath, 'utf8');
  const m = text.match(/window\.__LIVE_CRM_DATA__\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
  if (!m) throw new Error('Could not parse __LIVE_CRM_DATA__ from ' + filePath);
  return JSON.parse(m[1]);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(args.live)) throw new Error('Missing live file: ' + args.live);
  if (!fs.existsSync(args.fixture)) throw new Error('Missing fixture: ' + args.fixture);

  const live = loadLive(args.live);
  const fixture = JSON.parse(fs.readFileSync(args.fixture, 'utf8'));
  const hdr = fixture.header;

  const ssMap = new Map();
  const teamMap = new Map();
  for (const team of fixture.hierarchy.teams) {
    teamMap.set(team.teamCode, team);
    for (const ss of team.ss) ssMap.set(normName(ss.name), ss);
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
  live.kpis.avgTicket = hdr.unitPrice;
  live.kpis.sectorAchPct = live.kpis.totalTarget
    ? Math.round((live.kpis.totalCash / live.kpis.totalTarget) * 1000) / 10
    : 0;
  const bm = Number(live.pacingCurve?.[String(live.kpis.dayOfMonth || 2)] ?? 6.5);
  live.kpis.expectedPctByToday = bm;
  live.kpis.paceDeltaPct = Math.round((live.kpis.sectorAchPct - bm) * 10) / 10;

  live.meta.lensExpandAllReconciled = true;
  live.meta.lensExpandAllCash = hdr.revenueCash;
  live.meta.lensExpandAllContracts = hdr.contracts;
  live.meta.lensExpandAllSource = path.relative(repoRoot, args.fixture);
  live.meta.reconcileNote =
    'Cash/contracts from ME Lens Expand-all fixture; targets may still be pending; prefer full Master republish when ready.';

  // Reconcile MTD curve so cumCash matches Individuals totalCash (DL-3).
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
      const priorCum = Math.max(0, total - Math.max(today, last.dailyCash || 0));
      // Prefer todayCash when present; else keep last daily and back into prior cum.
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

  fs.writeFileSync(
    args.live,
    'window.__LIVE_CRM_DATA__ = ' + JSON.stringify(live) + ';\n',
    'utf8'
  );
  console.log(`[lens-apply] Wrote ${args.live}`);
  console.log(`[lens-apply] totalCash=${hdr.revenueCash} contracts=${hdr.contracts} repsPatched=${ssMap.size}`);
  console.log('[lens-apply] DONE OK — merge/publish to master for GitHub Pages');
}

main();
