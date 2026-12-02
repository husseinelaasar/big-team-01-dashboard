'use strict';

/**
 * Near-realtime Lens cash headline sync (no Excel download).
 *
 * Opens ME Lens CASH & ACHIEVEMENT via automation Chrome profile, reads the
 * on-screen REVENUE CASH (and CONTRACTS when visible), patches live_crm_data.js,
 * optionally publishes via update_dashboard.ps1, and writes a network probe log
 * of candidate API URLs for a future pure-API path.
 *
 * Proven igateway student APIs do NOT currently expose Lens team REVENUE CASH —
 * this DOM header path is the fast bridge until that API is identified.
 *
 * Windows Master only:
 *   node src/lens_cash_header_sync.js --live
 *   node src/lens_cash_header_sync.js --live --publish
 *   node src/lens_cash_header_sync.js --probe-only
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { rootDir } = require('./config');
const { patchLive, loadLive } = require('./patch_live_cash_headline');

const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEFAULT_PROFILE = 'D:\\Lens\\automation_chrome_profile';
const DEFAULT_PUPPETEER = 'D:\\Lens\\node_modules\\puppeteer-core';
const LENS_URL = 'https://lp.51talkjr.com/#/data-center/business/SA-SSdata';
const WORKS_HINT = '9255940d';

function parseArgs(argv) {
  const get = (k, d) => argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) || d;
  return {
    liveRun: argv.includes('--live'),
    probeOnly: argv.includes('--probe-only'),
    publish: argv.includes('--publish'),
    headless: argv.includes('--headless'),
    livePath: get('--live-file', path.join(rootDir, '..', 'live_crm_data.js')),
    chromePath: process.env.LENS_CHROME_PATH || get('--chrome', DEFAULT_CHROME),
    profileDir: process.env.LENS_AUTOMATION_PROFILE || get('--profile', DEFAULT_PROFILE),
    puppeteerPath: process.env.LENS_PUPPETEER_PATH || get('--puppeteer', DEFAULT_PUPPETEER),
    dashboardPs1: get('--dashboard', 'D:\\Lens\\Dashboard\\update_dashboard.ps1'),
    outDir: get('--out', path.join(rootDir, 'state')),
  };
}

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function findBiFrame(page, hint, tries = 20) {
  for (let i = 0; i < tries; i++) {
    const frames = page.frames();
    const hit = frames.find((f) => {
      try {
        const u = f.url() || '';
        return u.includes(hint) || u.includes('quickbi') || u.includes('bi.');
      } catch {
        return false;
      }
    });
    if (hit) return hit;
    await sleep(1000);
  }
  return null;
}

async function selectAchievementTab(frame) {
  return frame.evaluate(() => {
    const tabTexts = Array.from(
      document.querySelectorAll('.bi-tab-item-text, [class*="tab-item"], [role="tab"]')
    );
    const target = tabTexts.find((t) => {
      const s = (t.innerText || '').toUpperCase();
      return s.includes('CASH & ACHIEVEMENT') || s.includes('业绩大盘') || s.includes('ACHIEVEMENT');
    });
    if (!target) return { ok: false, reason: 'tab-not-found' };
    const clickable = target.closest('.bi-tab-item, [class*="tab-item"], [role="tab"]') || target;
    try {
      clickable.click();
    } catch (_) {}
    return { ok: true, label: (target.innerText || '').trim().slice(0, 80) };
  });
}

async function readCashHeader(frame) {
  return frame.evaluate(() => {
    const normalize = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const text = normalize(document.body && document.body.innerText);
    // Prefer labeled REVENUE CASH near the KPI strip.
    let cash = null;
    let contracts = null;
    const cashMatch = text.match(/REVENUE\s*CASH\s*[:\s]*([\d,]+(?:\.\d+)?)/i);
    if (cashMatch) cash = Number(cashMatch[1].replace(/,/g, ''));
    const contractMatch = text.match(/CONTRACTS?\s*[:\s]*([\d,]+)/i);
    if (contractMatch) contracts = Number(contractMatch[1].replace(/,/g, ''));

    // Fallback: scan elements that look like big KPI numbers next to revenue labels.
    if (cash == null) {
      const nodes = Array.from(document.querySelectorAll('div, span, td, p, label'));
      for (let i = 0; i < nodes.length; i++) {
        const t = normalize(nodes[i].innerText);
        if (/^REVENUE\s*CASH$/i.test(t) || /^REVENUE CASH/i.test(t)) {
          for (let j = i; j < Math.min(i + 8, nodes.length); j++) {
            const n = normalize(nodes[j].innerText).replace(/,/g, '');
            if (/^\d+(\.\d+)?$/.test(n) && Number(n) > 0) {
              cash = Number(n);
              break;
            }
          }
        }
        if (cash != null) break;
      }
    }

    return {
      ok: cash != null && Number.isFinite(cash) && cash > 0,
      cash,
      contracts: contracts != null && Number.isFinite(contracts) ? contracts : null,
      sample: text.slice(0, 240),
    };
  });
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  ensureDir(args.outDir);

  if (!args.liveRun && !args.probeOnly) {
    console.log('[lens-header] Usage: --live [--publish] | --probe-only');
    console.log('[lens-header] Note: proven CRM student APIs do not expose Lens REVENUE CASH yet.');
    console.log('[lens-header] This path reads the Lens header in Chrome (no Excel download).');
    process.exit(0);
  }

  if (!fs.existsSync(args.profileDir)) {
    throw new Error('Automation profile missing: ' + args.profileDir);
  }
  if (!fs.existsSync(args.puppeteerPath)) {
    throw new Error('puppeteer-core missing: ' + args.puppeteerPath);
  }

  const puppeteer = require(args.puppeteerPath);
  const apiHits = [];
  const browser = await puppeteer.launch({
    executablePath: args.chromePath,
    headless: args.headless ? 'new' : false,
    defaultViewport: null,
    userDataDir: args.profileDir,
    args: ['--start-maximized', '--disable-popup-blocking'],
  });

  try {
    const page = (await browser.pages())[0] || (await browser.newPage());
    page.on('response', async (res) => {
      try {
        const url = res.url();
        if (!/igateway|quickbi|51talk|ams\.|crm\./i.test(url)) return;
        if (!/cash|revenue|achieve|order|sales|ssdata|dataset|query|measure/i.test(url)) return;
        apiHits.push({
          status: res.status(),
          url: url.slice(0, 500),
          at: new Date().toISOString(),
        });
      } catch (_) {}
    });

    console.log('[lens-header] opening ' + LENS_URL);
    await page.goto(LENS_URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await sleep(8000);

    let biFrame = await findBiFrame(page, WORKS_HINT, 30);
    if (!biFrame) throw new Error('QuickBI frame not found — is automation profile logged in?');

    const tab = await selectAchievementTab(biFrame);
    console.log('[lens-header] tab', JSON.stringify(tab));
    await sleep(5000);
    biFrame = (await findBiFrame(page, WORKS_HINT, 10)) || biFrame;

    const header = await readCashHeader(biFrame);
    console.log('[lens-header] header', JSON.stringify(header));

    const probePath = path.join(args.outDir, 'lens_cash_api_probe.json');
    fs.writeFileSync(
      probePath,
      JSON.stringify(
        {
          capturedAt: new Date().toISOString(),
          header,
          candidateApiUrls: apiHits.slice(0, 80),
          note: 'Candidates for a future pure-API cash sync. Validate against Lens REVENUE CASH before wiring.',
        },
        null,
        2
      ),
      'utf8'
    );
    console.log('[lens-header] wrote probe ' + probePath + ' hits=' + apiHits.length);

    if (args.probeOnly) return;

    if (!header.ok) {
      throw new Error('Could not read REVENUE CASH from Lens header DOM');
    }

    const { live } = loadLive(args.livePath);
    const summary = patchLive(live, {
      cash: header.cash,
      contracts: header.contracts,
      source: 'lens_header_dom',
    });
    fs.writeFileSync(args.livePath, 'window.__LIVE_CRM_DATA__ = ' + JSON.stringify(live) + ';\n', 'utf8');
    console.log(
      `[lens-header] patched live ${summary.prevCash} -> ${summary.nextCash}` +
        (header.contracts != null ? ` contracts ${summary.prevContracts} -> ${summary.nextContracts}` : '')
    );

    const resultPath = path.join(args.outDir, 'lens_cash_header_last.json');
    fs.writeFileSync(
      resultPath,
      JSON.stringify(
        {
          ok: true,
          at: new Date().toISOString(),
          cash: header.cash,
          contracts: header.contracts,
          prevCash: summary.prevCash,
          livePath: args.livePath,
        },
        null,
        2
      ),
      'utf8'
    );

    if (args.publish) {
      if (!fs.existsSync(args.dashboardPs1)) {
        throw new Error('Publish script missing: ' + args.dashboardPs1);
      }
      console.log('[lens-header] publishing via ' + args.dashboardPs1);
      const pub = spawnSync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', args.dashboardPs1],
        { stdio: 'inherit' }
      );
      if (pub.status !== 0) throw new Error('update_dashboard.ps1 exit ' + pub.status);
    } else {
      console.log('[lens-header] skipped publish (pass --publish to push site)');
    }
  } finally {
    await browser.close().catch(() => {});
  }
}

if (require.main === module) {
  run().catch((e) => {
    console.error('[lens-header] FAIL: ' + e.message);
    process.exit(1);
  });
}

module.exports = { readCashHeader, selectAchievementTab };
