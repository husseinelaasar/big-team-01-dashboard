const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = path.join(__dirname, '..', 'artifacts');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto('http://127.0.0.1:8765/#dailyplan', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => { if (window.renderDailyActionPlan) window.renderDailyActionPlan(); });

  const info = await page.evaluate(() => {
    const teams = [...document.querySelectorAll('.dap-team-block')].map((b) => b.getAttribute('data-team'));
    const subt = [...document.querySelectorAll('.dap-team-block')].map((b) => {
      const last = b.querySelector('tbody tr:last-child');
      return last ? last.innerText.slice(0, 80) : null;
    });
    const dlTeam = document.querySelectorAll('.dap-dl-team').length;
    const dlAll = !!document.getElementById('dapDlOverviewCsv');
    // Open advanced
    const adv = document.querySelector('details.dap-adv');
    if (adv) adv.open = true;
    const cash = document.getElementById('dapACash');
    const sched = document.getElementById('dapASched');
    const label = adv ? adv.innerText.slice(0, 200) : '';
    return {
      teams,
      teamCount: teams.length,
      subt,
      dlTeam,
      dlAll,
      bmVal: cash && cash.value,
      schedVal: sched && sched.value,
      bmIsInt: cash && !String(cash.value).includes('.'),
      hasBmLabel: /BM today/i.test(label) || !!(adv && adv.querySelector('label') && /BM today/i.test(adv.innerHTML)),
      cacheTeams: window.__dapExportCache ? Object.keys(window.__dapExportCache().teamRows || {}) : [],
      overviewRows: window.__dapExportCache ? (window.__dapExportCache().overviewRows || []).length : 0
    };
  });
  console.log(JSON.stringify(info, null, 2));
  if (info.teamCount < 5) throw new Error('Expected 5 team groups');
  if (info.dlTeam < 5) throw new Error('Expected per-team CSV buttons');
  if (!info.dlAll) throw new Error('Missing all-teams CSV');
  if (String(info.bmVal) !== '31') throw new Error('BM today default should be 31 on day 10, got ' + info.bmVal);
  if (!info.bmIsInt) throw new Error('BM input still decimal');
  if (String(info.schedVal).includes('.')) throw new Error('Schedule still decimal');
  if (info.overviewRows !== 18) throw new Error('Expected 18 overview export rows');

  await page.screenshot({ path: path.join(OUT, 'dap-team-overview.png'), fullPage: true });
  console.log('CONSOLE_ERRORS', errors.length ? errors : 'none');
  await browser.close();
  if (errors.length) process.exit(2);
})().catch((e) => { console.error(e); process.exit(1); });
