'use strict';

/**
 * Near-realtime Lens cash sync with real Expand-all matching (no Excel).
 *
 * Opens ME Lens CASH & ACHIEVEMENT, Expand-alls the hierarchy, scrapes SS rows,
 * applies them so sum(reps.cash) === header REVENUE CASH === CRM, gates, publishes.
 *
 * Headline-only patch (kpis without SS rows) is NOT used for publish — that created
 * the $21,940 vs $18,240 split. Pass --headline-only-unsafe only for diagnostics.
 *
 * Windows Master only:
 *   node src/lens_cash_header_sync.js --live --publish
 *   node src/lens_cash_header_sync.js --probe-only
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { rootDir } = require('./config');
const { loadLive } = require('./patch_live_cash_headline');
const { applyFixtureToLive, writeLive } = require('./apply_lens_cash_fixture');
const { assertLiveCashConsistency } = require('./assert_live_cash_consistency');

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
    // Default: lightweight git publish after Expand-all apply (no Excel rebuild).
    // Pass --full-dashboard to run update_dashboard.ps1 instead.
    fullDashboard: argv.includes('--full-dashboard'),
    // Unsafe: patch kpis only without SS rows (creates split — blocked from publish).
    headlineOnlyUnsafe: argv.includes('--headline-only-unsafe'),
    outDir: get('--out', path.join(rootDir, 'state')),
    waitSec: Number(get('--wait-sec', '90')) || 90,
  };
}

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function findBiFrames(page) {
  const frames = page.frames();
  const scored = [];
  for (const f of frames) {
    let url = '';
    try {
      url = f.url() || '';
    } catch (_) {
      continue;
    }
    let score = 0;
    if (url.includes(WORKS_HINT)) score += 5;
    if (/quickbi|bi\.|dashboard|report/i.test(url)) score += 3;
    if (url && url !== 'about:blank') score += 1;
    if (score > 0) scored.push({ frame: f, url, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored;
}

async function clickAchievementTabInFrame(page, frame) {
  // Prefer coordinate click (same pattern as crm_auto_exporter) because BI tabs
  // often ignore element.click() from evaluate.
  const tabCoord = await frame.evaluate(() => {
    const nodes = Array.from(
      document.querySelectorAll(
        '.bi-tab-item-text, [class*="tab-item"], [role="tab"], div, span, a, li'
      )
    );
    const target = nodes.find((t) => {
      const s = String(t.innerText || '')
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase();
      if (!s || s.length > 80) return false;
      return (
        s.includes('CASH & ACHIEVEMENT') ||
        s.includes('业绩大盘') ||
        (s.includes('ACHIEVEMENT') && s.includes('CASH'))
      );
    });
    if (!target) return null;
    const clickable =
      target.closest('.bi-tab-item, [class*="tab-item"], [role="tab"], li, a, button') || target;
    try {
      clickable.click();
    } catch (_) {}
    const r = clickable.getBoundingClientRect();
    if (!r || r.width < 2 || r.height < 2) return { clicked: true, label: (target.innerText || '').trim() };
    return {
      clicked: true,
      label: (target.innerText || '').trim().slice(0, 80),
      x: r.x,
      y: r.y,
      w: r.width,
      h: r.height,
    };
  });
  if (!tabCoord) return { ok: false, reason: 'tab-not-found' };
  if (tabCoord.x != null) {
    try {
      const fh = await frame.frameElement();
      const fb = fh ? await fh.boundingBox() : null;
      if (fb) {
        const cx = Math.round(fb.x + tabCoord.x + tabCoord.w / 2);
        const cy = Math.round(fb.y + tabCoord.y + tabCoord.h / 2);
        await page.mouse.click(cx, cy);
      }
    } catch (_) {}
  }
  return { ok: true, label: tabCoord.label || '' };
}

async function clickQueryIfPresent(frame) {
  return frame.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('button, span, div, a'));
    const btn = nodes.find((n) => {
      const t = String(n.innerText || '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      return t === 'query' || t === '查询' || t === 'search';
    });
    if (!btn) return { clicked: false };
    try {
      (btn.closest('button') || btn).click();
      return { clicked: true };
    } catch (_) {
      return { clicked: false };
    }
  });
}

function parseCashFromText(text) {
  const normalize = String(text || '').replace(/\s+/g, ' ').trim();
  let cash = null;
  let contracts = null;

  const patterns = [
    /REVENUE\s*CASH\s*[:：]?\s*([\d,]+(?:\.\d+)?)/i,
    /REVENUE\s*CASH[\s\S]{0,40}?([\d,]{3,}(?:\.\d+)?)/i,
    /现金收入\s*[:：]?\s*([\d,]+(?:\.\d+)?)/,
  ];
  for (const re of patterns) {
    const m = normalize.match(re);
    if (m) {
      cash = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(cash) && cash > 0) break;
      cash = null;
    }
  }

  const c1 = normalize.match(/CONTRACTS?\s*[:：]?\s*([\d,]+)/i);
  if (c1) contracts = Number(c1[1].replace(/,/g, ''));

  return {
    ok: cash != null && Number.isFinite(cash) && cash > 0,
    cash,
    contracts: contracts != null && Number.isFinite(contracts) ? contracts : null,
    sample: normalize.slice(0, 320),
  };
}

async function readCashHeader(frame) {
  return frame.evaluate(() => {
    const normalize = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const text = normalize(document.body && document.body.innerText);
    let cash = null;
    let contracts = null;
    const cashMatch =
      text.match(/REVENUE\s*CASH\s*[:：]?\s*([\d,]+(?:\.\d+)?)/i) ||
      text.match(/REVENUE\s*CASH[\s\S]{0,40}?([\d,]{3,}(?:\.\d+)?)/i) ||
      text.match(/现金收入\s*[:：]?\s*([\d,]+(?:\.\d+)?)/);
    if (cashMatch) cash = Number(cashMatch[1].replace(/,/g, ''));
    const contractMatch = text.match(/CONTRACTS?\s*[:：]?\s*([\d,]+)/i);
    if (contractMatch) contracts = Number(contractMatch[1].replace(/,/g, ''));

    if (cash == null) {
      const nodes = Array.from(document.querySelectorAll('div, span, td, p, label, strong, b'));
      for (let i = 0; i < nodes.length; i++) {
        const t = normalize(nodes[i].innerText);
        if (!t) continue;
        if (/REVENUE\s*CASH/i.test(t) || t.includes('现金收入')) {
          // same node: "REVENUE CASH 20,280"
          const inline = t.match(/([\d,]{3,}(?:\.\d+)?)/);
          if (inline) {
            cash = Number(inline[1].replace(/,/g, ''));
            if (cash > 0) break;
          }
          for (let j = i; j < Math.min(i + 12, nodes.length); j++) {
            const n = normalize(nodes[j].innerText).replace(/,/g, '');
            if (/^\d+(\.\d+)?$/.test(n) && Number(n) >= 100) {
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
      sample: text.slice(0, 320),
      url: location.href,
    };
  });
}

async function pollCashAcrossFrames(page, waitSec) {
  const deadline = Date.now() + waitSec * 1000;
  let last = { ok: false, cash: null, contracts: null, sample: '', frameUrl: '' };
  let attempt = 0;
  while (Date.now() < deadline) {
    attempt += 1;
    const candidates = [{ frame: page.mainFrame(), url: page.url(), score: 0 }].concat(
      await findBiFrames(page)
    );
    for (const c of candidates) {
      try {
        const header = await readCashHeader(c.frame);
        last = { ...header, frameUrl: c.url || header.url || '' };
        if (header.ok) {
          return { ...last, attempts: attempt };
        }
      } catch (_) {}
    }
    // Also parse full page content as fallback
    try {
      const content = await page.content();
      const parsed = parseCashFromText(content.replace(/<[^>]+>/g, ' '));
      if (parsed.ok) return { ...parsed, frameUrl: 'page.content', attempts: attempt };
      if (parsed.sample) last.sample = parsed.sample;
    } catch (_) {}

    if (attempt === 1 || attempt % 5 === 0) {
      console.log(
        `[lens-header] waiting for REVENUE CASH… attempt=${attempt} sample=${JSON.stringify(
          (last.sample || '').slice(0, 120)
        )}`
      );
    }
    await sleep(2000);
  }
  return { ...last, attempts: attempt };
}

async function prepareLensView(page) {
  // Give LP shell + QuickBI embed time to mount.
  await sleep(10000);
  let frames = await findBiFrames(page);
  if (!frames.length) {
    await sleep(10000);
    frames = await findBiFrames(page);
  }
  console.log(
    '[lens-header] frames',
    JSON.stringify(frames.slice(0, 6).map((f) => ({ score: f.score, url: (f.url || '').slice(0, 120) })))
  );

  // Try tab + query on every promising frame (and main frame).
  const targets = [{ frame: page.mainFrame(), url: page.url() }].concat(
    frames.map((f) => ({ frame: f.frame, url: f.url }))
  );
  for (const t of targets) {
    try {
      const tab = await clickAchievementTabInFrame(page, t.frame);
      if (tab.ok) console.log('[lens-header] tab', JSON.stringify({ ...tab, frame: (t.url || '').slice(0, 100) }));
      const q = await clickQueryIfPresent(t.frame);
      if (q && q.clicked) console.log('[lens-header] clicked Query on', (t.url || '').slice(0, 100));
    } catch (_) {}
  }
  await sleep(5000);
}

async function clickExpandAllInFrame(frame) {
  return frame.evaluate(async () => {
    const op = document.querySelector(
      '.cross-table-expand-operator, [class*="expand-operator"], .crossTable-expand-icon, th .anticon, [class*="expand-icon"]'
    );
    if (!op) return { ok: false, reason: 'no-expand-op' };
    op.scrollIntoView({ behavior: 'instant', block: 'center' });
    op.click();
    await new Promise((r) => setTimeout(r, 800));
    const items = Array.from(
      document.querySelectorAll(
        '.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item, .bi-menu-item, li, [role="menuitem"]'
      )
    );
    const exp = items.find(
      (i) =>
        (i.innerText || '').trim().toLowerCase().includes('expand all') ||
        (i.innerText || '').includes('全部展开')
    );
    if (exp) {
      exp.click();
      return { ok: true, reason: 'clicked-expand-all' };
    }
    if (items.length) {
      items[items.length - 1].click();
      return { ok: true, reason: 'clicked-last-menu-item' };
    }
    return { ok: false, reason: 'no-menu-items' };
  });
}

async function expandAllAcrossFrames(page) {
  const frames = [{ frame: page.mainFrame(), url: page.url() }].concat(
    (await findBiFrames(page)).map((f) => ({ frame: f.frame, url: f.url }))
  );
  let last = { ok: false, reason: 'no-frames' };
  for (const t of frames) {
    try {
      await t.frame.evaluate(() => {
        window.scrollTo(0, 1200);
        for (const el of Array.from(document.querySelectorAll('*'))) {
          if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = 1200;
        }
      });
      last = await clickExpandAllInFrame(t.frame);
      console.log(
        '[lens-header] expand-all',
        JSON.stringify({ ...last, frame: (t.url || '').slice(0, 100) })
      );
      if (last.ok) {
        await sleep(5000);
        return last;
      }
    } catch (e) {
      last = { ok: false, reason: e.message || String(e) };
    }
  }
  return last;
}

/**
 * Scrape EGSS-* rows after Expand-all. Cash = first large-ish number on the row;
 * contracts = following small integer when present.
 */
async function scrapeExpandedSs(frame) {
  return frame.evaluate(() => {
    const normalize = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const rows = [];
    const seen = new Set();
    const trs = Array.from(document.querySelectorAll('tr, [role="row"], .bi-table-row, div'));
    for (const el of trs) {
      const t = normalize(el.innerText);
      if (!t || t.length > 240) continue;
      const m = t.match(/\bEGSS-([A-Za-z0-9_]+)\b/i);
      if (!m) continue;
      const name = 'EGSS-' + m[1];
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      const after = t.slice(t.toLowerCase().indexOf(key) + key.length);
      const nums = [...after.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/g)].map((x) =>
        Number(String(x[1]).replace(/,/g, ''))
      );
      if (!nums.length) continue;
      // Prefer a cash-like number (>= 100) when present; else first number.
      let cashIdx = nums.findIndex((n) => n >= 100);
      if (cashIdx < 0) cashIdx = 0;
      const revenueCash = nums[cashIdx];
      let contracts = 0;
      for (let i = cashIdx + 1; i < nums.length; i++) {
        if (nums[i] >= 0 && nums[i] <= 50) {
          contracts = nums[i];
          break;
        }
      }
      seen.add(key);
      rows.push({ name, revenueCash, contracts });
    }
    return rows;
  });
}

async function scrapeSsAcrossFrames(page) {
  const frames = [{ frame: page.mainFrame(), url: page.url() }].concat(
    (await findBiFrames(page)).map((f) => ({ frame: f.frame, url: f.url }))
  );
  let best = { rows: [], frameUrl: '' };
  for (const t of frames) {
    try {
      const rows = await scrapeExpandedSs(t.frame);
      if (rows.length > best.rows.length) {
        best = { rows, frameUrl: t.url || '' };
      }
    } catch (_) {}
  }
  return best;
}

function teamCodeFromRep(live, ssName) {
  const norm = (n) =>
    String(n || '')
      .toLowerCase()
      .replace(/^egss-/, '')
      .replace(/[^a-z0-9]/g, '');
  const hit = (live.reps || []).find((r) => norm(r.name) === norm(ssName));
  if (hit && hit.team) {
    const m = String(hit.team).match(/EGSS\d+/i);
    if (m) return m[0].toUpperCase();
    return String(hit.team);
  }
  return 'UNKNOWN';
}

function buildFixtureFromScrape(header, ssRows, live) {
  const byTeam = new Map();
  for (const row of ssRows) {
    const code = teamCodeFromRep(live, row.name);
    if (!byTeam.has(code)) {
      byTeam.set(code, {
        team: 'ME-' + code + '小组',
        teamCode: code,
        revenueCash: 0,
        contracts: 0,
        ss: [],
      });
    }
    const team = byTeam.get(code);
    team.ss.push({
      name: row.name,
      revenueCash: row.revenueCash,
      contracts: row.contracts,
    });
    team.revenueCash += row.revenueCash;
    team.contracts += row.contracts;
  }

  const sumCash = ssRows.reduce((a, r) => a + r.revenueCash, 0);
  const sumContracts = ssRows.reduce((a, r) => a + r.contracts, 0);
  const contracts =
    header.contracts != null && Number.isFinite(header.contracts)
      ? header.contracts
      : sumContracts;

  return {
    fixture: {
      boardId: 'me_lens',
      tabId: 'cash_achievement',
      capturedAt: new Date().toISOString(),
      timezoneNote: 'Master PC local (Africa/Cairo when TZ set)',
      source: 'lens_expand_all_dom_live',
      header: {
        revenueCash: header.cash,
        refund: 0,
        cashRefund: header.cash,
        contracts,
        unitPrice: contracts ? Math.round(header.cash / contracts) : null,
        basicCashTarget: null,
        cashAchievement: null,
      },
      expandAll: true,
      hierarchy: {
        area: 'EG',
        bigTeam: 'MEKSA-EGSS01大组',
        teams: Array.from(byTeam.values()),
      },
      notes: [
        'Live Expand-all DOM scrape — header must equal sum(SS) before publish.',
      ],
    },
    sumCash,
    sumContracts,
  };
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
        if (!/cash|revenue|achieve|order|sales|ssdata|dataset|query|measure|data/i.test(url)) return;
        apiHits.push({
          status: res.status(),
          url: url.slice(0, 500),
          at: new Date().toISOString(),
        });
      } catch (_) {}
    });

    console.log('[lens-header] opening ' + LENS_URL);
    await page.goto(LENS_URL, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await prepareLensView(page);

    const header = await pollCashAcrossFrames(page, args.waitSec);
    console.log('[lens-header] header', JSON.stringify(header));

    const probePath = path.join(args.outDir, 'lens_cash_api_probe.json');
    fs.writeFileSync(
      probePath,
      JSON.stringify(
        {
          capturedAt: new Date().toISOString(),
          header,
          candidateApiUrls: apiHits.slice(0, 120),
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
      throw new Error(
        'Could not read REVENUE CASH from Lens header DOM after waiting. Open Lens manually in automation profile and confirm CASH & ACHIEVEMENT KPIs are visible, then retry.'
      );
    }

    if (args.headlineOnlyUnsafe) {
      throw new Error(
        'Refusing --headline-only-unsafe: site publish requires Expand-all SS match. Remove the flag and re-run.'
      );
    }

    // Real match path: Expand-all → scrape SS → apply → consistency gate → publish
    const expand = await expandAllAcrossFrames(page);
    if (!expand.ok) {
      throw new Error(
        'Expand-all failed (' +
          (expand.reason || 'unknown') +
          '). Cannot publish without SS-level match to Lens header.'
      );
    }

    const scraped = await scrapeSsAcrossFrames(page);
    console.log(
      '[lens-header] scraped SS rows=' +
        scraped.rows.length +
        ' frame=' +
        JSON.stringify((scraped.frameUrl || '').slice(0, 120))
    );
    if (!scraped.rows.length) {
      throw new Error(
        'Expand-all OK but no EGSS-* SS rows scraped. Check Lens hierarchy table visibility and retry.'
      );
    }

    const loaded = loadLive(args.livePath);
    const liveObj = loaded.live;
    const built = buildFixtureFromScrape(header, scraped.rows, liveObj);
    const sumCash = built.sumCash;
    if (sumCash !== header.cash) {
      throw new Error(
        `Expand-all SS sum $${sumCash} ≠ Lens header REVENUE CASH $${header.cash}. Refusing publish until scrape matches CRM header.`
      );
    }
    if (
      header.contracts != null &&
      Number.isFinite(header.contracts) &&
      built.sumContracts !== header.contracts
    ) {
      throw new Error(
        `Expand-all SS contracts sum ${built.sumContracts} ≠ Lens header CONTRACTS ${header.contracts}. Refusing publish until scrape matches CRM.`
      );
    }

    const fixturePath = path.join(args.outDir, 'lens_cash_expand_all_live.json');
    fs.writeFileSync(fixturePath, JSON.stringify(built.fixture, null, 2), 'utf8');
    console.log('[lens-header] wrote fixture ' + fixturePath);

    const summary = applyFixtureToLive(liveObj, built.fixture, {
      sourceLabel: 'lens_expand_all_dom_live',
    });
    // Stamp generation time in Cairo-ish local wall on Master
    const now = new Date();
    const p = (n) => String(n).padStart(2, '0');
    liveObj.meta.generatedAt =
      now.getFullYear() +
      '-' +
      p(now.getMonth() + 1) +
      '-' +
      p(now.getDate()) +
      ' ' +
      p(now.getHours()) +
      ':' +
      p(now.getMinutes()) +
      ':' +
      p(now.getSeconds());

    const gate = assertLiveCashConsistency(liveObj);
    if (!gate.ok) {
      console.error('[lens-header] consistency gate', JSON.stringify(gate.issues));
      throw new Error('Consistency gate failed after Expand-all apply');
    }
    writeLive(args.livePath, liveObj);
    console.log(
      `[lens-header] applied Expand-all live ${summary.revenueCash} / contracts ${summary.contracts} ss=${summary.ssPatched}`
    );

    const resultPath = path.join(args.outDir, 'lens_cash_header_last.json');
    fs.writeFileSync(
      resultPath,
      JSON.stringify(
        {
          ok: true,
          mode: 'expand_all_match',
          at: new Date().toISOString(),
          cash: header.cash,
          contracts: header.contracts,
          ssRows: scraped.rows.length,
          sumSsCash: sumCash,
          livePath: args.livePath,
          fixturePath,
          frameUrl: header.frameUrl || null,
        },
        null,
        2
      ),
      'utf8'
    );

    if (args.publish) {
      if (args.fullDashboard) {
        if (!fs.existsSync(args.dashboardPs1)) {
          throw new Error('Publish script missing: ' + args.dashboardPs1);
        }
        console.log('[lens-header] full publish via ' + args.dashboardPs1);
        const pub = spawnSync(
          'powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', args.dashboardPs1],
          { stdio: 'inherit' }
        );
        if (pub.status !== 0) throw new Error('update_dashboard.ps1 exit ' + pub.status);
        // Re-apply Expand-all fixture after Excel rebuild so stale workbook cannot wipe match.
        const again = loadLive(args.livePath);
        const againLive = again.live || again;
        applyFixtureToLive(againLive, built.fixture, { sourceLabel: 'lens_expand_all_dom_live' });
        const gate2 = assertLiveCashConsistency(againLive);
        if (!gate2.ok) throw new Error('Consistency gate failed after full dashboard rebuild');
        writeLive(args.livePath, againLive);
        console.log('[lens-header] re-applied Expand-all fixture after full dashboard rebuild');
      }

      const lightPs1 = path.join(rootDir, 'windows', 'Publish-LiveCrmHeadline.ps1');
      if (!fs.existsSync(lightPs1)) {
        throw new Error('Missing lightweight publisher: ' + lightPs1);
      }
      const msg =
        'Expand-all cash match ' +
        header.cash +
        (header.contracts != null ? ' / contracts ' + header.contracts : '');
      console.log('[lens-header] lightweight publish: ' + lightPs1);
      const light = spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          lightPs1,
          '-RepoRoot',
          path.join(rootDir, '..'),
          '-Message',
          msg,
        ],
        { stdio: 'inherit' }
      );
      if (light.status !== 0) throw new Error('Publish-LiveCrmHeadline.ps1 exit ' + light.status);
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

module.exports = { readCashHeader, parseCashFromText };
