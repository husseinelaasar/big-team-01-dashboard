'use strict';

/**
 * Expand-all simulation / future-proof harness (no Chrome required).
 *
 * Studies the CRM board catalog, validates captured Lens Expand-all fixtures,
 * and compares against published live_crm_data.js when available — so the
 * Master unattended path can be verified before the next live cycle.
 *
 * Does NOT share files. Does NOT need Hussein screenshots each run once fixtures exist.
 *
 * Exit: 0 = simulation OK (mismatches reported as warnings unless --strict)
 *       1 = fixture integrity failure
 *       2 = strict mode site mismatch
 */

const fs = require('fs');
const path = require('path');
const { rootDir } = require('./config');
const {
  findNewestAreaXlsx,
  parseAreaExportXlsx,
  exporterTargetDir,
  DOWNLOADS_DIR,
  rowsToFixture,
} = require('./export_hierarchy_cash');

const fixturesDir = path.join(rootDir, 'fixtures');
const repoRoot = path.join(rootDir, '..');

function parseArgs(argv) {
  return {
    strict: argv.includes('--strict'),
    livePath:
      argv.find((a) => a.startsWith('--live='))?.slice('--live='.length) ||
      process.env.CRM_LIVE_DATA_PATH ||
      path.join(repoRoot, 'live_crm_data.js'),
  };
}

function loadJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function flattenSs(fixture) {
  const rows = [];
  for (const team of fixture.hierarchy.teams) {
    for (const ss of team.ss) {
      rows.push({
        teamCode: team.teamCode,
        team: team.team,
        name: ss.name,
        revenueCash: ss.revenueCash,
        contracts: ss.contracts,
      });
    }
  }
  return rows;
}

function validateLensCashFixture(fixture) {
  const issues = [];
  const ss = flattenSs(fixture);
  const sumSsCash = ss.reduce((a, r) => a + r.revenueCash, 0);
  const sumSsContracts = ss.reduce((a, r) => a + r.contracts, 0);
  const sumTeamCash = fixture.hierarchy.teams.reduce((a, t) => a + t.revenueCash, 0);
  const sumTeamContracts = fixture.hierarchy.teams.reduce((a, t) => a + t.contracts, 0);

  if (sumSsCash !== fixture.header.revenueCash) {
    issues.push(`SS cash sum ${sumSsCash} != header ${fixture.header.revenueCash}`);
  }
  if (sumTeamCash !== fixture.header.revenueCash) {
    issues.push(`Team cash sum ${sumTeamCash} != header ${fixture.header.revenueCash}`);
  }
  if (sumSsContracts !== fixture.header.contracts) {
    issues.push(`SS contracts ${sumSsContracts} != header ${fixture.header.contracts}`);
  }
  if (sumTeamContracts !== fixture.header.contracts) {
    issues.push(`Team contracts ${sumTeamContracts} != header ${fixture.header.contracts}`);
  }
  for (const team of fixture.hierarchy.teams) {
    const tSum = team.ss.reduce((a, s) => a + s.revenueCash, 0);
    if (tSum !== team.revenueCash) {
      issues.push(`Team ${team.teamCode} SS sum ${tSum} != team ${team.revenueCash}`);
    }
  }
  if (fixture.header.refund !== 0) {
    issues.push(`Expected refund 0, got ${fixture.header.refund}`);
  }
  if (fixture.header.cashRefund !== fixture.header.revenueCash - fixture.header.refund) {
    issues.push('cashRefund != revenueCash - refund');
  }

  return {
    ok: issues.length === 0,
    issues,
    ssCount: ss.length,
    sumSsCash,
    sumSsContracts,
    ss,
  };
}

function parseLiveCrmData(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const text = fs.readFileSync(filePath, 'utf8');
  const m = text.match(/window\.__LIVE_CRM_DATA__\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

function normName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/^egss-/, '')
    .replace(/[^a-z0-9]/g, '');
}

function compareToLive(fixtureCheck, live) {
  const mismatches = [];
  const warnings = [];
  if (!live) {
    warnings.push('live_crm_data.js not found locally — skipped site compare (expected on GH Pages / Master publish machine)');
    return { mismatches, warnings, liveCash: null, liveContracts: null };
  }

  const liveCash = live.kpis && live.kpis.totalCash;
  const liveContracts = live.kpis && live.kpis.totalContracts;
  const expectedCash = fixtureCheck.sumSsCash;
  const expectedContracts = fixtureCheck.sumSsContracts;
  const repsSum = (live.reps || []).reduce((a, r) => a + Number(r.cash || 0), 0);
  if (Number(repsSum) !== Number(liveCash)) {
    mismatches.push({
      field: 'sum(reps.cash) vs kpis.totalCash',
      lensExpandAll: liveCash,
      liveSite: repsSum,
      delta: Number(repsSum) - Number(liveCash),
      severity: 'P0',
      note: 'Internal split — headline-only patch is not a real match; re-run Expand-all apply',
    });
  }

  if (Number(liveCash) !== Number(expectedCash)) {
    mismatches.push({
      field: 'kpis.totalCash',
      lensExpandAll: expectedCash,
      liveSite: liveCash,
      delta: Number(liveCash) - Number(expectedCash),
      severity: 'P0',
      note: 'Website Individuals cash must follow Lens Expand-all REVENUE CASH',
    });
  }
  if (Number(liveContracts) !== Number(expectedContracts)) {
    mismatches.push({
      field: 'kpis.totalContracts',
      lensExpandAll: expectedContracts,
      liveSite: liveContracts,
      delta: Number(liveContracts) - Number(expectedContracts),
      severity: 'P0',
    });
  }

  const liveReps = Array.isArray(live.reps) ? live.reps : [];
  const byLive = new Map(liveReps.map((r) => [normName(r.name), r]));

  for (const row of fixtureCheck.ss) {
    const liveRep = byLive.get(normName(row.name));
    if (!liveRep) {
      // mahmoud04 appears under EGSS01 in Lens but may be EGSS30 on site roster — still flag cash missing
      mismatches.push({
        field: `reps[${row.name}].presence`,
        lensExpandAll: row.revenueCash,
        liveSite: null,
        severity: 'P1',
        note: 'SS present in Lens Expand-all but no matching live rep cash row (name normalize miss or roster drift)',
      });
      continue;
    }
    if (Number(liveRep.cash || 0) !== Number(row.revenueCash)) {
      mismatches.push({
        field: `reps[${row.name}].cash`,
        lensExpandAll: row.revenueCash,
        liveSite: liveRep.cash,
        severity: 'P0',
      });
    }
    if (Number(liveRep.contracts || 0) !== Number(row.contracts)) {
      mismatches.push({
        field: `reps[${row.name}].contracts`,
        lensExpandAll: row.contracts,
        liveSite: liveRep.contracts,
        severity: 'P1',
      });
    }
  }

  if (live.kpis && live.kpis.cashTargetsPending) {
    warnings.push('cashTargetsPending=true on live site (Lens targets also empty) — ACH% will stay 0 until Dec quotas load');
  }
  if (live.kpis && live.kpis.unprocessedUsd) {
    warnings.push(
      `unprocessedUsd=${live.kpis.unprocessedUsd} is CRM pendingDeals — separate from Lens REVENUE CASH ${expectedCash}`
    );
  }

  return { mismatches, warnings, liveCash, liveContracts };
}

function simulateCatalog(catalog) {
  const rows = [];
  for (const board of catalog.boards) {
    for (const tab of board.tabs || []) {
      rows.push({
        boardId: board.id,
        sidebar: board.sidebar,
        tabId: tab.id,
        expandAllRequired: !!tab.expandAllRequired,
        boardStatus: tab.boardStatus,
        hasFixture: Boolean(tab.fixture),
        feedsSite: tab.feedsSite || [],
        simulated:
          tab.boardStatus === 'fixture_captured'
            ? 'validated_against_fixture'
            : tab.boardStatus === 'covered_via_xlsx_exporter' ||
                tab.boardStatus === 'exporter_via_xlsx_exporter'
              ? 'delegated_to_crm_auto_exporter'
              : 'stub_replay_only_until_live_expand',
      });
    }
  }
  return rows;
}

function writeReport(report) {
  const outDir = path.join(rootDir, 'state');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'expand_all_simulation_report.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  return outPath;
}

function buildCheckFromAreaXlsx(xlsxPath) {
  const parsed = parseAreaExportXlsx(xlsxPath);
  if (!parsed.ok || !parsed.rows || !parsed.rows.length) {
    return { ok: false, issues: [parsed.error || 'area_parse_failed'], fromArea: true, path: xlsxPath };
  }
  const built = rowsToFixture(parsed.sumCash, parsed.sumContracts, parsed.rows);
  const check = validateLensCashFixture(built.fixture);
  check.fromArea = true;
  check.path = xlsxPath;
  check.source = 'fresh_area_xlsx';
  return check;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  console.log('[expand-sim] Studying CRM Expand-all catalog + fixtures (no Chrome)...');

  const catalog = loadJson(path.join(fixturesDir, 'expand_all_catalog.json'));
  const staleFixture = loadJson(path.join(fixturesDir, 'lens_cash_achievement_2026-12-02.json'));
  const staleCheck = validateLensCashFixture(staleFixture);
  const catalogSim = simulateCatalog(catalog);

  // Prefer a fresh Area Hierarchy xlsx from exporter Data Center / Downloads over stale fixture.
  const areaPath = findNewestAreaXlsx(
    [
      exporterTargetDir(),
      path.join(rootDir, 'state', 'hierarchy_exports'),
      DOWNLOADS_DIR,
      path.join(repoRoot, 'Data Center'),
    ],
    12 * 60 * 60 * 1000
  );
  let fixtureCheck = staleCheck;
  let truthSource = 'stale_fixture_' + path.basename(path.join(fixturesDir, 'lens_cash_achievement_2026-12-02.json'));
  if (areaPath) {
    const areaCheck = buildCheckFromAreaXlsx(areaPath);
    console.log(
      '[expand-sim] Fresh Area xlsx: ' +
        areaPath +
        ' ok=' +
        !!areaCheck.ok +
        ' cash=' +
        areaCheck.sumSsCash +
        ' ss=' +
        areaCheck.ssCount
    );
    if (areaCheck.ok) {
      fixtureCheck = areaCheck;
      truthSource = 'fresh_area_xlsx:' + path.basename(areaPath);
    } else {
      console.warn('[expand-sim] Area parse failed; falling back to bundled fixture (may be stale)');
      for (const issue of areaCheck.issues || []) console.warn('[expand-sim] AREA', issue);
    }
  } else {
    console.warn('[expand-sim] No recent Area xlsx found - bundled fixture may be stale vs live');
  }

  console.log(
    `[expand-sim] Lens truth (${truthSource}): ${fixtureCheck.ok ? 'OK' : 'FAIL'} ss=${fixtureCheck.ssCount} cash=${fixtureCheck.sumSsCash} contracts=${fixtureCheck.sumSsContracts}`
  );
  for (const issue of fixtureCheck.issues || []) console.error('[expand-sim] FIXTURE', issue);

  let livePath = args.livePath;
  let live = parseLiveCrmData(livePath);
  if (!live && fs.existsSync('/tmp/live_crm_data.js')) {
    livePath = '/tmp/live_crm_data.js';
    live = parseLiveCrmData(livePath);
  }

  const cmp = compareToLive(fixtureCheck, live);
  console.log(`[expand-sim] Live compare file: ${live ? livePath : '(none)'}`);
  if (live) {
    console.log(
      `[expand-sim] Live kpis.totalCash=${cmp.liveCash} vs Lens truth ${fixtureCheck.sumSsCash}`
    );
  }
  for (const w of cmp.warnings) console.warn('[expand-sim] WARN', w);
  for (const m of cmp.mismatches) {
    console.warn(
      `[expand-sim] MISMATCH ${m.severity} ${m.field}: lens=${m.lensExpandAll} live=${m.liveSite}`
    );
  }

  const stubCount = catalogSim.filter((r) => r.simulated.includes('stub')).length;
  const readyCount = catalogSim.filter((r) => !r.simulated.includes('stub')).length;

  const report = {
    generatedAt: new Date().toISOString(),
    mode: 'expand_all_simulation',
    truthSource,
    areaPath: areaPath || null,
    fixtureIntegrityOk: fixtureCheck.ok,
    lensCash: {
      revenueCash: fixtureCheck.sumSsCash,
      contracts: fixtureCheck.sumSsContracts,
      ssCount: fixtureCheck.ssCount,
    },
    staleFixtureCash: staleCheck.sumSsCash,
    liveCompare: {
      path: live ? livePath : null,
      totalCash: cmp.liveCash,
      totalContracts: cmp.liveContracts,
      mismatchCount: cmp.mismatches.length,
      mismatches: cmp.mismatches,
      warnings: cmp.warnings,
    },
    catalog: {
      boardTabCount: catalogSim.length,
      readyOrDelegated: readyCount,
      stubNeedLiveExpand: stubCount,
      rows: catalogSim,
    },
    futureUnattendedPath: [
      'Windows Master PC: Puppeteer + automation_chrome_profile (logged into LP)',
      'For each catalog row with expandAllRequired: open board/tab -> Expand all -> scrape/export',
      'Reconcile REVENUE CASH to live_crm_data.js kpis/reps before publish',
      'Re-run: node src/expand_all_simulate.js --strict after each Master publish',
      'Strict compare uses newest Area Hierarchy xlsx when present (not stale Dec-2 fixture)',
    ],
    nextCapturesNeeded: catalogSim
      .filter((r) => r.boardStatus === 'stub_need_live_expand')
      .map((r) => `${r.boardId}/${r.tabId}`),
  };

  const outPath = writeReport(report);
  console.log(`[expand-sim] Report: ${outPath}`);
  console.log(
    `[expand-sim] Catalog: ${readyCount} ready/delegated, ${stubCount} stub tabs still need first live Expand-all capture`
  );

  if (!fixtureCheck.ok) {
    console.error('[expand-sim] DONE FAIL (fixture integrity)');
    process.exit(1);
  }
  if (args.strict && cmp.mismatches.some((m) => m.severity === 'P0')) {
    console.error('[expand-sim] DONE FAIL (strict site mismatch vs Lens truth)');
    process.exit(2);
  }
  console.log('[expand-sim] DONE OK - simulation ready for future cycles');
  process.exit(0);
}

main();
