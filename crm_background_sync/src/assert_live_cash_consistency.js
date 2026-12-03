'use strict';

/**
 * Hard gate: website cash must be internally consistent and match Lens.
 * No headline-only / display overrides. Refuse publish when:
 *   sum(reps.cash) !== kpis.totalCash
 *   or header/Expand-all meta disagree with those totals
 *
 *   node src/assert_live_cash_consistency.js [--live=../live_crm_data.js]
 *   Also accepts --live=../live_crm_snapshot.json
 *   If JS is unreadable after obfuscator, falls back to sibling snapshot JSON.
 *   Exit 0 = consistent, 2 = mismatch
 */

const fs = require('fs');
const path = require('path');
const { rootDir } = require('./config');
const { loadLiveCrm } = require('./live_crm_io');

const repoRoot = path.join(rootDir, '..');

function parseArgs(argv) {
  const get = (k, d) => {
    const hit = argv.find((a) => a.startsWith(`${k}=`));
    return hit ? hit.slice(k.length + 1) : d;
  };
  return {
    livePath: get('--live', path.join(repoRoot, 'live_crm_data.js')),
    allowZero: argv.includes('--allow-zero'),
  };
}

function loadLive(filePath) {
  const loaded = loadLiveCrm(filePath);
  return loaded.live;
}

function loadLiveWithSource(filePath) {
  return loadLiveCrm(filePath);
}

function assertLiveCashConsistency(live, opts = {}) {
  const issues = [];
  const k = live.kpis || {};
  const meta = live.meta || {};
  const reps = live.reps || [];
  const sumCash = reps.reduce((a, r) => a + Number(r.cash || r.mtdCash || 0), 0);
  const sumContracts = reps.reduce((a, r) => a + Number(r.contracts || r.orders || 0), 0);
  const totalCash = Number(k.totalCash);
  const totalContracts = Number(k.totalContracts);

  if (!Number.isFinite(totalCash)) {
    issues.push({ field: 'kpis.totalCash', detail: 'missing/NaN' });
  } else if (sumCash !== totalCash) {
    issues.push({
      field: 'sum(reps.cash) vs kpis.totalCash',
      repsSum: sumCash,
      totalCash,
      delta: sumCash - totalCash,
    });
  }

  // 0===0 is NOT a successful Lens match during an active month.
  const day = Number((meta && meta.dayOfMonth) || k.dayOfMonth || 0);
  if (!opts.allowZero && day >= 1 && totalCash === 0 && sumCash === 0) {
    issues.push({
      field: 'all-zero cash',
      detail:
        'totalCash and sum(reps.cash) are both 0 — this is not a real CRM match. Close automation Chrome, re-run Expand-all cash sync, then re-check.',
      dayOfMonth: day,
    });
  }

  if (Number.isFinite(totalContracts) && sumContracts !== totalContracts) {
    issues.push({
      field: 'sum(reps.contracts) vs kpis.totalContracts',
      repsSum: sumContracts,
      totalContracts,
      delta: sumContracts - totalContracts,
    });
  }

  // Stale internal OK (e.g. 3160===3160) without a stamped Lens header is NOT a real match.
  if (meta.lensHeaderCash == null || !Number.isFinite(Number(meta.lensHeaderCash))) {
    issues.push({
      field: 'meta.lensHeaderCash',
      detail:
        'missing — refuse cash-consistency OK until Lens header sync stamps meta.lensHeaderCash from live REVENUE CASH',
      totalCash,
    });
  } else if (Number(meta.lensHeaderCash) !== totalCash) {
    issues.push({
      field: 'meta.lensHeaderCash vs kpis.totalCash',
      lensHeaderCash: Number(meta.lensHeaderCash),
      totalCash,
    });
  } else if (Number(meta.lensHeaderCash) <= 0) {
    issues.push({
      field: 'meta.lensHeaderCash',
      detail: 'non-positive Lens header cash',
      lensHeaderCash: Number(meta.lensHeaderCash),
    });
  }

  if (meta.lensExpandAllCash != null && Number(meta.lensExpandAllCash) !== totalCash) {
    issues.push({
      field: 'meta.lensExpandAllCash vs kpis.totalCash',
      lensExpandAllCash: Number(meta.lensExpandAllCash),
      totalCash,
    });
  }

  if (
    meta.lensHeaderCash != null &&
    meta.lensExpandAllCash != null &&
    Number(meta.lensHeaderCash) !== Number(meta.lensExpandAllCash)
  ) {
    issues.push({
      field: 'meta.lensHeaderCash vs meta.lensExpandAllCash',
      lensHeaderCash: Number(meta.lensHeaderCash),
      lensExpandAllCash: Number(meta.lensExpandAllCash),
    });
  }

  // Split headline patch is explicitly not allowed for a consistent site.
  if (meta.cashHeadlineSource === 'lens_header_dom' && sumCash !== totalCash) {
    issues.push({
      field: 'cashHeadlineSource=lens_header_dom with split totals',
      detail: 'Headline-only patch without Expand-all SS match is rejected',
    });
  }

  return {
    ok: issues.length === 0,
    issues,
    sumCash,
    sumContracts,
    totalCash,
    totalContracts,
    lensHeaderCash: meta.lensHeaderCash != null ? Number(meta.lensHeaderCash) : null,
    lensExpandAllCash: meta.lensExpandAllCash != null ? Number(meta.lensExpandAllCash) : null,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const loaded = loadLiveWithSource(args.livePath);
  console.log(
    '[cash-consistency] source=' +
      loaded.sourceKind +
      ' path=' +
      loaded.sourcePath
  );
  const result = assertLiveCashConsistency(loaded.live, { allowZero: args.allowZero });
  console.log('[cash-consistency]', JSON.stringify(result, null, 2));
  if (!result.ok) {
    console.error('[cash-consistency] FAIL — refuse publish until Expand-all SS cash matches Lens header');
    const split =
      result.totalCash != null &&
      result.sumCash != null &&
      Number(result.totalCash) !== Number(result.sumCash);
    const staleHint =
      split ||
      (result.lensHeaderCash == null && Number(result.totalCash) > 0) ||
      (result.lensHeaderCash != null &&
        result.lensExpandAllCash != null &&
        Number(result.lensHeaderCash) !== Number(result.lensExpandAllCash));
    if (staleHint) {
      console.error(
        '[cash-consistency] HINT: hard-reset restores stale committed live (e.g. 21940/18240). ' +
          'Re-run full Lens sync (crm_background_sync\\windows\\Run-LensCashHeaderSync.ps1), ' +
          'or if state\\lens_cash_expand_all_last_good.json survived: ' +
          'node src\\lens_cash_header_sync.js --reapply-last-fixture --publish'
      );
    }
    process.exit(2);
  }
  console.log('[cash-consistency] OK');
}

module.exports = {
  assertLiveCashConsistency,
  loadLive,
  loadLiveWithSource,
  parseArgs,
};

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error('[cash-consistency] ERROR: ' + e.message);
    process.exit(1);
  }
}
