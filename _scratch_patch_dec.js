'use strict';
const fs = require('fs');
const path = require('path');

const srcPath = path.join(__dirname, 'dashboard.src.js');
let src = fs.readFileSync(srcPath, 'utf8');
const before = src;

const fixture = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, 'crm_background_sync', 'fixtures', 'dec_2026_cash_targets.json'),
    'utf8'
  )
);

// 1) DATA_SOURCES label
src = src.replace(
  /userTargets:\s*'Official October 2026 Target Allocation Table'/,
  "userTargets: 'Official December 2026 Target Allocation Table'"
);

// 2) Replace NEW_TARGETS block with Dec fixture (+ common aliases)
const aliasExtra = {
  'EGSS-Ibrahimismaiel': fixture.reps.find((r) => r.name === 'EGSS-ibrahimismaiel').target,
  'EGSS-AbdelrahmanNASEF': fixture.reps.find((r) => r.name === 'EGSS-abdelrahmannasef').target,
  'EGSS-OmarMoneb': fixture.reps.find((r) => r.name === 'EGSS-omarmoneb').target,
  'EGSS-Mahmoudkhamis': fixture.reps.find((r) => r.name === 'EGSS-mahmoudkhamis').target,
  'EGSS-AhmedShoukry': fixture.reps.find((r) => r.name === 'EGSS-ahmedshoukry').target,
  'EGSS-Amrsafwat': fixture.reps.find((r) => r.name === 'EGSS-amrsafwat').target,
};
const targetLines = [];
for (const r of fixture.reps) {
  targetLines.push(`  "${r.name}": ${r.target},`);
}
for (const [k, v] of Object.entries(aliasExtra)) {
  targetLines.push(`  "${k}": ${v},`);
}
const newTargetsBlock = `// December 2026 Official Cash Target Plan (fixtures/dec_2026_cash_targets.json)
const NEW_TARGETS = {
${targetLines.join('\n')}
};`;

src = src.replace(
  /\/\/ October 2026 Official Cash & Contracts Target Plan \(Senior Management\)\r?\nconst NEW_TARGETS = \{[\s\S]*?\n\};/,
  newTargetsBlock
);

// 3) User-visible Kickoff / October copy
const replacements = [
  ['October 2026 Kickoff | All 5 Teams Active', 'December 2026 MTD | All 5 Teams Active'],
  ['0 of 0 total orders | October 2026 Kickoff', '${s.totalContracts} of ${s.totalContractsTarget || s.totalContracts} total orders | December 2026 MTD'],
  ['Awaiting official October cash target allocation from Senior Management.', 'December 2026 cash targets loaded from official SS allocation table.'],
  ['Awaiting official October M-2 student allocation from SCRM.', 'Track Upgrade M2 against December SCRM pool base.'],
  ["let upgBody = 'Awaiting official October M-2 student allocation from SCRM.';", "let upgBody = 'Track Upgrade M2 against December SCRM pool base.';"],
  [
    'Big Team 01 is starting October 2026 with a clean slate. Awaiting official Cash Targets and Upgrade M2 allocations from Senior Management. Current operational focuses: 95% Class Consumption and 45% English Club attendance.',
    'Big Team 01 December 2026 MTD is live. Cash targets are active; keep Class Consumption ≥95% and English Club attendance ≥45% while closing the pace gap.',
  ],
  [
    'Big Team 01 official October cash target is confirmed at',
    'Big Team 01 official December cash target is confirmed at',
  ],
  ['Official October target is', 'Official December target is'],
  ['// Reconciled Sector Totals (Official October 2026 Cash Targets Plan)', '// Reconciled Sector Totals (prefer live CRM Dec snapshot when present)'],
  ['// Futuristic Sprint Countdown (Targets October 31, 2026, 23:59:59)', '// Futuristic Sprint Countdown (end of current month)'],
];

for (const [a, b] of replacements) {
  if (!src.includes(a)) {
    console.warn('[warn] missing string:', a.slice(0, 80));
  } else {
    src = src.split(a).join(b);
  }
}

// 4) Hydrate buildDataModel from __LIVE_CRM_DATA__
const oldBuildStart = `function buildDataModel() {
  const daysPassed = 31; // Current MTD Day (Oct 3, 2026)
  const daysInMonth = 31;
  const daysLeft = daysInMonth - daysPassed;
  const expectedPace = OFFICIAL_PACING_CURVE[daysPassed] || 11;`;

const newBuildStart = `function buildDataModel() {
  const live = (typeof window !== 'undefined' && window.__LIVE_CRM_DATA__) ? window.__LIVE_CRM_DATA__ : null;
  const daysPassed = Number((live && live.meta && live.meta.dayOfMonth) || (live && live.kpis && live.kpis.dayOfMonth) || 6);
  const daysInMonth = Number((live && live.meta && live.meta.daysInMonth) || (live && live.kpis && live.kpis.daysInMonth) || 31);
  const daysLeft = Math.max(0, daysInMonth - daysPassed);
  const expectedPace = (live && live.kpis && live.kpis.expectedPctByToday != null)
    ? Number(live.kpis.expectedPctByToday)
    : (OFFICIAL_PACING_CURVE[daysPassed] || 11);
  if (live && live.officialTeamsData && typeof OFFICIAL_TEAMS_DATA !== 'undefined') {
    Object.keys(live.officialTeamsData).forEach(function (tk) {
      OFFICIAL_TEAMS_DATA[tk] = Object.assign({}, OFFICIAL_TEAMS_DATA[tk] || {}, live.officialTeamsData[tk]);
    });
  }`;

if (!src.includes(oldBuildStart)) {
  console.error('FAIL: buildDataModel start not found');
  process.exit(1);
}
src = src.replace(oldBuildStart, newBuildStart);

// Use live.reps when present
const oldMap = `  const individuals = REPS_DATA.map(raw => {
    const target = raw.target || NEW_TARGETS[raw.name] || 0;`;
const newMap = `  const sourceReps = (live && Array.isArray(live.reps) && live.reps.length)
    ? live.reps.map(function (r) {
        return Object.assign({}, r, { team: String(r.team || '').replace(/^ME-/, '') });
      })
    : REPS_DATA;
  const individuals = sourceReps.map(raw => {
    const target = raw.target || NEW_TARGETS[raw.name] || NEW_TARGETS[String(raw.name || '').toLowerCase()] || 0;`;
if (!src.includes(oldMap)) {
  console.error('FAIL: REPS_DATA.map block not found');
  process.exit(1);
}
src = src.replace(oldMap, newMap);

// Sector totals from live KPIs (keep Expand-all cash authoritative)
const oldTotals = `  // Reconciled Sector Totals (prefer live CRM Dec snapshot when present)
  const totalCash = 175322; // from Individual Sheet Col G (or 指标看板 Col C)
  const totalTarget = 213390; // from 指标看板 Col F
  const sectorAchPct = Math.round((totalCash / totalTarget) * 1000) / 10; // 5.3%
  const totalContracts = 185; // from 指标看板 Col D
  const totalContractsTarget = 252; // Official October Contracts Target Plan (252 contracts)
  const totalUpgradeM2 = Math.max(38, individuals.reduce((sum, r) => sum + (r.upgradeM2 || 0), 0));
  const totalNormalRenewals = Math.max(143, individuals.reduce((sum, r) => sum + (r.normalRenewals || 0), 0));
  const totalUpgradeBase = individuals.reduce((sum, r) => sum + (r.upgradeBase || 0), 0) || 497;`;

const newTotals = `  // Reconciled Sector Totals (prefer live CRM Dec snapshot when present)
  const summedCash = individuals.reduce((sum, r) => sum + (Number(r.cash) || 0), 0);
  const summedTarget = individuals.reduce((sum, r) => sum + (Number(r.target) || 0), 0);
  const summedContracts = individuals.reduce((sum, r) => sum + (Number(r.contracts) || 0), 0);
  const totalCash = (live && live.kpis && live.kpis.totalCash != null) ? Number(live.kpis.totalCash) : summedCash;
  const totalTarget = (live && live.kpis && live.kpis.totalTarget != null) ? Number(live.kpis.totalTarget) : (summedTarget || ${fixture.totalTarget});
  const sectorAchPct = totalTarget ? Math.round((totalCash / totalTarget) * 1000) / 10 : 0;
  const totalContracts = (live && live.kpis && live.kpis.totalContracts != null) ? Number(live.kpis.totalContracts) : summedContracts;
  const totalContractsTarget = (live && live.kpis && live.kpis.totalContractsTarget != null) ? Number(live.kpis.totalContractsTarget) : (individuals.reduce((sum, r) => sum + (Number(r.contractsTarget) || 0), 0) || 0);
  const totalUpgradeM2 = individuals.reduce((sum, r) => sum + (r.upgradeM2 || 0), 0);
  const totalNormalRenewals = individuals.reduce((sum, r) => sum + (r.normalRenewals || 0), 0);
  const totalUpgradeBase = individuals.reduce((sum, r) => sum + (r.upgradeBase || 0), 0);`;

if (!src.includes(oldTotals)) {
  console.error('FAIL: totals block not found');
  process.exit(1);
}
src = src.replace(oldTotals, newTotals);

if (src === before) {
  console.error('FAIL: no changes applied');
  process.exit(1);
}

fs.writeFileSync(srcPath, src, 'utf8');
console.log('[patch] dashboard.src.js updated', {
  bytes: src.length,
  stillOctoberKickoff: src.includes('October 2026 Kickoff'),
  hasDecMtd: src.includes('December 2026 MTD | All 5 Teams Active'),
  hasLiveHydrate: src.includes('window.__LIVE_CRM_DATA__'),
  newTargetsSample: src.includes('"EGSS-ashraqatal": 10456'),
});
