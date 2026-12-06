'use strict';
/**
 * Interactive surface audit for Big Team 01 dashboard (live + optional local).
 * Usage: node _audit_playwright_surfaces.js [url]
 */
const fs = require('fs');
const path = require('path');

async function main() {
  let playwright;
  try {
    playwright = require('playwright');
  } catch {
    console.error('Playwright not installed. Run: npm i -D playwright && npx playwright install chromium');
    process.exit(1);
  }

  const url = process.argv[2] || 'https://husseinelaasar.github.io/big-team-01-dashboard/';
  const outDir = path.join(__dirname, 'scratch', 'audit_surfaces');
  fs.mkdirSync(outDir, { recursive: true });

  const browser = await playwright.chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);

  const findings = [];
  const note = (tag, severity, detail, extra) => {
    findings.push(Object.assign({ tag, severity, detail, at: new Date().toISOString() }, extra || {}));
    console.log(`[${tag}] ${detail}`);
  };

  const consoleErrors = [];
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
  // Hard-refresh equivalent
  await page.reload({ waitUntil: 'networkidle', timeout: 90000 }).catch(async () => {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
  });
  await page.waitForTimeout(8000);
  const loadMs = Date.now() - t0;

  const snap = async (name) => {
    const p = path.join(outDir, `${name}.png`);
    await page.screenshot({ path: p, fullPage: false });
    return p;
  };

  await snap('01_after_load');

  const textOf = async (sel) => {
    const el = await page.$(sel);
    if (!el) return null;
    return (await el.innerText()).trim();
  };

  const kpi = await page.evaluate(() => {
    const grab = (id) => {
      const el = document.getElementById(id);
      return el ? el.innerText.trim() : null;
    };
    const bodyText = document.body.innerText;
    const live = window.__LIVE_CRM_DATA__ || null;
    return {
      title: document.title,
      themeLight: document.body.classList.contains('light-theme'),
      lang: document.documentElement.lang || document.body.getAttribute('data-lang') || null,
      currency: window.dashboardCurrency || window.__DASH_CURRENCY__ || null,
      cashCard: grab('kpiTotalCash') || grab('totalCashValue'),
      targetCard: grab('kpiTotalTarget'),
      achCard: grab('kpiAchPct'),
      dayLabel: grab('liveDayLabel') || grab('currentDayLabel'),
      freshness:
        grab('navSourceBadge') ||
        grab('liveSyncStamp') ||
        (document.querySelector('[id*="fresh"],[id*="sync"],[class*="fresh"]') || {}).innerText ||
        null,
      syncingCount: (bodyText.match(/Syncing live/gi) || []).length,
      dayDashCount: (bodyText.match(/Day --/g) || []).length,
      zeroTargetContracts: /Target:\s*0 Contracts/i.test(bodyText),
      megaButtons: document.querySelectorAll('[onclick*="sendElementToMegaGroup"], .btn-snap-mega').length,
      hasLiveData: !!live,
      liveMeta: live && live.meta,
      liveKpis: live && live.kpis,
      bodySampleCash: (bodyText.match(/\$[\d,]+/g) || []).slice(0, 12),
    };
  });

  note('INFO', 'info', `Load+reload took ${loadMs}ms`);
  note('KPI', 'info', `cash/target/ach from live data: ${JSON.stringify(kpi.liveKpis)}`);
  if (kpi.syncingCount > 5) {
    note('LOADER', 'high', `Still showing Syncing live ${kpi.syncingCount} times after 8s wait`);
  }
  if (kpi.dayDashCount > 0) {
    note('DAY', 'high', `Day -- still present (${kpi.dayDashCount}) — pacing/day stamp not hydrated`);
  }
  if (kpi.zeroTargetContracts) {
    note('TARGET', 'high', 'Contract target rendered as 0 Contracts');
  }
  if (!kpi.hasLiveData) {
    note('DATA', 'critical', 'window.__LIVE_CRM_DATA__ missing after load');
  }

  // Nav surfaces
  const navLabels = [
    'Executive Overview',
    'CRM 360',
    'Daily Action Plan',
    'PRIORITY HUB',
    'Uncovered Leads',
    'Small Teams',
    'Individual Reps',
    'Early Upgrade',
    'English Club',
    'SOP Compliance',
    'Operations Master',
  ];

  for (const label of navLabels) {
    const clicked = await page.evaluate((lab) => {
      const nodes = Array.from(document.querySelectorAll('a,button,[role="tab"],.nav-item,.sidebar-link,.nav-link,li'));
      const el = nodes.find((n) => (n.innerText || '').replace(/\s+/g, ' ').includes(lab));
      if (!el) return false;
      el.click();
      return true;
    }, label);
    await page.waitForTimeout(1200);
    if (!clicked) note('NAV', 'medium', `Could not click nav surface: ${label}`);
    else note('NAV', 'pass', `Opened surface: ${label}`);
  }
  await snap('02_after_nav');

  // Language toggles
  for (const [btn, expectHint] of [
    ['btnLangAR', 'ar'],
    ['btnLangZH', 'zh'],
    ['btnLangEN', 'en'],
  ]) {
    const exists = await page.$('#' + btn);
    if (!exists) {
      note('I18N', 'high', `Missing language button #${btn}`);
      continue;
    }
    await page.click('#' + btn);
    await page.waitForTimeout(800);
    const state = await page.evaluate(() => ({
      dir: document.documentElement.dir || document.body.dir,
      lang: document.documentElement.lang || document.body.getAttribute('data-lang'),
      sample: document.body.innerText.slice(0, 200),
    }));
    note('I18N', 'pass', `Toggled ${btn}; lang=${state.lang} dir=${state.dir}`);
  }

  // Currency
  for (const btn of ['btnCurrSAR', 'btnCurrUSD']) {
    const exists = await page.$('#' + btn);
    if (!exists) {
      note('FX', 'high', `Missing currency button #${btn}`);
      continue;
    }
    await page.click('#' + btn);
    await page.waitForTimeout(700);
    const sample = await page.evaluate(() => {
      const t = document.body.innerText;
      return {
        hasSAR: /\bSAR\b|ر\.س|﷼/.test(t),
        hasUSD: /\$|USD/.test(t),
        currency: window.dashboardCurrency || null,
      };
    });
    note('FX', btn === 'btnCurrSAR' ? (sample.hasSAR || sample.currency === 'SAR' ? 'pass' : 'high') : 'pass', `Currency ${btn}: ${JSON.stringify(sample)}`);
  }

  // Dark/light theme
  const themeBtn = await page.$('#themeToggleBtn');
  if (!themeBtn) note('THEME', 'high', 'Missing #themeToggleBtn');
  else {
    const before = await page.evaluate(() => document.body.classList.contains('light-theme'));
    await page.click('#themeToggleBtn');
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => document.body.classList.contains('light-theme'));
    if (before === after) note('THEME', 'high', 'Theme toggle did not change light-theme class');
    else note('THEME', 'pass', `Theme toggled light-theme ${before} -> ${after}`);
    await page.click('#themeToggleBtn');
  }
  await snap('03_theme_i18n');

  // Mega Group path — do NOT actually send; probe function presence + dry error paths
  const mega = await page.evaluate(() => {
    const fn = typeof window.sendElementToMegaGroup;
    const btns = Array.from(document.querySelectorAll('[onclick*="sendElementToMegaGroup"], .btn-snap-mega'));
    return {
      fnType: fn,
      buttonCount: btns.length,
      buttonTexts: btns.slice(0, 5).map((b) => (b.innerText || '').trim().slice(0, 60)),
    };
  });
  if (mega.fnType !== 'function') note('MEGA', 'critical', 'sendElementToMegaGroup missing');
  else note('MEGA', 'pass', `sendElementToMegaGroup present; ${mega.buttonCount} buttons`);

  // SS/team cash vs targets consistency from live object + DOM
  const money = await page.evaluate(() => {
    const live = window.__LIVE_CRM_DATA__;
    if (!live) return { ok: false };
    const teams = live.teams || live.smallTeams || {};
    const teamRows = Object.entries(teams).map(([k, t]) => ({
      id: k,
      name: t.name || t.team || k,
      cash: Number(t.cash || t.totalCash || 0),
      target: Number(t.target || t.totalTarget || 0),
      ach: Number(t.target || t.totalTarget || 0)
        ? (Number(t.cash || t.totalCash || 0) / Number(t.target || t.totalTarget || 0)) * 100
        : null,
    }));
    const reps = Array.isArray(live.reps)
      ? live.reps
      : Object.values(live.reps || live.salesSpecialists || {});
    const repRows = reps.map((r) => ({
      name: r.name || r.ss || r.rep,
      team: r.team || r.teamId,
      cash: Number(r.cash || r.totalCash || 0),
      target: Number(r.target || r.totalTarget || 0),
    }));
    const sumTeam = teamRows.reduce((s, t) => s + t.cash, 0);
    const sumRep = repRows.reduce((s, r) => s + r.cash, 0);
    const kpiCash = Number(live.kpis && live.kpis.totalCash);
    const kpiTarget = Number(live.kpis && live.kpis.totalTarget);
    const upgradeHubZero = /Actual M-2 Upgrades[\s\S]{0,80}\b0\b/i.test(document.body.innerText);
    const execMentionsM2 = /M2 Upgrades\s*\/\s*\d+/i.test(document.body.innerText) || /\d+\s*M2/i.test(document.body.innerText);
    return {
      ok: true,
      month: live.meta && (live.meta.monthLabel || live.meta.month),
      generated: live.meta && (live.meta.generated_at || live.meta.updatedAt || live.meta.asOf || live.meta.syncedAt),
      kpiCash,
      kpiTarget,
      ach: kpiTarget ? (kpiCash / kpiTarget) * 100 : null,
      teamRows,
      repCount: repRows.length,
      sumTeam,
      sumRep,
      teamDiff: kpiCash - sumTeam,
      repDiff: kpiCash - sumRep,
      upgradeHubZero,
      execMentionsM2,
      contractsTargetZero: /Target:\s*0 Contracts/i.test(document.body.innerText),
    };
  });

  if (money.ok) {
    note('MONEY', 'info', `Month=${money.month} cash=${money.kpiCash} target=${money.kpiTarget} ach=${money.ach && money.ach.toFixed(2)}% gen=${money.generated}`);
    if (Math.abs(money.teamDiff) > 1) {
      note('MONEY', 'high', `KPI cash vs team sum mismatch: kpi=${money.kpiCash} teams=${money.sumTeam} diff=${money.teamDiff}`);
    } else {
      note('MONEY', 'pass', 'KPI cash matches team sum');
    }
    if (money.contractsTargetZero) note('MONEY', 'high', 'Contracts target is 0');
    if (money.upgradeHubZero && money.execMentionsM2) {
      note('UPGRADE', 'high', 'Early Upgrade hub shows 0 while exec mentions M2 upgrades — inconsistency');
    }
    const staleMonth = money.month && !/December|Dec/i.test(String(money.month));
    if (staleMonth) note('FRESH', 'critical', `Stale month label: ${money.month}`);
    else note('FRESH', 'pass', `Month label OK: ${money.month}`);
  }

  // Double-encrypt smell: obfuscated dashboard double-wrapping or security_shield twice
  const encryptSmell = await page.evaluate(() => {
    const scripts = Array.from(document.scripts).map((s) => s.src || '(inline)');
    const shield = scripts.filter((s) => /security_shield|obfuscat|sm-scheme/i.test(s));
    return { scriptCount: scripts.length, shield, hasDashboardSrc: scripts.some((s) => /dashboard\.src\.js/.test(s)), hasDashboard: scripts.some((s) => /dashboard\.js/.test(s)) };
  });
  if (encryptSmell.shield.length > 2) {
    note('ENCRYPT', 'medium', `Multiple shield/obfuscation scripts: ${encryptSmell.shield.join(', ')}`);
  } else {
    note('ENCRYPT', 'pass', `Shield scripts: ${encryptSmell.shield.join(', ') || 'none'}`);
  }

  // Sync buttons clickability (do not wait for full CRM sync on GH pages — expect graceful fail)
  for (const id of ['btnSyncLiveFast', 'btnSyncLiveFull']) {
    const el = await page.$(`#${id}`);
    if (!el) note('SYNC', 'medium', `Missing ${id}`);
    else {
      await page.click(`#${id}`);
      await page.waitForTimeout(1500);
      note('SYNC', 'pass', `Clicked ${id}`);
    }
  }

  await snap('04_final');

  const summary = {
    url,
    loadMs,
    consoleErrors: consoleErrors.slice(0, 40),
    consoleErrorCount: consoleErrors.length,
    kpi,
    money,
    encryptSmell,
    mega,
    findings,
    highCount: findings.filter((f) => f.severity === 'high' || f.severity === 'critical').length,
    passCount: findings.filter((f) => f.severity === 'pass').length,
  };
  const reportPath = path.join(outDir, 'audit_report.json');
  fs.writeFileSync(reportPath, JSON.stringify(summary, null, 2));
  console.log('\nREPORT', reportPath);
  console.log(JSON.stringify({ high: summary.highCount, pass: summary.passCount, errors: summary.consoleErrorCount, cash: money.kpiCash, target: money.kpiTarget, month: money.month }, null, 2));

  await browser.close();
  if (summary.highCount > 0) process.exitCode = 2;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
