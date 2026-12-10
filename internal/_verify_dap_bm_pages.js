const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = path.join(__dirname, '..', 'artifacts');
fs.mkdirSync(OUT, { recursive: true });

const REPS = ['EGSS-ashraqatal', 'EGSS-mahmoud04', 'EGSS-ehabzaky01'];

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto('http://127.0.0.1:8765/#dailyplan', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => { if (window.renderDailyActionPlan) window.renderDailyActionPlan(); });
  await page.waitForTimeout(500);

  const overview = await page.evaluate(() => {
    const styles = getComputedStyle(document.querySelector('.dap-goal') || document.querySelector('.dap-card') || document.body);
    return {
      rows: document.querySelectorAll('.dap-table tbody tr').length,
      advancedPct: !!document.querySelector('#dapACash'),
      advVal: document.querySelector('#dapACash') && document.querySelector('#dapACash').value,
      colorSample: styles.color
    };
  });
  console.log('OVERVIEW', JSON.stringify(overview));
  await page.screenshot({ path: path.join(OUT, 'dap-bm-overview.png'), fullPage: true });

  const checks = [];
  for (const rep of REPS) {
    await page.selectOption('#dapRepSelect', rep);
    await page.waitForTimeout(400);
    const detail = await page.evaluate((repName) => {
      const goals = [...document.querySelectorAll('.dap-goal')].map((g) => ({
        text: g.innerText,
        color: getComputedStyle(g.querySelector('.line') || g).color,
        titleColor: getComputedStyle(g.querySelector('h4') || g).color
      }));
      const table = document.querySelector('.dap-calls');
      const headers = table ? [...table.querySelectorAll('thead th')].map((th) => th.innerText.trim()) : [];
      const firstId = table && table.querySelector('tbody tr td:nth-child(2)')
        ? table.querySelector('tbody tr td:nth-child(2)').innerText.trim()
        : null;
      const plan = (window.__dapBuildPlans() || []).find((p) => p.name === repName);
      return {
        rep: repName,
        goalCount: goals.length,
        cashText: goals[0] && goals[0].text,
        lineColor: goals[0] && goals[0].color,
        headers,
        firstCustomerId: firstId,
        cash: plan && plan.goals.cash
      };
    }, rep);
    checks.push(detail);
    const slug = rep.replace('EGSS-', '');
    await page.screenshot({ path: path.join(OUT, `dap-bm-${slug}.png`), fullPage: true });
    console.log('DETAIL', JSON.stringify(detail, null, 2));
  }

  console.log('CONSOLE_ERRORS', errors.length ? errors : 'none');
  await browser.close();
  if (errors.length) process.exit(2);
  if (!checks.every((c) => c.goalCount === 5 && c.headers.includes('Customer ID'))) process.exit(3);
})().catch((e) => { console.error(e); process.exit(1); });
