'use strict';
const { chromium } = require('playwright');

(async () => {
  const url = process.argv[2] || 'http://127.0.0.1:8080/';
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(6000);

  const out = await page.evaluate(() => {
    const t = document.body.innerText;
    const model = window.__model;
    const live = window.__LIVE_CRM_DATA__;
    return {
      hasTrigger: typeof window.triggerManualLiveSync === 'function',
      dayLabel: (document.getElementById('sliderDayLabel') || {}).innerText || null,
      cashPct: (document.getElementById('cashPct') || {}).innerText || null,
      cashTarget: (document.getElementById('cashTarget') || {}).innerText || null,
      achPct: (document.getElementById('achPct') || {}).innerText || null,
      contractsSub: (document.getElementById('contractsSub') || {}).innerText || null,
      baseLeads: (document.getElementById('baseLeads') || {}).innerText || null,
      modelSummary: model && model.summary,
      liveTarget: live && live.kpis && live.kpis.totalTarget,
      liveCash: live && live.kpis && live.kpis.totalCash,
      has173541: /173,?541/.test(t),
      has1928: /19\.28%/.test(t),
      dayDash: /Day --/.test(t),
      opsTab: !!document.querySelector('.tab[data-tab="operations"]'),
    };
  });

  // Click Operations Master via data-tab
  await page.click('.tab[data-tab="operations"]');
  await page.waitForTimeout(800);
  const opsVisible = await page.evaluate(() => {
    const pane = document.getElementById('operations') || document.querySelector('[data-tab-panel="operations"], #tab-operations, .tab-panel.active');
    return {
      activeTab: (document.querySelector('.tab.active') || {}).getAttribute('data-tab') || null,
      opsText: document.body.innerText.includes('Operations Master'),
    };
  });

  // Sync click should not throw ReferenceError
  await page.click('#btnSyncLiveFast');
  await page.waitForTimeout(2500);

  console.log(JSON.stringify({ out, opsVisible, errors: errors.slice(0, 20) }, null, 2));
  await browser.close();
  const ok =
    out.hasTrigger &&
    !out.has173541 &&
    !out.has1928 &&
    !out.dayDash &&
    out.modelSummary &&
    Math.abs(Number(out.modelSummary.totalTarget) - Number(out.liveTarget)) < 2 &&
    !errors.some((e) => /triggerManualLiveSync is not defined/.test(e));
  process.exit(ok ? 0 : 2);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
