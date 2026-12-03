'use strict';

/**
 * DEPRECATED for site publish: headline-only cash patch creates split totals
 * (kpis.totalCash ≠ sum(reps.cash)). Prefer Expand-all scrape + apply_lens_cash_fixture.
 *
 * Still available for diagnostics with --allow-split (will NOT pass consistency gate).
 *
 *   node src/patch_live_cash_headline.js --cash=21940 [--contracts=22] --allow-split
 */

const fs = require('fs');
const path = require('path');
const { rootDir } = require('./config');
const repoRoot = path.join(rootDir, '..');

function parseArgs(argv) {
  const get = (k, d) => {
    const hit = argv.find((a) => a.startsWith(`${k}=`));
    return hit ? hit.slice(k.length + 1) : d;
  };
  const cashRaw = get('--cash', '');
  const contractsRaw = get('--contracts', '');
  return {
    livePath: get('--live', path.join(repoRoot, 'live_crm_data.js')),
    cash: cashRaw === '' ? null : Number(String(cashRaw).replace(/,/g, '')),
    contracts: contractsRaw === '' ? null : Number(String(contractsRaw).replace(/,/g, '')),
    source: get('--source', 'lens_header_dom'),
    dryRun: argv.includes('--dry-run'),
    allowSplit: argv.includes('--allow-split'),
  };
}

function loadLive(filePath) {
  const { loadLiveCrm } = require('./live_crm_io');
  const loaded = loadLiveCrm(filePath);
  return {
    text:
      loaded.text ||
      (loaded.sourceKind === 'json'
        ? 'window.__LIVE_CRM_DATA__ = ' + JSON.stringify(loaded.live) + ';\n'
        : ''),
    live: loaded.live,
    sourcePath: loaded.sourcePath,
    sourceKind: loaded.sourceKind,
  };
}

function stampNow() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return (
    d.getFullYear() +
    '-' +
    p(d.getMonth() + 1) +
    '-' +
    p(d.getDate()) +
    ' ' +
    p(d.getHours()) +
    ':' +
    p(d.getMinutes()) +
    ':' +
    p(d.getSeconds())
  );
}

function sumRepsCash(live) {
  return (live.reps || []).reduce((a, r) => a + Number(r.cash || r.mtdCash || 0), 0);
}

function patchLive(live, { cash, contracts, source, allowSplit }) {
  if (!live.kpis) live.kpis = {};
  if (!live.meta) live.meta = {};

  const prevCash = Number(live.kpis.totalCash || 0);
  const prevContracts = Number(live.kpis.totalContracts || 0);
  const repsSum = sumRepsCash(live);

  if (cash != null && Number.isFinite(cash) && cash !== repsSum && !allowSplit) {
    throw new Error(
      `Refusing headline-only patch: Lens cash ${cash} ≠ sum(reps.cash) ${repsSum}. ` +
        `Run Expand-all sync (lens_cash_header_sync --live --publish) or pass --allow-split for diagnostics only.`
    );
  }

  if (cash != null && Number.isFinite(cash)) {
    live.kpis.totalCash = cash;
    live.meta.lensHeaderCash = cash;
  }
  if (contracts != null && Number.isFinite(contracts)) {
    live.kpis.totalContracts = contracts;
    live.meta.lensHeaderContracts = contracts;
  }

  live.meta.generatedAt = stampNow();
  live.meta.cashHeadlineSource = source;
  live.meta.cashConsistent = cash != null && Number(cash) === repsSum;
  if (!live.meta.cashConsistent) {
    live.meta.cashHeadlineNote =
      'UNSAFE headline-only patch (--allow-split). SS rows do not match header — do not publish.';
  } else {
    delete live.meta.cashHeadlineNote;
  }

  const mtd = live.mtdTimeline;
  if (Array.isArray(mtd) && mtd.length && cash != null && Number.isFinite(cash)) {
    const last = mtd[mtd.length - 1];
    if (last && typeof last === 'object') {
      last.cumCash = cash;
      if (contracts != null && Number.isFinite(contracts)) last.cumContracts = contracts;
    }
  }

  return {
    prevCash,
    prevContracts,
    nextCash: live.kpis.totalCash,
    nextContracts: live.kpis.totalContracts,
    repsSum,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.cash == null || !Number.isFinite(args.cash)) {
    throw new Error('Required: --cash=<number> (Lens REVENUE CASH header)');
  }
  const { live } = loadLive(args.livePath);
  const summary = patchLive(live, args);
  const out = 'window.__LIVE_CRM_DATA__ = ' + JSON.stringify(live) + ';\n';

  console.log(
    `[cash-headline] ${summary.prevCash} -> ${summary.nextCash}` +
      (args.contracts != null
        ? ` | contracts ${summary.prevContracts} -> ${summary.nextContracts}`
        : '') +
      ` | repsSum=${summary.repsSum} | source=${args.source}` +
      (args.allowSplit ? ' | ALLOW_SPLIT' : '')
  );

  if (args.dryRun) {
    console.log('[cash-headline] dry-run: not writing');
    return;
  }
  const { writeLiveCrm } = require('./live_crm_io');
  const wrote = writeLiveCrm(args.livePath, live);
  console.log('[cash-headline] wrote ' + wrote.livePath);
  console.log('[cash-headline] wrote snapshot ' + wrote.snapshotPath);
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error('[cash-headline] FAIL: ' + e.message);
    process.exit(1);
  }
}

module.exports = { patchLive, loadLive, parseArgs, sumRepsCash };
