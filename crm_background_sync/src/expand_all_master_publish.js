'use strict';

/**
 * Master Expand-all → site publish orchestrator (DL-2).
 *
 * Unattended Windows path that:
 *   1) Plans / runs Expand-all for ALL hierarchical catalog tabs (not cash only)
 *   2) Optionally runs crm_auto_exporter.js (official xlsx set)
 *   3) Optionally invokes update_dashboard.ps1 (rebuild + git publish)
 *   4) Gates with expand_all_simulate.js (--strict)
 *
 * Hard scope: live dashboard website updates ONLY.
 * Do NOT enable 51Talk_Dashboard_Hourly_Update while Master is active.
 * Do NOT add DingTalk / email / third-party file sharing in this path.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { rootDir } = require('./config');
const { loadCatalog, planJobs } = require('./expand_all_multi_tab_driver');

const repoRoot = path.join(rootDir, '..');

function parseArgs(argv) {
  const get = (k, d) => argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) || d;
  const has = (f) => argv.includes(f);
  return {
    plan: has('--plan'),
    dryRun: has('--dry-run'),
    live: has('--live'),
    withExporter: has('--with-exporter') || has('--live'),
    withDashboard: has('--with-dashboard'),
    gateOnly: has('--gate-only'),
    skipGate: has('--skip-gate'),
    strictGate: !has('--no-strict'),
    nodeExe: process.env.NODE_EXE || get('--node', process.execPath),
    exporterPath: get('--exporter', path.join(repoRoot, 'crm_auto_exporter.js')),
    dashboardPs1: get(
      '--dashboard',
      process.env.DASHBOARD_UPDATE_PS1 || 'D:\\Lens\\Dashboard\\update_dashboard.ps1'
    ),
    catalogPath: get('--catalog', path.join(rootDir, 'fixtures', 'expand_all_catalog.json')),
    outDir: get('--out', path.join(rootDir, 'state')),
  };
}

function runNode(nodeExe, scriptPath, args, cwd) {
  console.log(`[master-publish] → node ${path.basename(scriptPath)} ${args.join(' ')}`);
  const r = spawnSync(nodeExe, [scriptPath, ...args], {
    cwd,
    encoding: 'utf8',
    env: process.env,
  });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  return r.status == null ? 1 : r.status;
}

function runPowerShell(ps1) {
  console.log(`[master-publish] → powershell ${ps1}`);
  const r = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1],
    { encoding: 'utf8', env: process.env }
  );
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  return r.status == null ? 1 : r.status;
}

function writeHeartbeat(outDir, payload) {
  fs.mkdirSync(outDir, { recursive: true });
  const p = path.join(outDir, 'expand_all_master_publish_heartbeat.json');
  fs.writeFileSync(p, JSON.stringify(payload, null, 2));
  return p;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const catalog = loadCatalog(opts.catalogPath);
  const jobs = planJobs(catalog, '');
  const startedAt = new Date().toISOString();
  const steps = [];

  // Identity — EXPAND_MISS logs come from this path, NOT lens_cash_header_sync.
  console.log('[master-publish] path=expand_all_master_publish');
  console.log('[master-publish] script=' + __filename);
  try {
    const stampFile = path.join(rootDir, 'REQUIRED_BUILD_STAMP');
    if (fs.existsSync(stampFile)) {
      console.log(
        '[master-publish] header-sync-stamp-file=' +
          fs.readFileSync(stampFile, 'utf8').trim().split(/\r?\n/)[0]
      );
    } else {
      console.log('[master-publish] header-sync-stamp-file=MISSING');
    }
  } catch (_) {}
  console.log('[master-publish] DL-2 Master Expand-all live publish');
  console.log(`[master-publish] Expand-all required tabs: ${jobs.length}`);
  console.log('[master-publish] Scope: website only — no DingTalk / file sharing');
  console.log('[master-publish] Leave 51Talk_Dashboard_Hourly_Update DISABLED');

  if (opts.plan || opts.dryRun || (!opts.live && !opts.gateOnly && !opts.withDashboard)) {
    const stub = jobs.filter((j) => String(j.boardStatus || '').includes('stub')).length;
    const ready = jobs.length - stub;
    console.log(`[master-publish] Plan: ${ready} known/delegated, ${stub} stubs still need first live capture`);
    for (const j of jobs) {
      console.log(
        `  [${j.boardStatus}] ${j.boardId}/${j.tabId} → site:${(j.feedsSite || []).slice(0, 2).join(',')}`
      );
    }
    const planCode = runNode(
      opts.nodeExe,
      path.join(rootDir, 'src', 'expand_all_multi_tab_driver.js'),
      ['--plan', `--catalog=${opts.catalogPath}`, `--out=${path.join(opts.outDir, 'expand_all_runs')}`],
      rootDir
    );
    steps.push({ step: 'plan', exit: planCode });
    if (!opts.live && !opts.gateOnly) {
      const hb = writeHeartbeat(opts.outDir, {
        mode: opts.dryRun ? 'dry-run' : 'plan',
        startedAt,
        finishedAt: new Date().toISOString(),
        jobs: jobs.length,
        steps,
        husseinTaskScheduler: [
          'Keep 51Talk_2Hourly_Master_Pipeline running',
          'Keep 51Talk_Dashboard_Hourly_Update DISABLED',
          'Register 51Talk_ExpandAll_Master_Publish via windows\\Register-ExpandAllMasterTask.ps1',
          'One-time: ensure D:\\Lens\\automation_chrome_profile is logged into lp.51talkjr.com',
        ],
      });
      console.log(`[master-publish] Heartbeat: ${hb}`);
      console.log('[master-publish] DONE OK (plan)');
      process.exit(planCode === 0 ? 0 : planCode);
    }
  }

  if (opts.live) {
    const driverArgs = [
      `--catalog=${opts.catalogPath}`,
      `--out=${path.join(opts.outDir, 'expand_all_runs')}`,
    ];
    const driverCode = runNode(
      opts.nodeExe,
      path.join(rootDir, 'src', 'expand_all_multi_tab_driver.js'),
      driverArgs,
      rootDir
    );
    steps.push({ step: 'multi_tab_expand', exit: driverCode });
    if (driverCode !== 0) {
      writeHeartbeat(opts.outDir, { mode: 'live', startedAt, steps, fatal: 'expand-driver' });
      process.exit(driverCode);
    }
  }

  if (opts.withExporter && opts.live) {
    if (!fs.existsSync(opts.exporterPath)) {
      console.error(`[master-publish] Exporter missing: ${opts.exporterPath}`);
      steps.push({ step: 'exporter', exit: 1, error: 'missing' });
      process.exit(1);
    }
    const expCode = runNode(opts.nodeExe, opts.exporterPath, [], path.dirname(opts.exporterPath));
    steps.push({ step: 'crm_auto_exporter', exit: expCode });
    if (expCode !== 0) {
      writeHeartbeat(opts.outDir, { mode: 'live', startedAt, steps, fatal: 'exporter' });
      process.exit(expCode);
    }
  }

  if (opts.withDashboard) {
    if (!fs.existsSync(opts.dashboardPs1)) {
      console.error(`[master-publish] update_dashboard.ps1 not found: ${opts.dashboardPs1}`);
      console.error('[master-publish] On Master, pass --dashboard=D:\\Lens\\Dashboard\\update_dashboard.ps1');
      steps.push({ step: 'update_dashboard', exit: 1, error: 'missing' });
      process.exit(1);
    }
    const dashCode = runPowerShell(opts.dashboardPs1);
    steps.push({ step: 'update_dashboard', exit: dashCode });
    if (dashCode !== 0) {
      writeHeartbeat(opts.outDir, { mode: 'live', startedAt, steps, fatal: 'dashboard' });
      process.exit(dashCode);
    }
  }

  if (!opts.skipGate) {
    const gateArgs = opts.strictGate ? ['--strict'] : [];
    const gateCode = runNode(
      opts.nodeExe,
      path.join(rootDir, 'src', 'expand_all_simulate.js'),
      gateArgs,
      rootDir
    );
    steps.push({ step: 'expand_sim_gate', exit: gateCode, strict: opts.strictGate });
    if (gateCode !== 0) {
      writeHeartbeat(opts.outDir, {
        mode: opts.gateOnly ? 'gate-only' : 'live',
        startedAt,
        finishedAt: new Date().toISOString(),
        steps,
        fatal: 'expand-sim-gate',
      });
      console.error('[master-publish] DONE FAIL — expand-sim gate');
      process.exit(gateCode);
    }
  }

  const hb = writeHeartbeat(opts.outDir, {
    mode: opts.gateOnly ? 'gate-only' : opts.live ? 'live' : 'plan',
    startedAt,
    finishedAt: new Date().toISOString(),
    jobs: jobs.length,
    steps,
    scope: 'website_only_no_sharing',
  });
  console.log(`[master-publish] Heartbeat: ${hb}`);
  console.log('[master-publish] DONE OK');
}

main();
