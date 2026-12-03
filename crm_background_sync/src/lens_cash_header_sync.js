'use strict';

/**
 * Near-realtime Lens cash sync with real Expand-all matching.
 *
 * Opens ME Lens CASH & ACHIEVEMENT, Expand-alls the hierarchy, scrapes SS rows
 * (or hierarchy ⋯ Export xlsx if DOM ss=0), applies so sum(reps.cash) === header
 * REVENUE CASH, gates, publishes.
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
const { spawnSync, execFileSync } = require('child_process');
const { rootDir } = require('./config');
const { loadLive } = require('./patch_live_cash_headline');
const { applyFixtureToLive, writeLive } = require('./apply_lens_cash_fixture');
const { assertLiveCashConsistency } = require('./assert_live_cash_consistency');
const {
  exportHierarchyCashRows,
  rowsToFixture,
  findNewestAreaXlsx,
  parseAreaExportXlsx,
  exporterTargetDir,
  DOWNLOADS_DIR,
} = require('./export_hierarchy_cash');

const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEFAULT_PROFILE = 'D:\\Lens\\automation_chrome_profile';
const DEFAULT_PUPPETEER = 'D:\\Lens\\node_modules\\puppeteer-core';
const LENS_URL = 'https://lp.51talkjr.com/#/data-center/business/SA-SSdata';
const WORKS_HINT = '9255940d';
/** Printed every run (first line) so Master logs prove the pulled commit is active. */
const BUILD_STAMP = 'hierarchy-export-v1h-20261203';
const REQUIRED_STAMP_FILE = path.join(__dirname, '..', 'REQUIRED_BUILD_STAMP');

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
    // When DOM Expand-all scrape cannot match header, run full Master Expand-all publish.
    fallbackMaster: !argv.includes('--no-fallback-master'),
    outDir: get('--out', path.join(rootDir, 'state')),
    waitSec: Number(get('--wait-sec', '90')) || 90,
    scrapeWaitSec: Number(get('--scrape-wait-sec', '45')) || 45,
  };
}

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Same approach as crm_auto_exporter: stop Chrome holding automation_chrome_profile
 * and clear SingletonLock so Puppeteer can launch.
 */
function sanitizeChromeProfile(profileDir) {
  console.log('[lens-header] sanitizing automation Chrome profile lock…');
  try {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'chrome.exe' -and $_.CommandLine -like '*automation_chrome_profile*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
      ],
      { stdio: 'ignore' }
    );
  } catch (_) {}
  const end = Date.now() + 800;
  while (Date.now() < end) {}
  const lockFiles = [
    'DevToolsActivePort',
    'LOCK',
    'SingletonLock',
    'SingletonSocket',
    'SingletonCookie',
    'lockfile',
  ];
  for (const lf of lockFiles) {
    try {
      const p = path.join(profileDir, lf);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch (_) {}
  }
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

async function clickLabeledControlInFrame(page, frame, matchers, opts = {}) {
  // Prefer CDP coordinate click — QuickBI often ignores element.click().
  const maxLen = opts.maxLen != null ? opts.maxLen : 100;
  const tabCoord = await frame.evaluate(
    (matcherList, limit) => {
      const nodes = Array.from(
        document.querySelectorAll(
          '.bi-tab-item-text, [class*="tab-item"], [role="tab"], [role="option"], .ant-select-item, div, span, a, li, button, label'
        )
      );
      const target = nodes.find((t) => {
        const s = String(t.innerText || '')
          .replace(/\s+/g, ' ')
          .trim();
        if (!s || s.length > limit) return false;
        const up = s.toUpperCase();
        return matcherList.some((m) => {
          const mm = String(m || '').toUpperCase();
          return up.includes(mm) || s.includes(String(m || ''));
        });
      });
      if (!target) return null;
      const clickable =
        target.closest(
          '.bi-tab-item, [class*="tab-item"], [role="tab"], [role="option"], .ant-select-item, li, a, button, label'
        ) || target;
      try {
        clickable.click();
      } catch (_) {}
      const r = clickable.getBoundingClientRect();
      if (!r || r.width < 2 || r.height < 2) {
        return { clicked: true, label: (target.innerText || '').trim().slice(0, 80) };
      }
      return {
        clicked: true,
        label: (target.innerText || '').trim().slice(0, 80),
        x: r.x,
        y: r.y,
        w: r.width,
        h: r.height,
      };
    },
    matchers,
    maxLen
  );
  if (!tabCoord) return { ok: false, reason: 'label-not-found' };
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

function inventoryFilterLabels(frame) {
  return frame.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const out = [];
    const nodes = Array.from(
      document.querySelectorAll(
        '.bi-tab-item-text, [class*="tab-item"], [role="tab"], [role="option"], .ant-select-item, .ant-select-selection-item, .ant-tag, .ant-checkbox-wrapper, label, li, span, div, a, button'
      )
    );
    for (const el of nodes) {
      const t = norm(el.innerText);
      if (!t || t.length > 60 || t.length < 2) continue;
      if (/exclude\s*mode/i.test(t)) continue;
      if (
        /fixed|class|product|line|open\s*class|班|课|产品|teacher|sales|revenue/i.test(t) ||
        t.length <= 24
      ) {
        out.push(t);
      }
    }
    return Array.from(new Set(out)).slice(0, 40);
  });
}

/**
 * Select Fixed class (Sales Ledger). v1f learned Product-line click often opens
 * only "Exclude mode" (filter chrome) — values live in the Multiple-choices select,
 * or Fixed class is a separate tab/chip. Never treat Exclude mode as success.
 */
async function clickFixedClassIfPresent(page, frame) {
  const cdpClick = async (box) => {
    if (!box || box.x == null) return;
    try {
      const fh = await frame.frameElement();
      const fb = fh ? await fh.boundingBox() : null;
      if (!fb) return;
      await page.mouse.click(
        Math.round(fb.x + box.x + Math.max(box.w || 4, 4) / 2),
        Math.round(fb.y + box.y + Math.max(box.h || 4, 4) / 2)
      );
    } catch (_) {}
  };

  const pickFixedFromOpenMenus = async () => {
    const portal = await frame.evaluate(() => {
      const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
      const items = Array.from(
        document.querySelectorAll(
          '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item, .ant-select-item-option, [role="option"], .ant-select-item-option-content, .ant-checkbox-wrapper, label, li'
        )
      );
      const menu = items
        .map((i) => norm(i.innerText))
        .filter((t) => t && t.length <= 80 && !/^exclude\s*mode$/i.test(t))
        .slice(0, 20);
      const hit = items.find((el) => {
        const t = norm(el.innerText);
        if (!t || t.length > 48) return false;
        if (/exclude\s*mode|teacher/i.test(t)) return false;
        const u = t.toUpperCase();
        return (
          u === 'FIXED CLASS' ||
          u.includes('FIXED CLASS') ||
          u.includes('FIXEDCLASS') ||
          t.includes('固定班') ||
          t.includes('固定课') ||
          t.includes('固定班级')
        );
      });
      if (!hit) return { ok: false, reason: 'fixed-class-option-not-found', menu };
      const r = hit.getBoundingClientRect();
      try {
        hit.click();
      } catch (_) {}
      return {
        ok: true,
        reason: 'menu-fixed-class',
        label: norm(hit.innerText).slice(0, 60),
        x: r.x,
        y: r.y,
        w: r.width,
        h: r.height,
        menu,
      };
    });
    if (portal.ok) await cdpClick(portal);
    return portal;
  };

  // A) Direct Fixed class tab/chip (not under Product line)
  const direct = await frame.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const nodes = Array.from(
      document.querySelectorAll(
        '.bi-tab-item-text, [class*="tab-item"], [role="tab"], .ant-radio-wrapper, .ant-tag, .ant-select-selection-item, span, div, a, button, label'
      )
    );
    const hit = nodes.find((el) => {
      const t = norm(el.innerText);
      if (!t || t.length > 40) return false;
      if (/teacher|exclude\s*mode/i.test(t)) return false;
      const u = t.toUpperCase();
      return (
        u === 'FIXED CLASS' ||
        /^FIXED\s*CLASS\b/.test(u) ||
        t === '固定班' ||
        t === '固定课' ||
        t === '固定班级'
      );
    });
    if (!hit) return { ok: false };
    const clickable =
      hit.closest(
        '.bi-tab-item, [class*="tab-item"], [role="tab"], .ant-radio-wrapper, .ant-tag, button, a, label'
      ) || hit;
    const r = clickable.getBoundingClientRect();
    try {
      clickable.click();
    } catch (_) {}
    return {
      ok: true,
      reason: 'direct-fixed-class',
      label: norm(hit.innerText).slice(0, 60),
      x: r.x,
      y: r.y,
      w: r.width,
      h: r.height,
      steps: ['direct-fixed-class'],
    };
  });
  if (direct.ok) {
    await cdpClick(direct);
    return direct;
  }

  // B) Open Product line VALUE select (Multiple choices), not Exclude-mode chrome
  const opened = await frame.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const steps = [];
    const all = Array.from(document.querySelectorAll('*'));
    const productLabel = all.find((el) => {
      const t = norm(el.innerText);
      if (!t || t.length > 40) return false;
      if (el.children && el.children.length > 4) return false;
      return /^product\s*line$/i.test(t) || t === '产品线';
    });

    const avoidExclude = (el) => {
      const t = norm(el && el.innerText);
      return !/exclude\s*mode/i.test(t);
    };

    let opener = null;
    if (productLabel) {
      // Walk up a few parents; prefer .ant-select that shows Multiple choices
      let host = productLabel.parentElement;
      for (let i = 0; i < 6 && host; i++) {
        const selects = Array.from(host.querySelectorAll('.ant-select-selector, .ant-select'));
        const valueSelect = selects.find((s) => {
          const t = norm(s.innerText);
          return (
            avoidExclude(s) &&
            (/multiple\s*choices|product\s*line|产品线/i.test(t) || t.length < 80)
          );
        });
        if (valueSelect) {
          opener = valueSelect;
          break;
        }
        host = host.parentElement;
      }
      // Sibling search to the right of the label
      if (!opener && productLabel.parentElement) {
        const sibs = Array.from(productLabel.parentElement.querySelectorAll('.ant-select-selector'));
        opener = sibs.find(avoidExclude) || null;
      }
    }

    if (!opener) {
      const selects = Array.from(document.querySelectorAll('.ant-select-selector'));
      opener =
        selects.find((s) => {
          const t = norm(s.innerText);
          return /product\s*line/i.test(t) && avoidExclude(s);
        }) ||
        selects.find((s) => {
          const t = norm(s.innerText);
          // Heuristic: filter row Multi choices near Product line label in page text order
          return /^multiple\s*choices$/i.test(t) && avoidExclude(s);
        }) ||
        null;
    }

    if (!opener) {
      return { ok: false, reason: 'product-line-select-not-found', needOption: false, steps };
    }

    // Prefer clicking the search input / arrow inside selector, not mode toggles
    const input =
      opener.querySelector('input') ||
      opener.querySelector('.ant-select-selection-search') ||
      opener;
    try {
      input.click();
    } catch (_) {}
    try {
      opener.click();
    } catch (_) {}
    const r = (input.getBoundingClientRect && input.getBoundingClientRect()) || opener.getBoundingClientRect();
    steps.push('opened-product-value-select');
    return {
      ok: false,
      reason: 'opened-product-value-select',
      needOption: true,
      label: norm(opener.innerText).slice(0, 60),
      x: r.x,
      y: r.y,
      w: r.width,
      h: r.height,
      steps,
    };
  });

  if (opened && opened.x != null) await cdpClick(opened);

  if (opened && opened.needOption) {
    await sleep(700);
    // Type to filter options if search input focused
    try {
      await page.keyboard.type('Fixed', { delay: 40 });
      await sleep(500);
    } catch (_) {}

    let picked = await pickFixedFromOpenMenus();
    if (picked.ok) {
      return {
        ok: true,
        reason: picked.reason,
        label: picked.label,
        menu: picked.menu,
        steps: (opened.steps || []).concat(['typed-Fixed', picked.reason]),
      };
    }

    // Clear search and try without filter
    try {
      for (let i = 0; i < 8; i++) await page.keyboard.press('Backspace');
      await sleep(300);
    } catch (_) {}
    picked = await pickFixedFromOpenMenus();
    if (picked.ok) {
      return {
        ok: true,
        reason: picked.reason,
        label: picked.label,
        menu: picked.menu,
        steps: (opened.steps || []).concat([picked.reason]),
      };
    }

    const candidates = await inventoryFilterLabels(frame);
    return {
      ok: false,
      reason: 'fixed-class-option-not-found',
      menu: picked.menu || ['Exclude mode?'],
      candidates,
      askUser:
        'Product line dropdown did not list Fixed class (often only Exclude mode). Please reply with the exact option labels you see under Product line Multiple choices (screenshot or typed list).',
      steps: opened.steps || [],
    };
  }

  const plain = await clickLabeledControlInFrame(
    page,
    frame,
    ['Fixed class', 'Fixed Class', 'FIXED CLASS', '固定班', '固定课', '固定班级'],
    { maxLen: 64 }
  );
  if (plain.ok) return { ...plain, reason: 'plain-label', steps: ['plain-label'] };

  const candidates = await inventoryFilterLabels(frame);
  return {
    ok: false,
    reason: (opened && opened.reason) || 'label-not-found',
    candidates,
    askUser:
      'Could not find Fixed class control. Please send the exact Product line option labels (or where Fixed class appears on ME Lens).',
    steps: (opened && opened.steps) || [],
  };
}

async function verifySalesLedgerReady(frame) {
  // Negative example (Hussein screenshot): Area table with VALID / FIXED / UNFIXED /
  // % PARTICIPATING = Fixed Teachers board, NOT Sales Ledger. Refuse that UI.
  return frame.evaluate(() => {
    const text = String((document.body && document.body.innerText) || '').replace(/\s+/g, ' ');
    const hasRevenue = /REVENUE\s*CASH/i.test(text) || /现金收入/.test(text);
    const hasContractsCol = /\bCONTRACTS?\b/i.test(text) || /订单/.test(text);
    const teacherColHits = [
      /\bVALID\b/i.test(text),
      /\bUNFIXED\b/i.test(text),
      /%\s*PARTICIPATING/i.test(text),
      /PARTICIPATING/i.test(text),
      /Fixed\s*Teachers/i.test(text),
      /Teacher\s*Name/i.test(text),
      /授课/.test(text),
      /教师/.test(text),
    ].filter(Boolean).length;
    // FIXED alone is ambiguous (Product line Fixed class); require teacher-ish neighbors.
    const hasTeacherBoard =
      teacherColHits >= 2 ||
      (/Fixed\s*Teachers/i.test(text) && !hasRevenue) ||
      (/\bVALID\b/i.test(text) && /\bUNFIXED\b/i.test(text));
    const productLineStillOpen =
      /Product\s*line\s*Multiple\s*choices/i.test(text) &&
      !/Product\s*line[\s\S]{0,40}Fixed\s*class/i.test(text);
    const hasFixedSelected =
      (/Fixed\s*class/i.test(text) || /固定班/.test(text) || /固定课/.test(text)) &&
      !hasTeacherBoard;
    const ok = hasRevenue && hasContractsCol && hasFixedSelected && !hasTeacherBoard;
    return {
      hasRevenue,
      hasContractsCol,
      hasTeacherBoard,
      teacherColHits,
      productLineStillOpen,
      hasFixedSelected,
      ok,
      note: hasTeacherBoard
        ? 'Teachers board UI (VALID/FIXED/UNFIXED/% PARTICIPATING) — need CASH & ACHIEVEMENT Sales Ledger'
        : null,
    };
  });
}

async function clickAchievementTabInFrame(page, frame) {
  return clickLabeledControlInFrame(
    page,
    frame,
    ['CASH & ACHIEVEMENT', 'ACHIEVEMENT(hourly update)', '业绩大盘'],
    { maxLen: 80 }
  );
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

  // BI embed first, then shell. Order matters: Fixed class → CASH & ACHIEVEMENT → Query.
  const targets = frames
    .map((f) => ({ frame: f.frame, url: f.url }))
    .concat([{ frame: page.mainFrame(), url: page.url() }]);

  for (const t of targets) {
    try {
      const fixed = await clickFixedClassIfPresent(page, t.frame);
      if (fixed.ok) {
        console.log(
          '[lens-header] fixed-class',
          JSON.stringify({ ...fixed, frame: (t.url || '').slice(0, 100) })
        );
        await sleep(2500);
      }
    } catch (_) {}
  }

  let cashTabOk = false;
  for (const t of targets) {
    try {
      const tab = await clickAchievementTabInFrame(page, t.frame);
      if (tab.ok) {
        cashTabOk = true;
        console.log(
          '[lens-header] tab',
          JSON.stringify({ ...tab, frame: (t.url || '').slice(0, 100) })
        );
        await sleep(4000);
      }
      const q = await clickQueryIfPresent(t.frame);
      if (q && q.clicked) console.log('[lens-header] clicked Query on', (t.url || '').slice(0, 100));
    } catch (_) {}
  }
  if (!cashTabOk) {
    console.log('[lens-header] warn: CASH & ACHIEVEMENT tab not clicked — Expand-all may miss hierarchy');
  }
  await sleep(5000);
}

/** Re-assert Fixed class + CASH tab; require both before Expand/Export (Sales Ledger). */
async function ensureCashAchievementReady(page) {
  const frames = (await findBiFrames(page)).map((f) => ({ frame: f.frame, url: f.url }));
  frames.push({ frame: page.mainFrame(), url: page.url() });
  let fixedOk = false;
  let cashOk = false;
  let salesOk = false;
  let lastTab = null;
  let lastFixed = null;
  let lastVerify = null;

  for (let pass = 1; pass <= 3 && !(fixedOk && cashOk); pass++) {
    for (const t of frames) {
      try {
        const fixed = await clickFixedClassIfPresent(page, t.frame);
        lastFixed = { ...fixed, frame: (t.url || '').slice(0, 100), pass };
        console.log('[lens-header] pre-expand fixed-class', JSON.stringify(lastFixed));
        if (fixed.ok) {
          fixedOk = true;
          await sleep(1500);
          const q = await clickQueryIfPresent(t.frame);
          if (q && q.clicked) {
            console.log('[lens-header] pre-expand Query after Fixed class');
            await sleep(3500);
          } else {
            await sleep(2000);
          }
        }
        const tab = await clickAchievementTabInFrame(page, t.frame);
        console.log(
          '[lens-header] pre-expand tab',
          JSON.stringify({ ...tab, frame: (t.url || '').slice(0, 100), pass })
        );
        if (tab.ok) {
          cashOk = true;
          lastTab = tab;
          await sleep(4000);
        }
        if (fixed.ok || cashOk) {
          const v = await verifySalesLedgerReady(t.frame);
          lastVerify = v;
          console.log('[lens-header] sales-ledger-verify', JSON.stringify(v));
          if (v.hasTeacherBoard) {
            console.log(
              '[lens-header] REFUSE Teachers board UI (VALID/FIXED/UNFIXED/% PARTICIPATING) — not Sales Ledger'
            );
            fixedOk = false;
            salesOk = false;
          } else if (v.ok) {
            salesOk = true;
          }
        }
        if (fixedOk && cashOk && salesOk) break;
      } catch (_) {}
    }
  }

  const teacherBlocked = !!(lastVerify && lastVerify.hasTeacherBoard);
  return {
    ok: cashOk && fixedOk && salesOk && !teacherBlocked,
    fixedOk: fixedOk && !teacherBlocked,
    cashOk,
    salesOk: salesOk && !teacherBlocked,
    reason: teacherBlocked
      ? 'teachers-board-ui'
      : !fixedOk
        ? 'fixed-class-not-ready'
        : !cashOk
          ? 'cash-tab-not-ready'
          : !salesOk
            ? 'sales-ledger-not-ready'
            : 'ready',
    tab: lastTab,
    fixed: lastFixed,
    verify: lastVerify,
  };
}

function findHierarchyCardInFrame(frame) {
  return frame.evaluate(() => {
    const allEls = Array.from(document.querySelectorAll('*'));
    const titleEl = allEls.find((el) => {
      const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
      if (!t || t.length > 80) return false;
      return t === 'Area/Big Team/Small Team/SS' || t.startsWith('Area/Big Team');
    });
    if (!titleEl) return { ok: false, reason: 'no-hierarchy-title' };
    const card =
      titleEl.closest(
        '.component-card-wrapper, .bi-layout-tile, .react-grid-item, [class*="card-wrapper"], [class*="tile"]'
      ) || titleEl.parentElement;
    if (!card) return { ok: false, reason: 'no-hierarchy-card' };
    card.scrollIntoView({ behavior: 'instant', block: 'center' });
    return { ok: true, reason: 'hierarchy-card' };
  });
}

async function pollHierarchyReady(page, waitSec) {
  const deadline = Date.now() + waitSec * 1000;
  let last = { ok: false, reason: 'timeout' };
  while (Date.now() < deadline) {
    const frames = (await findBiFrames(page)).map((f) => ({ frame: f.frame, url: f.url }));
    for (const t of frames) {
      try {
        await t.frame.evaluate(() => {
          window.scrollTo(0, 1500);
          for (const el of Array.from(document.querySelectorAll('*'))) {
            if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = 1500;
          }
        });
        last = await findHierarchyCardInFrame(t.frame);
        last.frameUrl = (t.url || '').slice(0, 100);
        if (last.ok) return last;
      } catch (_) {}
    }
    await sleep(2000);
  }
  return last;
}

async function locateExpandOp(frame) {
  return frame.evaluate(() => {
    const allEls = Array.from(document.querySelectorAll('*'));
    const titleEl = allEls.find((el) => {
      const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
      if (!t || t.length > 80) return false;
      return t === 'Area/Big Team/Small Team/SS' || t.startsWith('Area/Big Team');
    });
    const card = titleEl
      ? titleEl.closest(
          '.component-card-wrapper, .bi-layout-tile, .react-grid-item, [class*="card-wrapper"], [class*="tile"]'
        ) || document
      : document;
    const sels =
      '.cross-table-expand-operator, [class*="expand-operator"], .crossTable-expand-icon, th .anticon, [class*="expand-icon"], [class*="Expand"], .anticon-down, .anticon-caret-down';
    let ops = Array.from(card.querySelectorAll(sels));
    if (!ops.length) ops = Array.from(document.querySelectorAll(sels));
    // Also try header cells that look like dimension expanders near Area/
    if (!ops.length && titleEl) {
      const ths = Array.from(card.querySelectorAll('th, [role="columnheader"]'));
      ops = ths.filter((th) => /area|big team|small team|ss/i.test(th.innerText || ''));
    }
    if (!ops.length) return { ok: false, reason: 'no-expand-op', scoped: !!titleEl, opCount: 0 };
    const op = ops[0];
    op.scrollIntoView({ behavior: 'instant', block: 'center' });
    const r = op.getBoundingClientRect();
    return {
      ok: true,
      scoped: !!titleEl,
      opCount: ops.length,
      x: r.x,
      y: r.y,
      w: r.width,
      h: r.height,
    };
  });
}

async function clickExpandAllInFrame(page, frame) {
  // CDP coordinate click on expand op, then choose Expand all — never last-menu-item.
  const loc = await locateExpandOp(frame);
  if (!loc.ok) return loc;
  try {
    const fh = await frame.frameElement();
    const fb = fh ? await fh.boundingBox() : null;
    if (fb && loc.x != null) {
      const cx = Math.round(fb.x + loc.x + Math.max(loc.w, 4) / 2);
      const cy = Math.round(fb.y + loc.y + Math.max(loc.h, 4) / 2);
      await page.mouse.click(cx, cy);
    } else {
      await frame.evaluate(() => {
        const op = document.querySelector(
          '.cross-table-expand-operator, [class*="expand-operator"], .crossTable-expand-icon, th .anticon, [class*="expand-icon"]'
        );
        if (op) op.click();
      });
    }
  } catch (_) {}
  await sleep(900);
  const menu = await frame.evaluate(() => {
    const items = Array.from(
      document.querySelectorAll(
        '.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item, .bi-menu-item, [role="menuitem"]'
      )
    );
    const labels = items.map((i) => (i.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const exp = items.find((i) => {
      const s = (i.innerText || '').replace(/\s+/g, ' ').trim().toLowerCase();
      return s.includes('expand all') || (i.innerText || '').includes('全部展开');
    });
    if (!exp) return { ok: false, reason: 'expand-all-label-not-found', menu: labels.slice(0, 8) };
    const r = exp.getBoundingClientRect();
    try {
      exp.click();
    } catch (_) {}
    return {
      ok: true,
      reason: 'clicked-expand-all',
      menu: labels.slice(0, 8),
      x: r.x,
      y: r.y,
      w: r.width,
      h: r.height,
    };
  });
  if (menu.ok && menu.x != null) {
    try {
      const fh = await frame.frameElement();
      const fb = fh ? await fh.boundingBox() : null;
      if (fb) {
        await page.mouse.click(
          Math.round(fb.x + menu.x + menu.w / 2),
          Math.round(fb.y + menu.y + menu.h / 2)
        );
      }
    } catch (_) {}
  }
  return { ...loc, ...menu, scoped: loc.scoped };
}

async function scrollHierarchyForVirtualRows(frame) {
  return frame.evaluate(async () => {
    const allEls = Array.from(document.querySelectorAll('*'));
    const titleEl = allEls.find((el) => {
      const t = (el.innerText || '').trim();
      return (
        (t === 'Area/Big Team/Small Team/SS' || t.startsWith('Area/Big Team')) &&
        el.children.length === 0
      );
    });
    const card = titleEl
      ? titleEl.closest(
          '.component-card-wrapper, .bi-layout-tile, .react-grid-item, [class*="card-wrapper"], [class*="tile"]'
        )
      : null;
    const roots = card ? [card, document.body] : [document.body];
    for (const root of roots) {
      const scrollers = Array.from(root.querySelectorAll('*')).filter(
        (el) => el.scrollHeight > el.clientHeight + 80
      );
      for (const el of scrollers.slice(0, 12)) {
        for (const y of [0, 400, 900, 1400, 2000, 2800]) {
          el.scrollTop = y;
          await new Promise((r) => setTimeout(r, 200));
        }
        el.scrollTop = 0;
      }
    }
    window.scrollTo(0, 1600);
    return true;
  });
}

async function expandAllAcrossFrames(page) {
  const hier = await pollHierarchyReady(page, 30);
  console.log('[lens-header] hierarchy-ready', JSON.stringify(hier));
  if (!hier.ok) {
    return { ok: false, reason: 'hierarchy-not-ready-after-cash-tab' };
  }

  const frames = (await findBiFrames(page)).map((f) => ({ frame: f.frame, url: f.url }));
  // BI embed first — LP shell has no expand op.
  frames.push({ frame: page.mainFrame(), url: page.url() });
  let last = { ok: false, reason: 'no-frames' };
  for (const t of frames) {
    try {
      await t.frame.evaluate(() => {
        window.scrollTo(0, 1500);
        for (const el of Array.from(document.querySelectorAll('*'))) {
          if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = 1500;
        }
      });
      const card = await findHierarchyCardInFrame(t.frame);
      console.log(
        '[lens-header] hierarchy-card',
        JSON.stringify({ ...card, frame: (t.url || '').slice(0, 100) })
      );
      for (let attempt = 1; attempt <= 4; attempt++) {
        last = await clickExpandAllInFrame(page, t.frame);
        console.log(
          '[lens-header] expand-all',
          JSON.stringify({ ...last, attempt, frame: (t.url || '').slice(0, 100) })
        );
        if (last.ok) {
          await sleep(8000);
          await scrollHierarchyForVirtualRows(t.frame);
          await sleep(1500);
          return last;
        }
        await sleep(2000);
      }
    } catch (e) {
      last = { ok: false, reason: e.message || String(e) };
    }
  }
  return last;
}

/**
 * Scrape EGSS-* leaf rows from the hierarchy table after Expand-all.
 * Prefer rows inside Area/Big Team/Small Team/SS card; require cash-like values.
 */
async function scrapeExpandedSs(frame) {
  return frame.evaluate(() => {
    const normalize = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const allEls = Array.from(document.querySelectorAll('*'));
    const titleEl = allEls.find((el) => {
      const t = (el.innerText || '').trim();
      return (
        (t === 'Area/Big Team/Small Team/SS' || t.startsWith('Area/Big Team')) &&
        el.children.length === 0
      );
    });
    const card = titleEl
      ? titleEl.closest(
          '.component-card-wrapper, .bi-layout-tile, .react-grid-item, [class*="card-wrapper"], [class*="tile"]'
        )
      : null;
    const scope = card || document;
    const rows = [];
    const seen = new Set();
    const candidates = Array.from(scope.querySelectorAll('tr, [role="row"]'));
    for (const el of candidates) {
      // Prefer leaf-ish rows: short text, contains EGSS-*, not team/area aggregates alone
      const t = normalize(el.innerText);
      if (!t || t.length < 8 || t.length > 300) continue;
      if (/Area\/Big Team|REVENUE CASH|CONTRACTS/i.test(t) && !/EGSS-/i.test(t)) continue;
      const m = t.match(/\bEGSS-([A-Za-z0-9_]+)\b/i);
      if (!m) continue;
      // Skip pure team headers like ME-EGSS01 without specialist suffix handled above
      const name = 'EGSS-' + m[1];
      const key = name.toLowerCase();
      if (seen.has(key)) continue;

      // Prefer td cells after the name cell for metrics
      const cells = Array.from(el.querySelectorAll('td, [role="cell"], .bi-table-cell')).map((c) =>
        normalize(c.innerText)
      );
      let nums = [];
      if (cells.length >= 2) {
        const nameIdx = cells.findIndex((c) => new RegExp('EGSS-' + m[1], 'i').test(c));
        const metricCells = nameIdx >= 0 ? cells.slice(nameIdx + 1) : cells;
        nums = metricCells
          .map((c) => c.replace(/,/g, ''))
          .filter((c) => /^\d+(\.\d+)?$/.test(c))
          .map((c) => Number(c));
      }
      if (!nums.length) {
        const after = t.slice(t.toLowerCase().indexOf(key) + key.length);
        nums = [...after.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/g)].map((x) =>
          Number(String(x[1]).replace(/,/g, ''))
        );
      }
      if (!nums.length) continue;

      // REVENUE CASH is usually the first large metric; ignore tiny leading dims.
      let cashIdx = nums.findIndex((n) => n >= 100);
      if (cashIdx < 0) continue; // do not invent cash from tiny numbers like 49/day markers
      const revenueCash = nums[cashIdx];
      let contracts = 0;
      for (let i = cashIdx + 1; i < Math.min(cashIdx + 4, nums.length); i++) {
        if (nums[i] >= 0 && nums[i] <= 80) {
          contracts = nums[i];
          break;
        }
      }
      seen.add(key);
      rows.push({ name, revenueCash, contracts, sample: t.slice(0, 120) });
    }
    return { rows, scoped: !!card, candidateRows: candidates.length };
  });
}

async function scrapeSsAcrossFrames(page) {
  const frames = (await findBiFrames(page)).map((f) => ({ frame: f.frame, url: f.url }));
  frames.push({ frame: page.mainFrame(), url: page.url() });
  let best = { rows: [], frameUrl: '', meta: null };
  for (const t of frames) {
    try {
      await scrollHierarchyForVirtualRows(t.frame);
      const scraped = await scrapeExpandedSs(t.frame);
      const rows = scraped.rows || scraped;
      if (rows.length > best.rows.length) {
        best = { rows, frameUrl: t.url || '', meta: scraped };
      }
    } catch (_) {}
  }
  return best;
}

async function pollScrapeUntilMatch(page, headerCash, headerContracts, waitSec) {
  const deadline = Date.now() + waitSec * 1000;
  let best = { rows: [], frameUrl: '', sumCash: 0, sumContracts: 0 };
  let attempt = 0;
  while (Date.now() < deadline) {
    attempt += 1;
    await scrollHierarchyForVirtualRows((await findBiFrames(page))[0]?.frame || page.mainFrame());
    const scraped = await scrapeSsAcrossFrames(page);
    const sumCash = scraped.rows.reduce((a, r) => a + r.revenueCash, 0);
    const sumContracts = scraped.rows.reduce((a, r) => a + r.contracts, 0);
    best = { ...scraped, sumCash, sumContracts, attempt };
    console.log(
      `[lens-header] scrape attempt=${attempt} ss=${scraped.rows.length} sumCash=${sumCash} sumContracts=${sumContracts}`
    );
    if (
      scraped.rows.length >= 5 &&
      sumCash === headerCash &&
      (headerContracts == null || sumContracts === headerContracts)
    ) {
      return { ...best, matched: true };
    }
    // Re-click Expand all periodically in case first click was partial
    if (attempt === 2 || attempt === 5) {
      await expandAllAcrossFrames(page);
    }
    await sleep(2500);
  }
  return { ...best, matched: false };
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

function assertBuildStampOrExit() {
  let required = BUILD_STAMP;
  try {
    if (fs.existsSync(REQUIRED_STAMP_FILE)) {
      required = fs.readFileSync(REQUIRED_STAMP_FILE, 'utf8').trim().split(/\r?\n/)[0].trim();
    }
  } catch (_) {}
  console.log('[lens-header] build=' + BUILD_STAMP);
  console.log('[lens-header] required=' + required);
  console.log('[lens-header] script=' + __filename);
  console.log('[lens-header] cwd=' + process.cwd());
  if (BUILD_STAMP !== required) {
    console.error(
      '[lens-header] REFUSE: BUILD_STAMP mismatch file=' +
        required +
        ' js=' +
        BUILD_STAMP +
        '. Wrong checkout / partial pull. Hard-reset to origin/cursor/fix-headline-cash-display-9c84.'
    );
    process.exit(97);
  }
}

async function run() {
  // FIRST lines — before Chrome / frames — so Master can prove the pull without waiting.
  assertBuildStampOrExit();

  const args = parseArgs(process.argv.slice(2));
  ensureDir(args.outDir);

  if (!args.liveRun && !args.probeOnly) {
    console.log('[lens-header] Usage: --live [--publish] | --probe-only');
    console.log('[lens-header] Note: proven CRM student APIs do not expose Lens REVENUE CASH yet.');
    console.log(
      '[lens-header] Path: Fixed class → CASH tab → Expand-all → DOM scrape → hierarchy ⋯ Export if ss=0.'
    );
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
  sanitizeChromeProfile(args.profileDir);
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: args.chromePath,
      headless: args.headless ? 'new' : false,
      defaultViewport: null,
      userDataDir: args.profileDir,
      args: ['--start-maximized', '--disable-popup-blocking'],
    });
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    if (/already running|userDataDir|SingletonLock/i.test(msg)) {
      throw new Error(
        msg +
          ' — Close any Chrome using D:\\Lens\\automation_chrome_profile (Task Manager → chrome.exe), then re-run. Sync now auto-kills that profile on start; if it still fails, sign out of other automation Chrome windows first.'
      );
    }
    throw e;
  }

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

    console.log('[lens-header] build=' + BUILD_STAMP + ' (pre-goto)');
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

    // Real match path: Fixed class -> CASH & ACHIEVEMENT -> Expand-all -> scrape/Export
    const ready = await ensureCashAchievementReady(page);
    console.log('[lens-header] cash-ready', JSON.stringify(ready));
    if (!ready.cashOk) {
      throw new Error(
        'CASH & ACHIEVEMENT tab click failed before Expand-all. ' +
          'Confirm automation profile is on ME Lens and pull shows build=' +
          BUILD_STAMP +
          ' in the log.'
      );
    }
    if (!ready.fixedOk || ready.reason === 'teachers-board-ui' || !ready.salesOk) {
      const ask =
        ready.reason === 'teachers-board-ui'
          ? 'WRONG BOARD: Area table with VALID/FIXED/UNFIXED/% PARTICIPATING is Teachers, not Sales. Need CASH & ACHIEVEMENT tab + Product line = Fixed class, then screenshot the Product line option list.'
          : (ready.fixed && ready.fixed.askUser) ||
            'Please reply with exact Product line Multiple choices option labels (or where Fixed class appears).';
      const cand = (ready.fixed && ready.fixed.candidates) || [];
      fs.writeFileSync(
        path.join(args.outDir, 'lens_fixed_class_candidates.json'),
        JSON.stringify(
          { at: new Date().toISOString(), ready, ask, negativeExample: 'VALID/FIXED/UNFIXED/% PARTICIPATING' },
          null,
          2
        ),
        'utf8'
      );
      throw new Error(
        'Sales Ledger not ready (reason=' +
          ready.reason +
          '). ' +
          ask +
          (cand.length ? ' candidates=' + JSON.stringify(cand.slice(0, 20)) : '') +
          ' build=' +
          BUILD_STAMP
      );
    }
    const expand = await expandAllAcrossFrames(page);
    if (!expand.ok) {
      console.log(
        '[lens-header] Expand-all DOM click failed: ' +
          (expand.reason || 'unknown') +
          ' — will try scrape poll / Master fallback'
      );
    }

    let scraped = await pollScrapeUntilMatch(
      page,
      header.cash,
      header.contracts,
      args.scrapeWaitSec
    );
    console.log(
      '[lens-header] scraped SS rows=' +
        scraped.rows.length +
        ' sumCash=' +
        scraped.sumCash +
        ' matched=' +
        !!scraped.matched +
        ' frame=' +
        JSON.stringify((scraped.frameUrl || '').slice(0, 120))
    );

    const debugPath = path.join(args.outDir, 'lens_cash_expand_scrape_debug.json');
    fs.writeFileSync(
      debugPath,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          header,
          expand,
          scraped: {
            rowCount: scraped.rows.length,
            sumCash: scraped.sumCash,
            sumContracts: scraped.sumContracts,
            matched: scraped.matched,
            rows: scraped.rows,
            frameUrl: scraped.frameUrl,
            meta: scraped.meta || null,
          },
        },
        null,
        2
      ),
      'utf8'
    );

    let rowSource = 'dom_scrape';
    let ssRows = scraped.rows;
    let built = null;

    if (!scraped.matched) {
      // Hussein: DOM can't read SS rows after Expand-all - use hierarchy card Export.
      // Re-assert Fixed class + CASH so Export is Sales Ledger, not Fixed Teachers.
      console.log(
        '[lens-header] DOM scrape ss=' +
          scraped.rows.length +
          ' - re-assert Fixed class then hierarchy Export'
      );
      const ready2 = await ensureCashAchievementReady(page);
      console.log('[lens-header] pre-export cash-ready', JSON.stringify(ready2));
      if (!ready2.fixedOk) {
        throw new Error(
          'Refusing hierarchy Export without Fixed class (would capture Fixed Teachers). build=' +
            BUILD_STAMP
        );
      }
      const exportDir = exporterTargetDir();
      const exported = await exportHierarchyCashRows(page, browser, {
        downloadDir: exportDir,
        timeoutSec: 120,
        requireSalesLedger: true,
      });
      let appliedExport = exported;
      // If click+confirm worked but parse missed, scan exporter/Downloads for a fresh Area xlsx.
      if (!exported.ok) {
        const recent = findNewestAreaXlsx(
          [exportDir, path.join(args.outDir, 'hierarchy_exports'), DOWNLOADS_DIR],
          20 * 60 * 1000
        );
        if (recent) {
          console.log('[lens-header] scanning recent Area xlsx ' + recent);
          const parsed = parseAreaExportXlsx(recent);
          if (parsed.error === 'teachers_table_not_sales' || parsed.ledger === 'teachers') {
            console.log(
              '[lens-header] INTEGRITY VIOLATION: scanned file is Fixed Teachers, not Sales Ledger - ignore'
            );
          } else if (parsed.ok && parsed.rows && parsed.rows.length && parsed.ledger !== 'unknown') {
            appliedExport = {
              ok: true,
              filePath: recent,
              rows: parsed.rows,
              sumCash: parsed.sumCash,
              sumContracts: parsed.sumContracts,
              headers: parsed.headers,
              reason: 'recovered-from-disk-sales',
            };
          }
        }
      }
      fs.writeFileSync(
        path.join(args.outDir, 'lens_cash_hierarchy_export_debug.json'),
        JSON.stringify({ at: new Date().toISOString(), header, exported, appliedExport }, null, 2),
        'utf8'
      );
      if (appliedExport.ok && Number(appliedExport.sumCash) === Number(header.cash)) {
        console.log(
          '[lens-header] hierarchy export MATCH header cash=' +
            header.cash +
            ' ss=' +
            appliedExport.rows.length
        );
        ssRows = appliedExport.rows;
        rowSource = 'hierarchy_export_xlsx';
        scraped = {
          matched: true,
          rows: appliedExport.rows,
          sumCash: appliedExport.sumCash,
          sumContracts: appliedExport.sumContracts,
          frameUrl: 'hierarchy-export',
        };
      } else if (appliedExport.ok) {
        console.log(
          '[lens-header] hierarchy export sumCash=' +
            appliedExport.sumCash +
            ' != header ' +
            header.cash +
            ' - refusing to apply mismatched export'
        );
      } else {
        console.log(
          '[lens-header] hierarchy export failed: ' + (appliedExport.reason || exported.reason || 'unknown')
        );
      }
    }

    if (!scraped.matched) {
      if (args.fallbackMaster && args.publish) {
        console.log(
          '[lens-header] DOM+Export did not match header — falling back to Expand-all Master publish'
        );
        await browser.close().catch(() => {});
        const masterJs = path.join(rootDir, 'src', 'expand_all_master_publish.js');
        const master = spawnSync(
          process.execPath,
          [masterJs, '--live', '--with-dashboard', `--dashboard=${args.dashboardPs1}`],
          { cwd: rootDir, stdio: 'inherit', env: process.env }
        );
        if (master.status !== 0) {
          throw new Error(
            'DOM/Export mismatched and Master Expand-all publish failed (exit ' +
              master.status +
              '). Debug: ' +
              debugPath
          );
        }
        const after = loadLive(args.livePath).live;
        after.meta = after.meta || {};
        after.meta.lensHeaderCash = header.cash;
        after.meta.lensHeaderContracts = header.contracts;
        const gateMaster = assertLiveCashConsistency(after);
        if (!gateMaster.ok) {
          throw new Error(
            'Master publish finished but live file still inconsistent vs itself/header. ' +
              'headerCash=' +
              header.cash +
              ' issues=' +
              JSON.stringify(gateMaster.issues) +
              ' debug=' +
              debugPath
          );
        }
        if (Number(after.kpis.totalCash) !== Number(header.cash)) {
          throw new Error(
            `Master publish totalCash ${after.kpis.totalCash} ≠ live Lens header ${header.cash}. Refusing. debug=${debugPath}`
          );
        }
        console.log('[lens-header] Master fallback OK — live matches Lens header ' + header.cash);
        return;
      }
      throw new Error(
        `SS cash could not be matched to Lens header REVENUE CASH $${header.cash} via DOM scrape or ⋯ Export. ` +
          `See ${debugPath}.`
      );
    }

    const loaded = loadLive(args.livePath);
    const liveObj = loaded.live;
    if (rowSource === 'hierarchy_export_xlsx') {
      built = rowsToFixture(header.cash, header.contracts, ssRows);
      // If export contracts sum differs but header contracts known, keep header on KPI;
      // applyFixtureToLive checksums reps vs header — map contracts from export rows only if sum matches.
      if (
        header.contracts != null &&
        Number(built.sumContracts) !== Number(header.contracts)
      ) {
        throw new Error(
          `Export contracts sum ${built.sumContracts} ≠ Lens header CONTRACTS ${header.contracts}`
        );
      }
    } else {
      built = buildFixtureFromScrape(header, ssRows, liveObj);
    }
    const sumCash = built.sumCash;

    const fixturePath = path.join(args.outDir, 'lens_cash_expand_all_live.json');
    fs.writeFileSync(fixturePath, JSON.stringify(built.fixture, null, 2), 'utf8');
    console.log('[lens-header] wrote fixture ' + fixturePath + ' source=' + rowSource);

    const summary = applyFixtureToLive(liveObj, built.fixture, {
      sourceLabel: rowSource,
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
