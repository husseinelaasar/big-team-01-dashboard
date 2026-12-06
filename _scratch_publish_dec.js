'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function run(cmd, args) {
  console.log('[run]', cmd, args.join(' '));
  execFileSync(cmd, args, { stdio: 'inherit', cwd: __dirname });
}

run(process.execPath, ['_scratch_patch_dec.js']);
run(process.execPath, ['crm_background_sync/src/restore_dec_cash_targets.js']);
run(process.execPath, ['obfuscator_engine.js']);

const stamp =
  new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14) + '_dec';
let html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
html = html.replace(/live_crm_data\.js\?v=[^"]+/, 'live_crm_data.js?v=' + stamp);
html = html.replace(/dashboard\.js\?v=[^"]+/, 'dashboard.js?v=' + stamp);
html = html.replace(
  /dashboard_mega_snap_fix\.js\?v=[^"]+/,
  'dashboard_mega_snap_fix.js?v=' + stamp
);
// comment only
html = html.replace(
  /\/\/ Futuristic Sprint Countdown \(Targets October 31, 2026, 23:59:59\)/,
  '// Futuristic Sprint Countdown (end of current month)'
);
fs.writeFileSync(path.join(__dirname, 'index.html'), html, 'utf8');
console.log('[cachebust]', stamp);

const dist = fs.readFileSync(path.join(__dirname, 'dashboard.js'), 'utf8');
const src = fs.readFileSync(path.join(__dirname, 'dashboard.src.js'), 'utf8');
const snap = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'live_crm_snapshot.json'), 'utf8')
);
console.log('[verify]', {
  srcKickoff: src.includes('October 2026 Kickoff'),
  srcDecMtd: src.includes('December 2026 MTD | All 5 Teams Active'),
  distOct: (dist.match(/October/g) || []).length,
  distKickoff: (dist.match(/Kickoff/g) || []).length,
  distDec: (dist.match(/December/g) || []).length,
  distLiveHydrate: dist.includes('__LIVE_CRM_DATA__'),
  cash: snap.kpis.totalCash,
  target: snap.kpis.totalTarget,
  ach: snap.kpis.sectorAchPct,
  month: snap.meta.monthLabel,
});

if (src.includes('October 2026 Kickoff') || (dist.match(/Kickoff/g) || []).length) {
  console.error('FAIL: Kickoff still present');
  process.exit(1);
}
if (!snap.kpis.totalTarget || snap.kpis.totalTarget < 100000) {
  console.error('FAIL: Dec targets missing');
  process.exit(1);
}
console.log('[publish-prep] OK');
