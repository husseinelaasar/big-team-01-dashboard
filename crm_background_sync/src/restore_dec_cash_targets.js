'use strict';

/**
 * Re-apply December SS cash targets onto live without changing cash/contracts.
 * Used when Expand-all / Excel publish wiped totalTarget to 0.
 *
 *   node src/restore_dec_cash_targets.js [--live=../live_crm_data.js] [--targets=fixtures/dec_2026_cash_targets.json]
 */

const fs = require('fs');
const path = require('path');
const { rootDir } = require('./config');
const { loadLiveCrm, writeLiveCrm } = require('./live_crm_io');

const repoRoot = path.join(rootDir, '..');

function normName(n) {
  let s = String(n || '').toLowerCase();
  if (s.startsWith('egss-')) s = s.slice(5);
  return s.replace(/[^a-z0-9]/g, '');
}

function parseArgs(argv) {
  const get = (k, d) => {
    const hit = argv.find((a) => a.startsWith(k + '='));
    return hit ? path.resolve(hit.slice(k.length + 1)) : d;
  };
  return {
    live: get('--live', path.join(repoRoot, 'live_crm_data.js')),
    targets: get(
      '--targets',
      path.join(rootDir, 'fixtures', 'dec_2026_cash_targets.json')
    ),
  };
}

function applyDecCashTargets(live, targets) {
  if (!live.kpis) live.kpis = {};
  if (!live.meta) live.meta = {};
  const cashBefore = Number(live.kpis.totalCash);
  const contractsBefore = live.kpis.totalContracts;

  const repMap = new Map();
  for (const r of targets.reps || []) repMap.set(normName(r.name), r);
  const teamMap = targets.officialTeamsData || {};
  const lbMap = new Map(
    (targets.teamLeaderboard || []).map((row) => [row.team, row])
  );

  let repsPatched = 0;
  for (const r of live.reps || []) {
    const hit = repMap.get(normName(r.name));
    if (!hit || hit.target == null) continue;
    r.target = hit.target;
    r.exactTarget = hit.exactTarget != null ? hit.exactTarget : hit.target;
    const t = Number(r.target) || 0;
    r.officialAch = t ? Math.round((Number(r.cash || 0) / t) * 1000) / 10 : 0;
    repsPatched += 1;
  }

  for (const [code, td] of Object.entries(live.officialTeamsData || {})) {
    const src = teamMap[code];
    if (!src || src.target == null) continue;
    td.target = src.target;
    const t = Number(td.target) || 0;
    td.officialAch = t ? Math.round((Number(td.cash || 0) / t) * 1000) / 10 : 0;
  }

  for (const row of live.teamLeaderboard || []) {
    const src = lbMap.get(row.team);
    if (!src || src.target == null) continue;
    row.target = src.target;
    const t = Number(row.target) || 0;
    row.officialAch = t ? Math.round((Number(row.cash || 0) / t) * 1000) / 10 : 0;
  }
  if (Array.isArray(live.teamLeaderboard)) {
    live.teamLeaderboard.sort(
      (a, b) =>
        (Number(b.officialAch || 0) - Number(a.officialAch || 0)) ||
        (Number(b.cash || 0) - Number(a.cash || 0))
    );
  }

  const totalTarget = Number(
    targets.totalTarget != null
      ? targets.totalTarget
      : (live.reps || []).reduce((a, r) => a + Number(r.target || 0), 0)
  );
  live.kpis.totalTarget = totalTarget;
  const cash = Number(live.kpis.totalCash) || 0;
  live.kpis.sectorAchPct = totalTarget
    ? Math.round((cash / totalTarget) * 1000) / 10
    : 0;
  const dayNum = Number(live.kpis.dayOfMonth || (live.meta && live.meta.dayOfMonth) || 0);
  const daysInMonth = Number(live.kpis.daysInMonth || (live.meta && live.meta.daysInMonth) || 31);
  const daysRemaining = Math.max(1, Number(live.kpis.daysRemaining || (daysInMonth - dayNum + 1) || 1));
  const curveVal = dayNum && live.pacingCurve
    ? Number(live.pacingCurve[dayNum] ?? live.pacingCurve[String(dayNum)] ?? 0)
    : 0;
  const bm = curveVal > 0 ? curveVal : Number(live.kpis.expectedPctByToday || 0);
  live.kpis.expectedPctByToday = bm;
  live.kpis.paceDeltaPct = Math.round((live.kpis.sectorAchPct - bm) * 10) / 10;
  live.kpis.cashRemaining = Math.max(0, Math.round(totalTarget - cash));
  live.kpis.dailyPaceNeeded = live.kpis.cashRemaining > 0
    ? Math.round(live.kpis.cashRemaining / daysRemaining)
    : 0;
  live.kpis.cashTargetsPending = false;

  const reps = live.reps || [];
  if (Array.isArray(live.recommendations)) {
    const stamp = String((live.meta && live.meta.generatedAt) || '').replace(/[-: ]/g, '').slice(0, 14) || undefined;
    const prevTime = live.recommendations[0] && live.recommendations[0].time;
    const timeVal = stamp || prevTime || '';
    const diffPp = Number(live.kpis.paceDeltaPct || 0);
    const recs = [];
    if (diffPp >= 0) {
      recs.push({
        type: 'success',
        icon: '🟢',
        title: `Sector AHEAD of Pace (+${diffPp}pp)`,
        detail: `MTD Cash $${Math.round(cash).toLocaleString()} (${live.kpis.sectorAchPct.toFixed(1)}%) beats Day ${dayNum} benchmark ${bm.toFixed(1)}%. Keep closing!`,
        time: timeVal,
      });
    } else {
      recs.push({
        type: 'danger',
        icon: '🔴',
        title: `Pacing Gap (${diffPp}pp vs Day ${dayNum})`,
        detail: `MTD Cash $${Math.round(cash).toLocaleString()} (${live.kpis.sectorAchPct.toFixed(1)}%) vs Day ${dayNum} expected ${bm.toFixed(1)}%. Need $${Math.round(live.kpis.dailyPaceNeeded).toLocaleString()}/day across ${daysRemaining} days left.`,
        time: timeVal,
      });
    }
    const bottomReps = [...reps]
      .sort((a, b) => Number(a.officialAch || 0) - Number(b.officialAch || 0))
      .slice(0, 5)
      .map(r => `${r.name} (${Number(r.officialAch || 0).toFixed(1)}%)`)
      .join(', ');
    if (bottomReps) {
      recs.push({
        type: 'action',
        icon: '📋',
        title: 'Priority Coaching Focus (Lowest Ach%)',
        detail: `${bottomReps}. Review pending deals, uncovered leads, and daily call efficiency.`,
        time: timeVal,
      });
    }
    const topStars = [...reps]
      .sort((a, b) => (Number(b.cash || 0) - Number(a.cash || 0)) || (Number(b.officialAch || 0) - Number(a.officialAch || 0)))
      .slice(0, 3)
      .filter(r => Number(r.cash || 0) > 0);
    if (topStars.length > 0) {
      recs.push({
        type: 'success',
        icon: '⭐',
        title: `Top ${topStars.length} Revenue Leaders MTD`,
        detail: topStars.map(r => `${r.name} ($${Math.round(Number(r.cash || 0)).toLocaleString()} | ${Number(r.officialAch || 0).toFixed(1)}%)`).join(', ') + '.',
        time: timeVal,
      });
    }
    const upgradeTotal = Number(live.kpis.upgradeM2Total || 0);
    const upgradeBase = Number(live.kpis.upgradeBaseTotal || 0);
    if (upgradeBase > 0) {
      const upgGoal20 = Math.ceil(upgradeBase * 0.2);
      const upgGap = Math.max(0, upgGoal20 - upgradeTotal);
      const upgRate = ((upgradeTotal / upgradeBase) * 100).toFixed(1);
      recs.push({
        type: upgGap === 0 ? 'success' : 'action',
        icon: '🎯',
        title: upgGap === 0 ? 'Upgrade M2 20% Goal Achieved!' : `Upgrade M2: Need ${upgGap} more renewals (20% Goal)`,
        detail: `Current M-2 Cumulative: ${upgradeTotal}/${upgradeBase} (${upgRate}%). 20% target = ${upgGoal20} (18% floor = ${Math.ceil(upgradeBase * 0.18)}).`,
        time: timeVal,
      });
    } else {
      recs.push({
        type: 'action',
        icon: '🎯',
        title: `Upgrade M2 Tracking: ${upgradeTotal} Renewals MTD`,
        detail: `M-2 upgrade renewals logged MTD: ${upgradeTotal}. Sync full upgrade base to compute 20% target.`,
        time: timeVal,
      });
    }
    if (Number(live.kpis.unprocessedCount || 0) > 0) {
      recs.push({
        type: 'action',
        icon: '⏳',
        title: `${live.kpis.unprocessedCount} Unprocessed Orders ($${Math.round(Number(live.kpis.unprocessedUsd || 0)).toLocaleString()})`,
        detail: 'Active orders in CRM deal_order_new awaiting processing/confirmation. Clear immediately to lock revenue!',
        time: timeVal,
      });
    }
    live.recommendations = recs;
  }

  live.meta.CASH_TARGETS_PENDING = false;
  live.meta.cashTargetsPending = false;
  live.meta.decCashTargetsRestored = true;
  live.meta.decCashTargetsSource =
    targets.source || path.basename(String(targets.month || 'dec_targets'));

  if (Number(live.kpis.totalCash) !== cashBefore) {
    throw new Error('Refusing restore: cash changed');
  }
  if (live.kpis.totalContracts !== contractsBefore) {
    throw new Error('Refusing restore: contracts changed');
  }

  return {
    cash: cashBefore,
    contracts: contractsBefore,
    totalTarget,
    sectorAchPct: live.kpis.sectorAchPct,
    repsPatched,
  };
}

/** If live lost Dec targets, restore from fixture. No-op when targets already present. */
function ensureDecCashTargets(live, opts = {}) {
  const tt = Number(live.kpis && live.kpis.totalTarget);
  const pending =
    !!(live.kpis && live.kpis.cashTargetsPending) ||
    !!(live.meta && (live.meta.cashTargetsPending || live.meta.CASH_TARGETS_PENDING));
  const needsPaceFix =
    Number(live.kpis && live.kpis.cashRemaining) > 0 &&
    Number(live.kpis && live.kpis.dailyPaceNeeded) <= 0;
  if (tt > 0 && !pending && !needsPaceFix && !opts.force) {
    return { applied: false, reason: 'targets-already-present', totalTarget: tt };
  }
  const fixturePath =
    opts.targetsPath ||
    path.join(rootDir, 'fixtures', 'dec_2026_cash_targets.json');
  if (!fs.existsSync(fixturePath)) {
    return { applied: false, reason: 'fixture-missing', path: fixturePath };
  }
  const targets = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const summary = applyDecCashTargets(live, targets);
  return { applied: true, ...summary, path: fixturePath };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(args.targets)) throw new Error('Missing targets fixture: ' + args.targets);
  const loaded = loadLiveCrm(args.live);
  const targets = JSON.parse(fs.readFileSync(args.targets, 'utf8'));
  const summary = applyDecCashTargets(loaded.live, targets);
  const wrote = writeLiveCrm(args.live, loaded.live);
  console.log('[dec-targets] source=' + loaded.sourceKind + ' ' + loaded.sourcePath);
  console.log('[dec-targets]', JSON.stringify(summary));
  console.log('[dec-targets] wrote', wrote.livePath, wrote.snapshotPath);
  if (summary.totalTarget < 100000 || summary.sectorAchPct <= 0) {
    throw new Error('Restore looks wrong: ' + JSON.stringify(summary));
  }
  console.log('[dec-targets] DONE OK');
}

module.exports = { applyDecCashTargets, ensureDecCashTargets, normName, parseArgs };

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error('[dec-targets] FAIL: ' + e.message);
    process.exit(1);
  }
}
