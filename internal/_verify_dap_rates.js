'use strict';

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.DAP_URL || 'http://127.0.0.1:8765/';
const REPS = ['EGSS-ibrahimismaiel', 'EGSS-samira01', 'EGSS-ehabzaky01'];
const ART = path.join(__dirname, '..', 'artifacts');
fs.mkdirSync(ART, { recursive: true });

function parsePct(v) {
  if (v == null) return null;
  if (typeof v === 'number' && isFinite(v)) return v;
  const n = Number(String(v).replace('%', '').trim());
  return isFinite(n) ? n : null;
}

function classTiers(row) {
  if (!row) return null;
  const total = Number(row.total);
  if (!total) return null;
  const c4 = Number(row.c4_7) || 0;
  const c8 = Number(row.c8_11) || 0;
  const c12 = Number(row.c12_14) || 0;
  const c15 = Number(row.c15) || 0;
  const c0 = Number(row.c0) || 0;
  const r1 = (n) => Math.round(n * 10) / 10;
  return {
    total,
    activeRate: r1(((total - c0) / total) * 100),
    gte4: r1(((c4 + c8 + c12 + c15) / total) * 100),
    gte8: r1(((c8 + c12 + c15) / total) * 100),
    gte12: r1(((c12 + c15) / total) * 100),
    gte15: r1((c15 / total) * 100),
  };
}

function schedOverall(row) {
  if (!row) return null;
  const t = (Number(row.m0Tot) || 0) + (Number(row.m1Tot) || 0) + (Number(row.m2Tot) || 0);
  const f = (Number(row.m0Fix) || 0) + (Number(row.m1Fix) || 0) + (Number(row.m2Fix) || 0);
  if (t > 0) return Math.round((f / t) * 1000) / 10;
  return parsePct(row.pct);
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const consoleLines = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') {
      consoleLines.push(`[${msg.type()}] ${msg.text()}`);
    }
  });
  page.on('pageerror', (err) => consoleLines.push(`[pageerror] ${err.message}`));

  await page.goto(BASE + '#dailyplan', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(5000);

  const boot = await page.evaluate(() => ({
    render: typeof window.renderDailyActionPlan,
    live: !!window.__LIVE_CRM_DATA__,
    master: !!window.MASTER_OPERATIONS_DATA,
    hasWrap: !!document.querySelector('#tab-dailyplan .dap-wrap'),
    teamBlocks: document.querySelectorAll('#tab-dailyplan .dap-team-block').length,
    legend: !!document.getElementById('dapColorLegend'),
  }));
  console.log('BOOT', JSON.stringify(boot, null, 2));

  if (!boot.hasWrap && typeof (await page.evaluate(() => typeof window.renderDailyActionPlan)) === 'function') {
    await page.evaluate(() => window.renderDailyActionPlan());
    await page.waitForTimeout(1000);
  }

  await page.screenshot({ path: path.join(ART, 'dap-overview-rates.png'), fullPage: true });

  const comparison = await page.evaluate((reps) => {
    function find(list, name) {
      name = String(name).toLowerCase();
      return (list || []).find((r) => String(r.name || '').toLowerCase() === name) || null;
    }
    function parsePct(v) {
      if (v == null) return null;
      if (typeof v === 'number' && isFinite(v)) return v;
      const n = Number(String(v).replace('%', '').trim());
      return isFinite(n) ? n : null;
    }
    function tiers(row) {
      if (!row) return null;
      const total = Number(row.total);
      if (!total) return null;
      const c4 = Number(row.c4_7) || 0;
      const c8 = Number(row.c8_11) || 0;
      const c12 = Number(row.c12_14) || 0;
      const c15 = Number(row.c15) || 0;
      const c0 = Number(row.c0) || 0;
      const r1 = (n) => Math.round(n * 10) / 10;
      return {
        source: 'MASTER_OPERATIONS_DATA.consumption',
        total,
        activeRate: r1(((total - c0) / total) * 100),
        gte4: r1(((c4 + c8 + c12 + c15) / total) * 100),
        gte8: r1(((c8 + c12 + c15) / total) * 100),
        gte12: r1(((c12 + c15) / total) * 100),
        gte15: r1((c15 / total) * 100),
        p8_field: row.p8 || null,
      };
    }
    function sched(row, source) {
      if (!row) return { source, missing: true };
      const t = (Number(row.m0Tot) || 0) + (Number(row.m1Tot) || 0) + (Number(row.m2Tot) || 0);
      const f = (Number(row.m0Fix) || 0) + (Number(row.m1Fix) || 0) + (Number(row.m2Fix) || 0);
      return {
        source,
        m0Pct: parsePct(row.m0Pct),
        m1Pct: parsePct(row.m1Pct),
        m2Pct: parsePct(row.m2Pct),
        m3Pct: parsePct(row.m3Pct != null ? row.m3Pct : row.m3PlusPct),
        overall: t > 0 ? Math.round((f / t) * 1000) / 10 : parsePct(row.pct),
        m0Tot: row.m0Tot, m0Fix: row.m0Fix,
        m1Tot: row.m1Tot, m1Fix: row.m1Fix,
        m2Tot: row.m2Tot, m2Fix: row.m2Fix,
      };
    }
    const M = window.MASTER_OPERATIONS_DATA || {};
    const L = (window.__LIVE_CRM_DATA__ && window.__LIVE_CRM_DATA__.operations) || {};
    const plans = (typeof window.__dapBuildPlans === 'function') ? window.__dapBuildPlans() : [];
    return reps.map((name) => {
      const plan = plans.find((p) => p.name === name);
      const consM = find(M.consumption, name);
      const consL = find(L.consumption, name);
      const unfM = find(M.unfixed, name);
      const unfL = find(L.unfixed, name);
      const ecM = find(M.englishClub, name);
      const ecL = find(L.englishClub, name);
      const ec = ecM || ecL;
      const att = ec && isFinite(Number(ec.att)) ? Number(ec.att) : null;
      const goal = ec && isFinite(Number(ec.goal)) ? Number(ec.goal) : null;
      return {
        name,
        tab_class: tiers(consM) || (consL ? Object.assign(tiers(consL), { source: 'live_crm.operations.consumption' }) : { missing: true }),
        tab_schedule: unfM ? sched(unfM, 'MASTER_OPERATIONS_DATA.unfixed') : (unfL ? sched(unfL, 'live_crm.operations.unfixed') : { missing: true }),
        tab_ec: ec ? {
          source: ecM ? 'MASTER_OPERATIONS_DATA.englishClub' : 'live_crm.operations.englishClub',
          att, goal, need: ec.need,
          attVsGoal: (goal > 0 && att != null) ? Math.round((att / goal) * 1000) / 10 : null,
          hubPct: parsePct(ec.pct),
        } : { missing: true },
        dap: plan ? {
          class: {
            achPct: plan.goals.classAttend.achPct,
            target: plan.goals.classAttend.target,
            status: plan.goals.classAttend.status,
            meta: plan.goals.classAttend.meta,
            missing: plan.goals.classAttend.missing,
          },
          schedule: {
            achPct: plan.goals.schedule.achPct,
            target: plan.goals.schedule.target,
            status: plan.goals.schedule.status,
            meta: plan.goals.schedule.meta,
            missing: plan.goals.schedule.missing,
          },
          ec: {
            achPct: plan.goals.englishClub.achPct,
            target: plan.goals.englishClub.target,
            done: plan.goals.englishClub.done,
            status: plan.goals.englishClub.status,
            meta: plan.goals.englishClub.meta,
            missing: plan.goals.englishClub.missing,
          },
        } : null,
      };
    });
  }, REPS);

  console.log('\n=== COMPARISON ===');
  for (const row of comparison) {
    console.log('\n---', row.name, '---');
    console.log('TAB class:', JSON.stringify(row.tab_class));
    console.log('DAP class:', JSON.stringify(row.dap && row.dap.class));
    console.log('TAB sched:', JSON.stringify(row.tab_schedule));
    console.log('DAP sched:', JSON.stringify(row.dap && row.dap.schedule));
    console.log('TAB ec:', JSON.stringify(row.tab_ec));
    console.log('DAP ec:', JSON.stringify(row.dap && row.dap.ec));
    const matchClass = row.dap && row.tab_class && !row.tab_class.missing &&
      row.dap.class.achPct === row.tab_class.gte8;
    const matchSched = row.dap && row.tab_schedule && !row.tab_schedule.missing &&
      row.dap.schedule.achPct === row.tab_schedule.overall;
    const matchEc = row.dap && row.tab_ec && !row.tab_ec.missing &&
      row.dap.ec.achPct === row.tab_ec.attVsGoal;
    console.log('MATCH class/sched/ec:', matchClass, matchSched, matchEc);
  }

  // Open one rep detail for screenshot + legend check
  await page.selectOption('#dapRepSelect', REPS[0]);
  await page.waitForTimeout(800);
  const detail = await page.evaluate(() => {
    const legend = document.getElementById('dapColorLegend');
    const table = document.getElementById('dapGoalsTable');
    const targetTh = table ? table.querySelectorAll('th.dap-col-target').length : 0;
    const achTh = table ? table.querySelectorAll('th.dap-col-ach').length : 0;
    const rows = table ? Array.from(table.querySelectorAll('tbody tr')).map((tr) =>
      Array.from(tr.cells).map((td) => td.innerText.replace(/\s+/g, ' ').trim())
    ) : [];
    return {
      legend: legend ? legend.innerText.replace(/\s+/g, ' ').trim() : null,
      targetTh, achTh, rows,
    };
  });
  console.log('\nDETAIL', JSON.stringify(detail, null, 2));
  await page.screenshot({ path: path.join(ART, 'dap-ibrahim-rates.png'), fullPage: true });

  console.log('\nCONSOLE', consoleLines.length ? consoleLines.join('\n') : 'none');
  const outPath = path.join(ART, 'dap-rates-comparison.json');
  fs.writeFileSync(outPath, JSON.stringify({ boot, comparison, detail, consoleLines }, null, 2));
  console.log('Wrote', outPath);

  await browser.close();
  if (consoleLines.some((l) => l.startsWith('[pageerror]') || l.startsWith('[error]'))) {
    process.exitCode = 2;
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
