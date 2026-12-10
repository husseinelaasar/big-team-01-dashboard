const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');

const OUT = path.join(__dirname, '..', 'artifacts');
fs.mkdirSync(OUT, { recursive: true });
const REPS = ['EGSS-ashraqatal', 'EGSS-mahmoud04', 'EGSS-ehabzaky01'];

const py = spawnSync('python', [path.join(__dirname, '_dap_id_vs_student_detail.py')], {
  encoding: 'utf-8',
  cwd: path.join(__dirname, '..')
});
console.log(py.stdout || '');
if (py.status) {
  console.error(py.stderr || '');
  process.exit(py.status);
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto('http://127.0.0.1:8765/#dailyplan', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => { if (window.renderDailyActionPlan) window.renderDailyActionPlan(); });

  for (const rep of REPS) {
    await page.selectOption('#dapRepSelect', rep);
    await page.waitForTimeout(400);
    const info = await page.evaluate(() => {
      const headers = [...document.querySelectorAll('.dap-calls thead th')].map((th) => th.innerText.trim().toLowerCase());
      const ids = [...document.querySelectorAll('.dap-calls tbody tr td:nth-child(2)')].map((td) => td.innerText.trim());
      const filled = ids.filter((id) => /^\d{5,12}$/.test(id)).length;
      return {
        headers,
        rows: ids.length,
        filled,
        empty: ids.length - filled,
        sample: ids.slice(0, 5),
        hasNameCol: headers.some((h) => h.includes('name'))
      };
    });
    console.log('REP', rep, JSON.stringify(info));
    if (info.hasNameCol) throw new Error('Name column still present');
    if (!info.headers.some((h) => h.includes('customer id'))) throw new Error('Customer ID header missing');
    if (info.rows === 0 || info.filled !== info.rows) throw new Error('Customer ID fill incomplete for ' + rep);
    await page.screenshot({
      path: path.join(OUT, 'dap-id-' + rep.replace('EGSS-', '') + '.png'),
      fullPage: true
    });
  }

  console.log('CONSOLE_ERRORS', errors.length ? errors : 'none');
  await browser.close();
  if (errors.length) process.exit(2);
})().catch((e) => { console.error(e); process.exit(1); });
