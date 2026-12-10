/**
 * Playwright: load local :8765 Daily Action Plan UX, screenshot overview + one rep.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = path.join(__dirname, '..', 'artifacts');
fs.mkdirSync(OUT, { recursive: true });

async function shot(page, name) {
  const p = path.join(OUT, name);
  await page.screenshot({ path: p, fullPage: true });
  console.log('SHOT', p);
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  const url = 'http://127.0.0.1:8765/#dailyplan';
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    if (typeof window.renderDailyActionPlan === 'function') window.renderDailyActionPlan();
  });
  await page.waitForTimeout(500);

  const overview = await page.evaluate(() => {
    const wrap = document.querySelector('.dap-wrap');
    const rows = document.querySelectorAll('.dap-table tbody tr').length;
    const html = document.getElementById('tab-dailyplan')?.innerHTML || '';
    return {
      wrap: !!wrap,
      rows,
      hasAdvanced: !!document.querySelector('details.dap-adv'),
      len: html.length,
      typeofRender: typeof window.renderDailyActionPlan,
      sampleCash: (window.__dapBuildPlans && window.__dapBuildPlans()[0])
        ? window.__dapBuildPlans().find((p) => p.name === 'EGSS-ashraqatal')
        : null
    };
  });
  console.log('OVERVIEW', JSON.stringify(overview, null, 2));
  await shot(page, 'dap-overview.png');

  await page.selectOption('#dapRepSelect', 'EGSS-ashraqatal');
  await page.waitForTimeout(400);
  const detail = await page.evaluate(() => {
    const goals = [...document.querySelectorAll('.dap-goal')].map((g) => g.innerText.slice(0, 220));
    const calls = document.querySelector('.dap-checklist')
      ? document.querySelectorAll('.dap-checklist li').length
      : 0;
    return { goals, calls, goalCount: document.querySelectorAll('.dap-goal').length };
  });
  console.log('DETAIL', JSON.stringify(detail, null, 2));
  await shot(page, 'dap-ashraqatal.png');

  console.log('CONSOLE_ERRORS', errors.length ? errors : 'none');
  await browser.close();
  if (errors.length) process.exit(2);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
