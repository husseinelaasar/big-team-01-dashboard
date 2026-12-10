'use strict';

const { chromium } = require('playwright');

const URLS = [
  { label: 'GITHUB_PAGES', url: 'https://husseinelaasar.github.io/big-team-01-dashboard/#dailyplan' },
  { label: 'LOCAL_8765', url: 'http://127.0.0.1:8765/#dailyplan' },
];

async function probePage(context, { label, url }) {
  const page = await context.newPage();
  const consoleLines = [];

  page.on('console', (msg) => {
    const type = msg.type();
    if (type === 'error' || type === 'warning') {
      consoleLines.push(`[${type}] ${msg.text()}`);
    }
  });
  page.on('pageerror', (err) => {
    consoleLines.push(`[pageerror] ${err.message}`);
  });

  const out = { label, url, error: null };

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await Promise.race([
      page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}),
      page.waitForTimeout(8000),
    ]);

    const snap1 = await page.evaluate(() => {
      const scripts = Array.from(document.querySelectorAll('script[src*="daily_action_plan"]'));
      const tab = document.getElementById('tab-dailyplan');
      const html = tab ? tab.innerHTML : '';
      return {
        scriptCount: scripts.length,
        scriptSrcs: scripts.map((s) => s.getAttribute('src')),
        typeofRenderDailyActionPlan: typeof window.renderDailyActionPlan,
        typeofLiveCrm: typeof window.__LIVE_CRM_DATA__,
        tabInnerHtmlLength: html.length,
        tabInnerHtmlFirst300: html.slice(0, 300),
        tabHasActive: tab ? tab.classList.contains('active') : false,
        hasDapWrap: !!document.querySelector('#tab-dailyplan .dap-wrap'),
        hasDapTable: !!document.querySelector('#tab-dailyplan .dap-table'),
      };
    });

    Object.assign(out, { phase: 'initial', ...snap1, consoleLines: [...consoleLines] });

    if (!snap1.tabHasActive) {
      const tabBtn = page.locator('.tab[data-tab="dailyplan"]');
      if ((await tabBtn.count()) > 0) {
        await tabBtn.click();
        await page.waitForTimeout(1500);
      }
    }

    const snap2 = await page.evaluate(() => {
      const tab = document.getElementById('tab-dailyplan');
      const html = tab ? tab.innerHTML : '';
      return {
        tabInnerHtmlLength: html.length,
        tabHasActive: tab ? tab.classList.contains('active') : false,
        hasDapWrap: !!document.querySelector('#tab-dailyplan .dap-wrap'),
        hasDapTable: !!document.querySelector('#tab-dailyplan .dap-table'),
        typeofRenderDailyActionPlan: typeof window.renderDailyActionPlan,
      };
    });

    out.afterClick = snap2;
    out.consoleLinesAfter = [...consoleLines];
  } catch (e) {
    out.error = String(e && e.message ? e.message : e);
  } finally {
    await page.close();
  }

  return out;
}

function printReport(result) {
  console.log('\n' + '='.repeat(72));
  console.log(result.label);
  console.log('URL:', result.url);
  if (result.error) {
    console.log('NAVIGATION/PROBE ERROR:', result.error);
    return;
  }
  console.log('\n--- Initial (after networkidle / 8s) ---');
  console.log('1) script[src*=daily_action_plan] count:', result.scriptCount);
  console.log('   src:', JSON.stringify(result.scriptSrcs, null, 2));
  console.log('2) typeof window.renderDailyActionPlan:', result.typeofRenderDailyActionPlan);
  console.log('3) typeof window.__LIVE_CRM_DATA__:', result.typeofLiveCrm);
  console.log('4) #tab-dailyplan innerHTML length:', result.tabInnerHtmlLength);
  console.log('   first 300 chars:', JSON.stringify(result.tabInnerHtmlFirst300));
  console.log('5) #tab-dailyplan has class active:', result.tabHasActive);
  console.log('6) console errors/warnings:');
  if (!result.consoleLines || result.consoleLines.length === 0) {
    console.log('   (none)');
  } else {
    result.consoleLines.forEach((line) => console.log('   ', line));
  }
  console.log('\n--- After Daily Action Plan tab click (if needed) ---');
  console.log('7) #tab-dailyplan innerHTML length:', result.afterClick.tabInnerHtmlLength);
  console.log('   #tab-dailyplan active:', result.afterClick.tabHasActive);
  console.log('   dap-wrap exists:', result.afterClick.hasDapWrap);
  console.log('   dap-table exists:', result.afterClick.hasDapTable);
  console.log('   typeof renderDailyActionPlan:', result.afterClick.typeofRenderDailyActionPlan);
  if (result.consoleLinesAfter && result.consoleLinesAfter.length) {
    console.log('   all console errors/warnings (cumulative):');
    result.consoleLinesAfter.forEach((line) => console.log('   ', line));
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    bypassCSP: true,
    ignoreHTTPSErrors: true,
  });
  await context.route('**/*', (route) => {
    const headers = {
      ...route.request().headers(),
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
    };
    route.continue({ headers });
  });

  const results = [];
  for (const entry of URLS) {
    results.push(await probePage(context, entry));
  }

  await browser.close();

  results.forEach(printReport);

  const gh = results.find((r) => r.label === 'GITHUB_PAGES');
  const loc = results.find((r) => r.label === 'LOCAL_8765');
  console.log('\n' + '='.repeat(72));
  console.log('COMPARE content lengths (#tab-dailyplan innerHTML)');
  if (gh && !gh.error && loc && !loc.error) {
    console.log('  GITHUB initial:', gh.tabInnerHtmlLength, '| after click:', gh.afterClick.tabInnerHtmlLength);
    console.log('  LOCAL  initial:', loc.tabInnerHtmlLength, '| after click:', loc.afterClick.tabInnerHtmlLength);
    console.log(
      '  delta after click:',
      loc.afterClick.tabInnerHtmlLength - gh.afterClick.tabInnerHtmlLength
    );
  } else {
    console.log('  (one or both probes failed — see errors above)');
  }
})().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});