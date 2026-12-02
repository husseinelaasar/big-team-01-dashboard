'use strict';

/**
 * Patch website live_crm_data.js headline cash/contracts from a Lens header read.
 * Does NOT invent per-SS breakdown — SS rows may lag until Expand-all Master runs.
 *
 *   node src/patch_live_cash_headline.js --cash=20280 [--contracts=21] [--live=../live_crm_data.js]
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
  };
}

function loadLive(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const m = text.match(/window\.__LIVE_CRM_DATA__\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
  if (!m) throw new Error('Could not parse __LIVE_CRM_DATA__ from ' + filePath);
  return { text, live: JSON.parse(m[1]) };
}

function stampNow() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  // Local wall clock on the Master PC (Africa/Cairo when Windows TZ is set).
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

function patchLive(live, { cash, contracts, source }) {
  if (!live.kpis) live.kpis = {};
  if (!live.meta) live.meta = {};

  const prevCash = Number(live.kpis.totalCash || 0);
  const prevContracts = Number(live.kpis.totalContracts || 0);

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
  live.meta.cashHeadlineNote =
    'Headline cash from Lens CASH & ACHIEVEMENT header (no Excel). SS-level rows may lag until Expand-all Master publish.';

  const mtd = live.mtdTimeline;
  if (Array.isArray(mtd) && mtd.length && cash != null && Number.isFinite(cash)) {
    const last = mtd[mtd.length - 1];
    if (last && typeof last === 'object') {
      last.cumCash = cash;
      if (contracts != null && Number.isFinite(contracts)) last.cumContracts = contracts;
    }
  }

  return { prevCash, prevContracts, nextCash: live.kpis.totalCash, nextContracts: live.kpis.totalContracts };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.cash == null || !Number.isFinite(args.cash)) {
    throw new Error('Required: --cash=<number> (Lens REVENUE CASH header)');
  }
  const { live } = loadLive(args.livePath);
  const summary = patchLive(live, args);
  const out =
    'window.__LIVE_CRM_DATA__ = ' + JSON.stringify(live) + ';\n';

  console.log(
    `[cash-headline] ${summary.prevCash} -> ${summary.nextCash}` +
      (args.contracts != null
        ? ` | contracts ${summary.prevContracts} -> ${summary.nextContracts}`
        : '') +
      ` | source=${args.source}`
  );

  if (args.dryRun) {
    console.log('[cash-headline] dry-run: not writing');
    return;
  }
  fs.writeFileSync(args.livePath, out, 'utf8');
  // Companion snapshot if present
  const snap = path.join(path.dirname(args.livePath), 'live_crm_snapshot.json');
  if (fs.existsSync(snap)) {
    try {
      const j = JSON.parse(fs.readFileSync(snap, 'utf8'));
      patchLive(j, args);
      fs.writeFileSync(snap, JSON.stringify(j, null, 2), 'utf8');
      console.log('[cash-headline] updated live_crm_snapshot.json');
    } catch (e) {
      console.log('[cash-headline] snapshot skip: ' + e.message);
    }
  }
  console.log('[cash-headline] wrote ' + args.livePath);
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error('[cash-headline] FAIL: ' + e.message);
    process.exit(1);
  }
}

module.exports = { patchLive, loadLive, parseArgs };
