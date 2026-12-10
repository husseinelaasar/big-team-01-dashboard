const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = path.join(__dirname, '..', 'artifacts');
fs.mkdirSync(OUT, { recursive: true });
const REPS = ['EGSS-ashraqatal', 'EGSS-mahmoud04', 'EGSS-ehabzaky01'];

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto('http://127.0.0.1:8765/#dailyplan', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => { if (window.renderDailyActionPlan) window.renderDailyActionPlan(); });

  // Overview: separate columns, download present
  const ov = await page.evaluate(() => {
    const th = [...document.querySelectorAll('#dapOverviewTable thead th')].map((x) => x.innerText.trim());
    const first = [...document.querySelectorAll('#dapOverviewTable tbody tr:first-child td')].map((x) => x.innerText.trim());
    return { th, first, dl: !!document.getElementById('dapDlOverviewCsv'), mergedSlash: first.some((c) => /\d+\s*\/\s*\d+/.test(c)) };
  });
  console.log('OVERVIEW', JSON.stringify(ov));
  if (ov.mergedSlash) throw new Error('Overview still has merged slash values');
  await page.screenshot({ path: path.join(OUT, 'dap-table-overview.png'), fullPage: true });

  for (const rep of REPS) {
    await page.selectOption('#dapRepSelect', rep);
    await page.waitForTimeout(500);
    const info = await page.evaluate((repName) => {
      const goalTh = [...document.querySelectorAll('#dapGoalsTable thead th')].map((x) => x.innerText.trim().toLowerCase());
      const goalRows = [...document.querySelectorAll('#dapGoalsTable tbody tr')].map((tr) =>
        [...tr.querySelectorAll('td')].map((td) => td.innerText.trim())
      );
      const callTh = [...document.querySelectorAll('#dapCallsTable thead th')].map((x) => x.innerText.trim().toLowerCase());
      const callRows = [...document.querySelectorAll('#dapCallsTable tbody tr')].map((tr) =>
        [...tr.querySelectorAll('td')].map((td) => td.innerText.trim())
      );
      const cache = window.__dapExportCache ? window.__dapExportCache() : null;
      const csv = window.__dapRowsToCsv ? window.__dapRowsToCsv(cache.callsRows) : '';
      const csvLines = csv ? csv.split(/\r?\n/).filter(Boolean) : [];
      // Compare first data row: Priority, Customer ID
      let csvMatch = false;
      if (callRows.length && csvLines.length > 1) {
        const cols = csvLines[1].split(',');
        csvMatch = cols[0] === callRows[0][0] && cols[1] === callRows[0][1] && cols[2] === callRows[0][2];
      }
      const mergedInCalls = callRows.some((r) => r.some((c) => /\d+\s*\/\s*\d+/.test(c)));
      const hasName = callTh.some((h) => h === 'name');
      return {
        rep: repName,
        goalTh,
        goalRowCount: goalRows.length,
        goalCash: goalRows[0],
        callTh,
        callCount: callRows.length,
        callSample: callRows[0],
        colCount: callRows[0] ? callRows[0].length : 0,
        mergedInCalls,
        hasName,
        csvMatch,
        csvHeader: csvLines[0],
        dlCalls: !!document.getElementById('dapDlCallsCsv')
      };
    }, rep);
    console.log('REP', JSON.stringify(info, null, 2));
    if (info.goalRowCount !== 5) throw new Error('Expected 5 goal rows');
    if (!info.callTh.includes('customer id') || !info.callTh.includes('attended last month') || !info.callTh.includes('attended this month')) {
      throw new Error('Calls headers incomplete');
    }
    if (info.hasName) throw new Error('Name column present');
    if (info.mergedInCalls) throw new Error('Merged slash still in calls');
    if (info.colCount !== 9) throw new Error('Expected 9 call columns');
    if (!info.csvMatch) throw new Error('CSV first row mismatch for ' + rep);
    if (!info.dlCalls) throw new Error('Download button missing');
    await page.screenshot({ path: path.join(OUT, 'dap-table-' + rep.replace('EGSS-', '') + '.png'), fullPage: true });
  }

  console.log('CONSOLE_ERRORS', errors.length ? errors : 'none');
  await browser.close();
  if (errors.length) process.exit(2);
})().catch((e) => { console.error(e); process.exit(1); });
