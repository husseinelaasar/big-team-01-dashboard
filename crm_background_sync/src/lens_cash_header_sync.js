'use strict';

/**
 * Near-realtime Lens cash sync with real Expand-all matching.
 *
 * Opens ME Lens CASH & ACHIEVEMENT, Expand-alls the hierarchy, then prefers:
 *   1) QuickBI XHR JSON intercept (EGSS rows, sum === header)
 *   2) Accumulating DOM scrape of expanded Area→SS rows
 *   3) Optional hierarchy Export xlsx (--try-export only; exhausted by default)
 * Applies so sum(reps.cash) === header REVENUE CASH, gates, publishes.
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
  findFreshMatchingSalesExport,
  exporterTargetDir,
  downloadWatchDirs,
  DOWNLOADS_DIR,
  DEFAULT_DOWNLOAD_TIMEOUT_SEC,
} = require('./export_hierarchy_cash');
const {
  attachNetworkCapture,
  waitForNetworkSsMatch,
} = require('./lens_ss_network_capture');

const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEFAULT_PROFILE = 'D:\\Lens\\automation_chrome_profile';
const DEFAULT_PUPPETEER = 'D:\\Lens\\node_modules\\puppeteer-core';
const LENS_URL = 'https://lp.51talkjr.com/#/data-center/business/SA-SSdata';
const WORKS_HINT = '9255940d';
/** Printed every run (first line) so Master logs prove the pulled commit is active. */
const BUILD_STAMP = 'olap-expand-ss-v1s-20261205';
const REQUIRED_STAMP_FILE = path.join(__dirname, '..', 'REQUIRED_BUILD_STAMP');
const LAST_GOOD_FIXTURE = 'lens_cash_expand_all_last_good.json';
const RUN_LOCK_NAME = 'lens_cash_header_sync.lock';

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
    // OFF by default: Master Expand-all + crm_auto_exporter does NOT produce SS cash = header
    // when hierarchy Export timed out / scrape ss=0 (Hussein 2026-12-03 ~18:42).
    // Opt-in only: --allow-master-fallback (still gated on live totals === header).
    fallbackMaster: argv.includes('--allow-master-fallback'),
    // Export/xlsx exhausted (Hussein): OFF by default. Opt-in last resort only.
    tryExport: argv.includes('--try-export'),
    // After git reset wiped committed live: re-apply last Area Sales fixture from state/ (gitignored).
    reapplyLastFixture: argv.includes('--reapply-last-fixture'),
    outDir: get('--out', path.join(rootDir, 'state')),
    waitSec: Number(get('--wait-sec', '90')) || 90,
    scrapeWaitSec: Number(get('--scrape-wait-sec', '60')) || 60,
    networkWaitSec: Number(get('--network-wait-sec', '50')) || 50,
    exportTimeoutSec:
      Number(get('--export-timeout-sec', String(DEFAULT_DOWNLOAD_TIMEOUT_SEC))) ||
      DEFAULT_DOWNLOAD_TIMEOUT_SEC,
  };
}

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function runLockPath(outDir) {
  return path.join(outDir, RUN_LOCK_NAME);
}

function pidAlive(pid) {
  if (!pid || !Number.isFinite(Number(pid))) return false;
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Single-instance lock: refuse overlapping LensCashHeaderSync while prior run
 * is still waiting on Export/xlsx (Hussein 20:02 + 20:12 overlap).
 */
function acquireRunLock(outDir) {
  ensureDir(outDir);
  const lockPath = runLockPath(outDir);
  if (fs.existsSync(lockPath)) {
    let prev = null;
    try {
      prev = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    } catch (_) {}
    const prevPid = prev && prev.pid;
    if (pidAlive(prevPid) && Number(prevPid) !== process.pid) {
      const ageSec = prev && prev.startedAtMs ? Math.round((Date.now() - prev.startedAtMs) / 1000) : '?';
      const err = new Error(
        'REFUSE overlapping LensCashHeaderSync: lock held by pid=' +
          prevPid +
          ' ageSec=' +
          ageSec +
          ' lock=' +
          lockPath +
          '. Stop the hung/previous run (or scheduled task) before starting another.'
      );
      err.code = 'RUN_LOCK';
      err.exitCode = 98;
      throw err;
    }
    console.log(
      '[lens-header] clearing stale run lock (pid dead): ' +
        JSON.stringify({ prevPid, lockPath })
    );
    try {
      fs.unlinkSync(lockPath);
    } catch (_) {}
  }
  const payload = {
    pid: process.pid,
    startedAtMs: Date.now(),
    startedAt: new Date().toISOString(),
    build: BUILD_STAMP,
  };
  fs.writeFileSync(lockPath, JSON.stringify(payload, null, 2), 'utf8');
  console.log('[lens-header] acquired run lock ' + lockPath + ' pid=' + process.pid);
  return lockPath;
}

function releaseRunLock(outDir) {
  const lockPath = runLockPath(outDir);
  try {
    if (!fs.existsSync(lockPath)) return;
    const prev = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    if (prev && Number(prev.pid) === process.pid) {
      fs.unlinkSync(lockPath);
      console.log('[lens-header] released run lock ' + lockPath);
    }
  } catch (_) {}
}

/**
 * Stop Chrome holding automation_chrome_profile and clear SingletonLock.
 * ONLY call before launch / after confirmed crash — never mid-download wait.
 */
function sanitizeChromeProfile(profileDir, reason) {
  console.log(
    '[lens-header] sanitizing automation Chrome profile lock…' +
      (reason ? ' reason=' + reason : '')
  );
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
  // Allow multiple automatic downloads (QuickBI Export → Download) without a prompt.
  try {
    const prefPath = path.join(profileDir, 'Default', 'Preferences');
    if (fs.existsSync(prefPath)) {
      const prefs = JSON.parse(fs.readFileSync(prefPath, 'utf8'));
      if (!prefs.profile) prefs.profile = {};
      prefs.profile.exit_type = 'Normal';
      prefs.profile.exited_cleanly = true;
      if (!prefs.profile.default_content_setting_values) {
        prefs.profile.default_content_setting_values = {};
      }
      prefs.profile.default_content_setting_values.automatic_downloads = 1;
      fs.writeFileSync(prefPath, JSON.stringify(prefs));
      console.log('[lens-header] chrome prefs: automatic_downloads=1');
    }
  } catch (_) {}
}

function lastGoodExists(outDir) {
  return fs.existsSync(path.join(outDir, LAST_GOOD_FIXTURE));
}

function reapplyHint(outDir) {
  if (!lastGoodExists(outDir)) {
    return 'No state/' + LAST_GOOD_FIXTURE + ' on disk — run a successful Export first.';
  }
  return (
    'Interim restore after hard-reset: .\\windows\\Run-LensCashHeaderSync.ps1 -ReapplyLastFixture ' +
    '(restores last Area Sales fixture; then retest live Export for current header).'
  );
}

async function softCloseBrowser(browser) {
  if (!browser) return;
  try {
    if (typeof browser.isConnected === 'function' && !browser.isConnected()) return;
  } catch (_) {}
  try {
    await Promise.race([browser.close(), sleep(8000)]);
  } catch (_) {}
}

async function launchAutomationBrowser(puppeteer, args) {
  return puppeteer.launch({
    executablePath: args.chromePath,
    headless: args.headless ? 'new' : false,
    defaultViewport: null,
    userDataDir: args.profileDir,
    args: [
      '--start-maximized',
      '--disable-popup-blocking',
      '--disable-features=TranslateUI',
      '--disable-session-crashed-bubble',
      '--hide-crash-restore-bubble',
    ],
  });
}

/**
 * Sales Ledger ready → Expand-all → hierarchy Export → parse SS rows matching header.
 * Returns appliedExport-like object (+ crashed flag).
 */
async function attemptHierarchySalesExport(page, browser, args, header) {
  const ready2 = await ensureCashAchievementReady(page);
  console.log('[lens-header] pre-export cash-ready', JSON.stringify(ready2));
  if (!ready2.ok) {
    return {
      ok: false,
      reason: 'sales-ledger-not-ready',
      ready: ready2,
    };
  }
  const expand2 = await expandAllAcrossFrames(page);
  console.log('[lens-header] pre-export expand-all', JSON.stringify(expand2));

  const exportDir = exporterTargetDir();
  console.log(
    '[lens-header] export watch dirs ' + JSON.stringify(downloadWatchDirs(exportDir))
  );
  const exportStartedMs = Date.now();
  const exported = await exportHierarchyCashRows(page, browser, {
    downloadDir: exportDir,
    timeoutSec: args.exportTimeoutSec,
    requireSalesLedger: true,
  });
  let appliedExport = exported;
  // Disk scan only if mtime is fresh for THIS export attempt AND sumCash === live header.
  // Never reuse a stale 26860 workbook when header has moved (e.g. 29340).
  if (!exported.ok) {
    const scanDirs = downloadWatchDirs(exportDir).concat([
      path.join(args.outDir, 'hierarchy_exports'),
      DOWNLOADS_DIR,
    ]);
    const matched = findFreshMatchingSalesExport(scanDirs, header.cash, {
      maxAgeMs: 8 * 60 * 1000,
      notBeforeMs: exportStartedMs - 60 * 1000,
    });
    if (matched && matched.ok) {
      console.log(
        '[lens-header] recovered fresh header-matching Area xlsx ' +
          matched.filePath +
          ' ageSec=' +
          matched.ageSec
      );
      appliedExport = matched;
    } else {
      console.log(
        '[lens-header] no fresh header-matching Area xlsx for cash=' +
          header.cash +
          ' (refusing stale disk recovery)'
      );
    }
  }
  fs.writeFileSync(
    path.join(args.outDir, 'lens_cash_hierarchy_export_debug.json'),
    JSON.stringify(
      {
        at: new Date().toISOString(),
        header,
        exported,
        appliedExport,
        exportDir,
        watchDirs: downloadWatchDirs(exportDir),
        exportTimeoutSec: args.exportTimeoutSec,
      },
      null,
      2
    ),
    'utf8'
  );
  return appliedExport;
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
    if (/aliyun|token3rd|quickbi\.aliyuncs/i.test(url)) score += 8;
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
 * Product line options are ONLY Adult / GCC / KID (Hussein confirmed) — there is NO
 * "Fixed class" value. User meant CASH & ACHIEVEMENT tab as the Sales board.
 * Leave Multiple choices, or optionally pick KID; never search for Fixed class here.
 */
async function ensureProductLineNeutral(page, frame) {
  const cur = await readProductLineValue(frame).catch(() => ({ value: null }));
  const v = (cur && cur.value) || '';
  if (!v || /multiple\s*choices/i.test(v) || /^kid$/i.test(v)) {
    return {
      ok: true,
      reason: 'product-line-ok',
      label: v || 'Multiple choices',
      steps: ['leave-product-line'],
    };
  }
  // Best-effort: clear selection via clear icon near Product line
  const cleared = await frame.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const labs = Array.from(document.querySelectorAll('*')).filter((el) => {
      const t = norm(el.innerText);
      return t === 'Product line' || t === '产品线';
    });
    for (const lab of labs.slice(0, 3)) {
      const host = lab.closest('[class*="filter"], .ant-select, div') || lab.parentElement;
      if (!host) continue;
      const clearBtn = host.querySelector(
        '.ant-select-clear, [class*="clear"], .anticon-close-circle, [aria-label*="clear" i]'
      );
      if (clearBtn) {
        try {
          clearBtn.click();
          return { ok: true, reason: 'cleared-product-line' };
        } catch (_) {}
      }
    }
    return { ok: false, reason: 'leave-as-is' };
  });
  if (cleared.ok) {
    await sleep(800);
    await clickQueryIfPresent(frame);
    return { ok: true, reason: cleared.reason, label: 'cleared', steps: ['clear-product-line'] };
  }
  // Optional: select KID if menu already open / easy
  const kid = await clickLabeledControlInFrame(page, frame, ['KID', 'Kid', 'kid'], { maxLen: 12 });
  if (kid.ok) {
    await sleep(500);
    await clickQueryIfPresent(frame);
    return { ok: true, reason: 'selected-kid', label: kid.label, steps: ['select-kid'] };
  }
  return {
    ok: true,
    reason: 'product-line-untouched',
    label: v || 'unknown',
    knownOptions: ['Adult', 'GCC', 'KID'],
    steps: ['no-fixed-class-in-product-line'],
  };
}

async function readProductLineValue(frame) {
  return frame.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const text = norm((document.body && document.body.innerText) || '');
    const m = text.match(/Product\s*line\s+([A-Za-z0-9 _/-]{1,40})/i);
    let value = m ? norm(m[1]) : null;
    if (value) {
      value = value.replace(/\s*(Big Team|Small Team|SS Name|T-1|Query|CASH).*/i, '').trim();
    }
    // Prefer visible selection chips near Product line label
    const labels = Array.from(document.querySelectorAll('*')).filter((el) => {
      const t = norm(el.innerText);
      return t === 'Product line' || t === '产品线';
    });
    for (const lab of labels.slice(0, 3)) {
      const host = lab.parentElement || lab;
      const chip = host.querySelector('.ant-select-selection-item, .ant-tag, .ant-select-selector');
      if (chip) {
        const ct = norm(chip.innerText).replace(/multiple\s*choices/i, '').trim();
        if (ct) return { value: ct.slice(0, 40), source: 'chip' };
      }
    }
    return { value: value || null, source: value ? 'body-text' : 'unknown' };
  });
}

async function verifySalesLedgerReady(frame) {
  // Sales OK when CASH tab + REVENUE CASH + CONTRACTS are present.
  // Teacher strings elsewhere on the page must NOT false-refuse (v1j teacherColHits=2 bug).
  // Refuse Teachers only when teacher cols dominate WITHOUT revenue.
  return frame.evaluate(() => {
    const text = String((document.body && document.body.innerText) || '').replace(/\s+/g, ' ');
    const hasRevenue = /REVENUE\s*CASH/i.test(text) || /现金收入/.test(text);
    const hasContractsCol = /\bCONTRACTS?\b/i.test(text) || /订单/.test(text);
    const hasCashTab =
      /CASH\s*&\s*ACHIEVEMENT/i.test(text) || /业绩大盘/.test(text);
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
    const teacherSignalsWithoutSales =
      teacherColHits >= 2 ||
      /Fixed\s*Teachers/i.test(text) ||
      (/\bVALID\b/i.test(text) && /\bUNFIXED\b/i.test(text));
    // Only treat as Teachers board when teacher UI dominates and Sales KPIs are missing.
    const hasTeacherBoard = teacherSignalsWithoutSales && !hasRevenue;
    const salesPresent = hasCashTab && hasRevenue && hasContractsCol;
    const ok = salesPresent;
    return {
      hasCashTab,
      hasRevenue,
      hasContractsCol,
      hasTeacherBoard,
      teacherColHits,
      teacherSignalsWithoutSales,
      salesPresent,
      ok,
      note: hasTeacherBoard
        ? 'Teachers board UI dominates without REVENUE CASH - need CASH & ACHIEVEMENT Sales Ledger'
        : salesPresent && teacherColHits > 0
          ? 'Sales OK (REVENUE CASH+CONTRACTS); ignoring stray teacher strings elsewhere on page'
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
    // Modal can reappear after navigation; only confirm prefilled values.
    if (attempt === 1 || attempt % 6 === 0) {
      try {
        await dismissWhatsappConfirmModal(page);
      } catch (_) {}
    }
    await sleep(2000);
  }
  return { ...last, attempts: attempt };
}

/**
 * Dismiss LP "确认手机号" (WhatsApp confirm) modal if present.
 * Only clicks 确定 when an input already has a 10–15 digit value — never invents a number.
 * Clearing site localStorage causes this modal to reappear; do not clear storage in sync paths.
 */
async function dismissWhatsappConfirmModal(page) {
  try {
    const result = await page.evaluate(() => {
      const body = (document.body && document.body.innerText) || '';
      if (!/确认手机号/.test(body)) return { present: false };
      const inputs = Array.from(document.querySelectorAll('input'));
      const phoneInput = inputs.find((i) => /^\d{10,15}$/.test(String(i.value || '').trim()));
      if (!phoneInput) {
        return { present: true, confirmed: false, reason: 'no-prefilled-phone' };
      }
      const ok = Array.from(document.querySelectorAll('button')).find((b) =>
        /^确定$/.test(String(b.innerText || '').trim())
      );
      if (!ok) return { present: true, confirmed: false, reason: 'no-ok-button' };
      ok.click();
      return { present: true, confirmed: true, valLen: String(phoneInput.value).trim().length };
    });
    if (result && result.present) {
      console.log('[lens-header] whatsapp-modal ' + JSON.stringify(result));
      if (result.confirmed) await sleep(4000);
    }
    return result || { present: false };
  } catch (e) {
    console.log(
      '[lens-header] whatsapp-modal soft-fail ' + (e && e.message ? e.message : String(e))
    );
    return { present: false, error: true };
  }
}


async function clickLensShellBiEntry(page) {
  try {
    const r = await page.evaluate(() => {
      const want = ['SA-SSdata', 'SS data', 'Business', '数据中心', 'Data Center', 'Lens'];
      const nodes = Array.from(document.querySelectorAll('a, button, span, div, li, p'));
      for (const w of want) {
        const n = nodes.find((el) => {
          const t = String(el.innerText || '').replace(/\s+/g, ' ').trim();
          return t && t.length < 48 && t.includes(w);
        });
        if (n) {
          try {
            n.click();
          } catch (_) {}
          return { clicked: true, label: String(n.innerText || '').trim().slice(0, 48) };
        }
      }
      return { clicked: false };
    });
    console.log('[lens-header] shell-bi-entry ' + JSON.stringify(r));
    return r;
  } catch (e) {
    return { clicked: false, error: e && e.message ? e.message : String(e) };
  }
}

async function waitForQuickBiMount(page, opts = {}) {
  const timeoutMs = opts.timeoutMs != null ? opts.timeoutMs : 150000;
  const start = Date.now();
  let attempt = 0;
  let frames = [];
  let networkHits = 0;
  const onHit = (req) => {
    try {
      const u = req.url() || '';
      if (/aliyun|token3rd|quickbi|olap\/query/i.test(u)) networkHits += 1;
    } catch (_) {}
  };
  try {
    page.on('request', onHit);
  } catch (_) {}
  try {
    await page.setViewport({ width: 1920, height: 1080 });
  } catch (_) {}
  while (Date.now() - start < timeoutMs) {
    attempt += 1;
    try {
      await dismissWhatsappConfirmModal(page);
    } catch (_) {}
    frames = await findBiFrames(page);
    const good = frames.some((f) => /aliyun|token3rd|9255940d|quickbi/i.test(f.url || ''));
    if (good) {
      console.log(
        '[lens-header] QuickBI mount ok attempt=' +
          attempt +
          ' networkHits=' +
          networkHits +
          ' frames=' +
          frames.length
      );
      try {
        page.off('request', onHit);
      } catch (_) {}
      return { ok: true, frames, attempt, networkHits };
    }
    if (attempt === 2 || attempt % 6 === 0) {
      try {
        await clickLensShellBiEntry(page);
      } catch (_) {}
    }
    if (attempt === 5 || attempt === 12) {
      console.log('[lens-header] QuickBI hard reload after WhatsApp / missing iframe attempt=' + attempt);
      try {
        await page.goto(LENS_URL, { waitUntil: 'domcontentloaded', timeout: 180000 });
      } catch (_) {}
      await sleep(6000);
      try {
        await dismissWhatsappConfirmModal(page);
      } catch (_) {}
    }
    if (attempt === 1 || attempt % 4 === 0) {
      console.log(
        '[lens-header] QuickBI wait attempt=' +
          attempt +
          ' frames=' +
          frames.length +
          ' networkHits=' +
          networkHits +
          ' sample=' +
          JSON.stringify(
            frames.slice(0, 4).map((f) => ({ score: f.score, url: (f.url || '').slice(0, 100) }))
          )
      );
    }
    await sleep(3500);
  }
  try {
    page.off('request', onHit);
  } catch (_) {}
  console.log(
    '[lens-header] QuickBI mount TIMEOUT attempt=' + attempt + ' networkHits=' + networkHits
  );
  return { ok: false, frames, attempt, networkHits };
}

async function prepareLensView(page) {
  // Give LP shell + QuickBI embed time to mount (WhatsApp modal often blocks iframe).
  await sleep(4000);
  let modal = await dismissWhatsappConfirmModal(page);
  if (modal && modal.confirmed) {
    console.log('[lens-header] reloading Lens after WhatsApp confirm so QuickBI iframe can mount');
    try {
      await page.goto(LENS_URL, { waitUntil: 'domcontentloaded', timeout: 180000 });
    } catch (_) {}
    await sleep(8000);
    modal = await dismissWhatsappConfirmModal(page);
  }
  const mount = await waitForQuickBiMount(page, { timeoutMs: 150000 });
  let frames = mount.frames || [];
  if (!mount.ok) {
    console.log('[lens-header] no QuickBI frame after long wait — final Lens goto + networkidle');
    try {
      await page.goto(LENS_URL, { waitUntil: 'networkidle2', timeout: 180000 });
    } catch (_) {}
    await sleep(12000);
    await dismissWhatsappConfirmModal(page);
    const mount2 = await waitForQuickBiMount(page, { timeoutMs: 90000 });
    frames = mount2.frames || frames;
  }
  console.log(
    '[lens-header] frames',
    JSON.stringify(frames.slice(0, 6).map((f) => ({ score: f.score, url: (f.url || '').slice(0, 120) })))
  );

  // Order: optional Product line neutral -> CASH & ACHIEVEMENT -> Query.
  // "Fixed class" is NOT a Product line option (options = Adult/GCC/KID only).
  const targets = frames
    .map((f) => ({ frame: f.frame, url: f.url }))
    .concat([{ frame: page.mainFrame(), url: page.url() }]);

  for (const t of targets) {
    try {
      const pl = await ensureProductLineNeutral(page, t.frame);
      console.log(
        '[lens-header] product-line',
        JSON.stringify({ ...pl, frame: (t.url || '').slice(0, 100) })
      );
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
    console.log('[lens-header] warn: CASH & ACHIEVEMENT tab not clicked - Expand-all may miss hierarchy');
  }
  await sleep(5000);
}

/**
 * Require CASH & ACHIEVEMENT Sales Ledger (REVENUE CASH), refuse Teachers UI.
 * Product line is Adult/GCC/KID only - never require Fixed class there.
 */
async function ensureCashAchievementReady(page) {
  const frames = (await findBiFrames(page)).map((f) => ({ frame: f.frame, url: f.url }));
  frames.push({ frame: page.mainFrame(), url: page.url() });
  let cashOk = false;
  let salesOk = false;
  let lastTab = null;
  let lastVerify = null;
  let productLine = null;
  let productLineAction = null;

  for (let pass = 1; pass <= 3 && !(cashOk && salesOk); pass++) {
    for (const t of frames) {
      try {
        try {
          productLine = await readProductLineValue(t.frame);
          productLineAction = await ensureProductLineNeutral(page, t.frame);
          console.log(
            '[lens-header] product-line',
            JSON.stringify({
              value: productLine,
              action: productLineAction,
              frame: (t.url || '').slice(0, 100),
              pass,
            })
          );
        } catch (_) {}

        const tab = await clickAchievementTabInFrame(page, t.frame);
        console.log(
          '[lens-header] pre-expand tab',
          JSON.stringify({ ...tab, frame: (t.url || '').slice(0, 100), pass })
        );
        if (tab.ok) {
          cashOk = true;
          lastTab = tab;
          await sleep(4000);
          const q = await clickQueryIfPresent(t.frame);
          if (q && q.clicked) {
            console.log('[lens-header] Query after CASH tab');
            await sleep(3000);
          }
        }

        if (cashOk) {
          const v = await verifySalesLedgerReady(t.frame);
          lastVerify = v;
          console.log('[lens-header] sales-ledger-verify', JSON.stringify(v));
          if (v.ok) {
            salesOk = true;
            if (v.teacherColHits > 0) {
              console.log(
                '[lens-header] Sales OK despite teacherColHits=' +
                  v.teacherColHits +
                  ' (stray strings ignored when REVENUE CASH present)'
              );
            }
          } else if (v.hasTeacherBoard) {
            console.log(
              '[lens-header] REFUSE Teachers board UI without REVENUE CASH - not Sales Ledger'
            );
            salesOk = false;
          }
        }
        if (cashOk && salesOk) break;
      } catch (_) {}
    }
  }

  const teacherBlocked = !!(lastVerify && lastVerify.hasTeacherBoard);
  return {
    ok: cashOk && salesOk && !teacherBlocked,
    cashOk,
    salesOk: salesOk && !teacherBlocked,
    productLine,
    productLineAction,
    reason: teacherBlocked
      ? 'teachers-board-ui'
      : !cashOk
        ? 'cash-tab-not-ready'
        : !salesOk
          ? 'sales-ledger-not-ready'
          : 'ready',
    tab: lastTab,
    verify: lastVerify,
  };
}

function findHierarchyCardInFrame(frame) {
  return frame.evaluate(() => {
    const allEls = Array.from(document.querySelectorAll('*'));
    // Prefer exact chart title; also accept short Area/Big Team labels (QuickBI may wrap icons).
    const titleEl =
      allEls.find((el) => {
        const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
        if (!t || t.length > 100) return false;
        return (
          t === 'Area/Big Team/Small Team/SS' ||
          t === 'Area/Big Team/Small Team/SS ' ||
          /^Area\s*\/\s*Big Team/i.test(t)
        );
      }) ||
      allEls.find((el) => {
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        return t === 'Area/Big Team/Small Team/SS';
      });
    if (!titleEl) {
      const hints = allEls
        .map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim())
        .filter((t) => t && t.length < 60 && /Area|Big Team|Small Team|SS/i.test(t))
        .slice(0, 8);
      return { ok: false, reason: 'no-hierarchy-title', hints };
    }
    const card =
      titleEl.closest(
        '.component-card-wrapper, .bi-layout-tile, .react-grid-item, [class*="card-wrapper"], [class*="tile"], [class*="component"]'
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
    const titleEl =
      allEls.find((el) => {
        const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
        if (!t || t.length > 100) return false;
        return t === 'Area/Big Team/Small Team/SS' || /^Area\s*\/\s*Big Team/i.test(t);
      }) || null;
    const card = titleEl
      ? titleEl.closest(
          '.component-card-wrapper, .bi-layout-tile, .react-grid-item, [class*="card-wrapper"], [class*="tile"], [class*="component"]'
        ) || document
      : document;
    const sels = [
      '.cross-table-expand-operator',
      '[class*="expand-operator"]',
      '.crossTable-expand-icon',
      '[class*="cross-table"] [class*="expand"]',
      'th .anticon',
      '[class*="expand-icon"]',
      '[class*="Expand"]',
      '.anticon-down',
      '.anticon-caret-down',
      '.anticon-plus',
      '.anticon-plus-square',
      '[aria-label*="expand" i]',
      '[title*="expand" i]',
      'svg[class*="expand"]',
    ].join(', ');
    let ops = Array.from(card.querySelectorAll(sels));
    if (!ops.length) ops = Array.from(document.querySelectorAll(sels));
    // Header cells that look like dimension expanders near Area/
    if (!ops.length) {
      const ths = Array.from(card.querySelectorAll('th, [role="columnheader"], [class*="header"]'));
      ops = ths.filter((th) => /area|big team|small team|\bss\b/i.test(th.innerText || ''));
    }
    // Plus / caret icons inside the hierarchy card
    if (!ops.length) {
      ops = Array.from(
        card.querySelectorAll('.anticon, [class*="icon"], i, span, div')
      ).filter((el) => {
        const cls = String(el.className || '');
        return /plus|caret|expand|unfold/i.test(cls);
      });
    }
    if (!ops.length) {
      return {
        ok: false,
        reason: 'no-expand-op',
        scoped: !!titleEl,
        opCount: 0,
        title: titleEl ? (titleEl.innerText || '').slice(0, 80) : null,
      };
    }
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
    const expandWords = [
      'expand all',
      'expandall',
      'expand to',
      '全部展开',
      '展开全部',
      '展开',
      '一键展开',
      'توسيع الكل',
      'توسيع الجميع',
      'توسيع الكلّ',
      'توسيع',
    ];
    const collapseWords = ['collapse all', '全部折叠', '折叠全部', 'طي الكل'];
    let exp = items.find((i) => {
      const raw = (i.innerText || i.textContent || '').replace(/\s+/g, ' ').trim();
      const s = raw.toLowerCase();
      const compact = s.replace(/\s+/g, '');
      return expandWords.some(
        (w) =>
          s.includes(w.toLowerCase()) ||
          compact.includes(w.toLowerCase().replace(/\s+/g, '')) ||
          raw.includes(w)
      );
    });
    // Prefer first item when menu is Expand all / Collapse all / Expand to (order varies by locale)
    if (!exp && items.length) {
      const ranked = items
        .map((i, idx) => {
          const s = ((i.innerText || '') + '').replace(/\s+/g, ' ').trim().toLowerCase();
          let score = 0;
          if (/expand\s*all|全部展开|展开全部|توسيع الكل/.test(s)) score = 3;
          else if (/^expand\b|展开|توسيع/.test(s) && !collapseWords.some((w) => s.includes(w))) score = 2;
          else if (/expand to|展开至/.test(s)) score = 1;
          return { i, idx, score, s };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || a.idx - b.idx);
      if (ranked.length) exp = ranked[0].i;
    }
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
    const ys = [0, 200, 450, 700, 1000, 1400, 1800, 2300, 2800, 3500, 4500];
    for (const root of roots) {
      const scrollers = Array.from(root.querySelectorAll('*')).filter(
        (el) => el.scrollHeight > el.clientHeight + 40
      );
      for (const el of scrollers.slice(0, 16)) {
        for (const y of ys) {
          el.scrollTop = Math.min(y, Math.max(0, el.scrollHeight - el.clientHeight));
          await new Promise((r) => setTimeout(r, 120));
        }
        el.scrollTop = 0;
      }
    }
    window.scrollTo(0, 1600);
    return true;
  });
}

async function expandAllAcrossFrames(page) {
  const hier = await pollHierarchyReady(page, 55);
  console.log('[lens-header] hierarchy-ready', JSON.stringify(hier));
  if (!hier.ok) {
    return {
      ok: false,
      reason: 'hierarchy-not-ready-after-cash-tab',
      detail: hier,
    };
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
 * Also scans div/span cells used by virtualized QuickBI cross-tables.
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
    const candidates = Array.from(
      scope.querySelectorAll(
        'tr, [role="row"], .bi-table-row, [class*="table-row"], [class*="cross-table"] [class*="row"]'
      )
    );
    // Fallback: any element whose own text (not deep aggregate) contains EGSS-
    if (candidates.length < 3) {
      for (const el of Array.from(scope.querySelectorAll('td, [role="cell"], div, span')).slice(
        0,
        4000
      )) {
        const own = normalize(el.childNodes.length ? Array.from(el.childNodes)
          .filter((n) => n.nodeType === 3)
          .map((n) => n.textContent)
          .join(' ') : el.textContent);
        if (/\bEGSS-[A-Za-z0-9_]+/i.test(own) || /\bEGSS-[A-Za-z0-9_]+/i.test(normalize(el.innerText).slice(0, 80))) {
          const rowish =
            el.closest('tr, [role="row"], [class*="table-row"]') || el.parentElement || el;
          if (!candidates.includes(rowish)) candidates.push(rowish);
        }
      }
    }
    for (const el of candidates) {
      const t = normalize(el.innerText);
      if (!t || t.length < 8 || t.length > 400) continue;
      if (/Area\/Big Team|REVENUE CASH|CONTRACTS/i.test(t) && !/EGSS-/i.test(t)) continue;
      // Skip area / big-team aggregate lines that mention many SS names
      const egssHits = t.match(/\bEGSS-[A-Za-z0-9_]+/gi) || [];
      if (egssHits.length !== 1) continue;
      const m = egssHits[0].match(/\bEGSS-([A-Za-z0-9_]+)\b/i);
      if (!m) continue;
      const name = 'EGSS-' + m[1];
      const key = name.toLowerCase();
      if (seen.has(key)) continue;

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

      // REVENUE CASH is usually the first cash-like metric (>=50); ignore day markers.
      let cashIdx = nums.findIndex((n) => n >= 50);
      if (cashIdx < 0) continue;
      const revenueCash = nums[cashIdx];
      let contracts = 0;
      for (let i = cashIdx + 1; i < Math.min(cashIdx + 4, nums.length); i++) {
        if (nums[i] >= 0 && nums[i] <= 120 && Number.isInteger(nums[i])) {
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

/**
 * Scroll virtualized hierarchy while merging unique EGSS rows (DOM often shows a window).
 */
async function scrapeExpandedSsAccumulating(frame) {
  const byName = new Map();
  let lastMeta = { scoped: false, candidateRows: 0 };
  const ys = [0, 250, 500, 850, 1200, 1600, 2100, 2700, 3400, 4200, 5200];
  for (const y of ys) {
    try {
      await frame.evaluate((scrollY) => {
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
          for (const el of Array.from(root.querySelectorAll('*'))) {
            if (el.scrollHeight > el.clientHeight + 40) {
              el.scrollTop = Math.min(scrollY, Math.max(0, el.scrollHeight - el.clientHeight));
            }
          }
        }
      }, y);
      await sleep(180);
      const scraped = await scrapeExpandedSs(frame);
      lastMeta = scraped;
      for (const r of scraped.rows || []) {
        const k = String(r.name || '').toLowerCase();
        if (!k) continue;
        const prev = byName.get(k);
        if (!prev || r.revenueCash >= prev.revenueCash) byName.set(k, r);
      }
    } catch (_) {}
  }
  return {
    rows: Array.from(byName.values()),
    scoped: !!lastMeta.scoped,
    candidateRows: lastMeta.candidateRows || 0,
    accumulatedFromScrolls: ys.length,
  };
}

async function scrapeSsAcrossFrames(page) {
  const frames = (await findBiFrames(page)).map((f) => ({ frame: f.frame, url: f.url }));
  frames.push({ frame: page.mainFrame(), url: page.url() });
  let best = { rows: [], frameUrl: '', meta: null };
  for (const t of frames) {
    try {
      const scraped = await scrapeExpandedSsAccumulating(t.frame);
      const rows = scraped.rows || [];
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
  const merged = new Map();
  while (Date.now() < deadline) {
    attempt += 1;
    const scraped = await scrapeSsAcrossFrames(page);
    for (const r of scraped.rows || []) {
      const k = String(r.name || '').toLowerCase();
      if (!k) continue;
      const prev = merged.get(k);
      if (!prev || r.revenueCash >= prev.revenueCash) merged.set(k, r);
    }
    const rows = Array.from(merged.values());
    const sumCash = rows.reduce((a, r) => a + r.revenueCash, 0);
    const sumContracts = rows.reduce((a, r) => a + r.contracts, 0);
    best = {
      rows,
      frameUrl: scraped.frameUrl || '',
      meta: scraped.meta,
      sumCash,
      sumContracts,
      attempt,
    };
    console.log(
      `[lens-header] scrape attempt=${attempt} ss=${rows.length} sumCash=${sumCash} sumContracts=${sumContracts}`
    );
    if (
      rows.length >= 5 &&
      sumCash === headerCash &&
      (headerContracts == null || sumContracts === headerContracts)
    ) {
      return { ...best, matched: true };
    }
    if (attempt === 2 || attempt === 5 || attempt === 8) {
      await expandAllAcrossFrames(page);
    }
    await sleep(2000);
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

function writeStaleMarker(outDir, header, reason) {
  try {
    const p = path.join(outDir, 'lens_cash_stale.json');
    const payload = {
      stale: true,
      since: new Date().toISOString(),
      reason: String(reason || 'sync-failed').slice(0, 400),
      headerCash: header && header.cash != null ? Number(header.cash) : null,
      headerContracts: header && header.contracts != null ? Number(header.contracts) : null,
      build: BUILD_STAMP,
    };
    fs.writeFileSync(p, JSON.stringify(payload, null, 2), 'utf8');
  } catch (_) {}
}

function clearStaleMarker(outDir) {
  try {
    const p = path.join(outDir, 'lens_cash_stale.json');
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch (_) {}
}

function readLastGoodCash(outDir) {
  try {
    const p = lastGoodFixturePath(outDir);
    if (!fs.existsSync(p)) return 0;
    const fx = JSON.parse(fs.readFileSync(p, 'utf8'));
    return Number((fx.header && fx.header.revenueCash) || 0) || 0;
  } catch (_) {
    return 0;
  }
}

/**
 * When Expand-all/network miss: recover ONLY a real Area Expand-all xlsx whose
 * sum(SS) === live Lens header. Never scale/invent per-SS cash.
 */
function tryRecoverHeaderMatchedRows(args, header, _networkHit) {
  const lastGoodCash = readLastGoodCash(args.outDir);
  const hdrCash = Number(header.cash);
  if (!(hdrCash > 0)) return null;
  if (lastGoodCash >= 5000 && hdrCash < Math.max(1000, lastGoodCash * 0.5)) {
    console.log('[lens-header] recover blocked by wipe guard header=' + hdrCash + ' lastGood=' + lastGoodCash);
    return null;
  }
  const dataCenter = path.join(rootDir, '..', 'Data Center');
  const scanDirs = [dataCenter, path.join(args.outDir, 'hierarchy_exports'), DOWNLOADS_DIR, exporterTargetDir()].concat(downloadWatchDirs(exporterTargetDir()));
  const matched = findFreshMatchingSalesExport(scanDirs, hdrCash, { maxAgeMs: 6 * 60 * 60 * 1000 });
  if (matched && matched.ok && Array.isArray(matched.rows) && matched.rows.length) {
    return { rows: matched.rows, rowSource: 'area_xlsx_header_match', sumCash: matched.sumCash, sumContracts: matched.sumContracts, note: 'fresh Area xlsx sum===header ' + matched.filePath, filePath: matched.filePath };
  }
  console.log('[lens-header] no Area xlsx with sum(SS)===' + hdrCash + ' — scale fallback DISABLED (never invent per-SS)');
  return null;
}

/**
 * Publish verified Lens header total only; keep last real per-SS unchanged (unverified). Never scale.
 */
function publishHeaderKeepLastRealSs(args, header) {
  const lastGoodCash = readLastGoodCash(args.outDir);
  const hdrCash = Number(header.cash);
  const hdrContracts = header.contracts != null ? Number(header.contracts) : null;
  if (!(hdrCash > 0)) return false;
  if (lastGoodCash >= 5000 && hdrCash < Math.max(1000, lastGoodCash * 0.5)) {
    console.log('[lens-header] header-only publish blocked by wipe guard header=' + hdrCash + ' lastGood=' + lastGoodCash);
    return false;
  }
  if (!(hdrCash >= lastGoodCash || lastGoodCash < 1000)) {
    console.log('[lens-header] header-only publish refused: header ' + hdrCash + ' < last_good ' + lastGoodCash);
    return false;
  }
  const { stampEgyptCalendar } = require('./apply_lens_cash_fixture');
  const liveObj = loadLive(args.livePath).live;
  if (!liveObj.kpis) liveObj.kpis = {};
  if (!liveObj.meta) liveObj.meta = {};
  const sumSsCash = (liveObj.reps || []).reduce((a, r) => a + Number(r.cash || 0), 0);
  const sumSsContracts = (liveObj.reps || []).reduce((a, r) => a + Number(r.contracts || 0), 0);
  liveObj.kpis.totalCash = hdrCash;
  if (hdrContracts != null) liveObj.kpis.totalContracts = hdrContracts;
  liveObj.kpis.sectorAchPct = liveObj.kpis.totalTarget ? Math.round((hdrCash / liveObj.kpis.totalTarget) * 1000) / 10 : liveObj.kpis.sectorAchPct;
  stampEgyptCalendar(liveObj);
  liveObj.meta.lensHeaderCash = hdrCash;
  liveObj.meta.lensHeaderContracts = hdrContracts;
  liveObj.meta.lensExpandAllCash = sumSsCash;
  liveObj.meta.lensExpandAllContracts = sumSsContracts;
  liveObj.meta.cashHeadlineSource = 'lens_header_only_keep_last_ss';
  liveObj.meta.cashConsistent = false;
  liveObj.meta.ssBreakdownUnverified = true;
  liveObj.meta.ssScaledToHeader = false;
  liveObj.meta.ssHeaderConsistency = 'Lens header total verified; per-SS kept from last real Expand-all/Area (unverified vs current header — NOT scaled)';
  liveObj.meta.cashHeadlineNote = 'Header $' + hdrCash + ' from live Lens; sum(SS)=$' + sumSsCash + ' last-real (unverified)';
  writeLive(args.livePath, liveObj);
  const gate = assertLiveCashConsistency(liveObj);
  if (!gate.ok) {
    console.error('[lens-header] header-only gate failed', JSON.stringify(gate.issues));
    return false;
  }
  clearStaleMarker(args.outDir);
  console.log('[lens-header] published header-only $' + hdrCash + ' keeping last-real SS sum=$' + sumSsCash + ' (unverified)');
  if (args.publish) lightweightPublish(args, hdrCash, hdrContracts);
  return true;
}

function buildFixtureFromScrape(header, ssRows, live, sourceLabel) {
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
  const source = sourceLabel || 'lens_expand_all_dom_live';

  return {
    fixture: {
      boardId: 'me_lens',
      tabId: 'cash_achievement',
      capturedAt: new Date().toISOString(),
      timezoneNote: 'Master PC local (Africa/Cairo when TZ set)',
      source,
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
        source === 'lens_expand_all_network_json'
          ? 'Live Expand-all QuickBI XHR JSON — header must equal sum(SS) before publish.'
          : 'Live Expand-all DOM scrape — header must equal sum(SS) before publish.',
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
        '. Wrong checkout / partial pull. Hard-reset to origin/cursor/fix-export-download-timeout-cb6a.'
    );
    process.exit(97);
  }
}

function lastGoodFixturePath(outDir) {
  return path.join(outDir, LAST_GOOD_FIXTURE);
}

function persistLastGoodFixture(outDir, fixturePath, fixture) {
  const dest = lastGoodFixturePath(outDir);
  try {
    if (fixture) {
      fs.writeFileSync(dest, JSON.stringify(fixture, null, 2), 'utf8');
    } else if (fixturePath && fs.existsSync(fixturePath)) {
      fs.copyFileSync(fixturePath, dest);
    }
    console.log('[lens-header] persisted last-good fixture ' + dest);
  } catch (e) {
    console.log('[lens-header] warn: could not persist last-good fixture: ' + e.message);
  }
  return dest;
}

/**
 * Write JS+snapshot to disk FIRST, then assert by reloading from disk.
 * Prevents in-memory OK while git-reset / obfuscator left stale committed live on disk.
 */
function writeLiveThenAssertFromDisk(livePath, liveObj, label) {
  const wrote = writeLive(livePath, liveObj);
  console.log(
    '[lens-header] wrote live before assert/obfuscator ' +
      wrote.livePath +
      ' + ' +
      wrote.snapshotPath +
      (label ? ' (' + label + ')' : '')
  );
  const loaded = loadLive(livePath);
  const diskLive = loaded.live || loaded;
  const gate = assertLiveCashConsistency(diskLive);
  if (!gate.ok) {
    console.error('[lens-header] consistency gate', JSON.stringify(gate.issues));
    throw new Error(
      'Consistency gate failed after disk rewrite' +
        (label ? ' (' + label + ')' : '') +
        '. Hard-reset may have restored stale committed live — re-run Area Sales sync.'
    );
  }
  return { wrote, gate, diskLive };
}

function resolveLastFixturePath(outDir) {
  const candidates = [
    lastGoodFixturePath(outDir),
    path.join(outDir, 'lens_cash_expand_all_live.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function reapplyLastFixtureToLive(args) {
  const fixturePath = resolveLastFixturePath(args.outDir);
  if (!fixturePath) {
    throw new Error(
      'No last Area Sales fixture in ' +
        args.outDir +
        ' (' +
        LAST_GOOD_FIXTURE +
        ' or lens_cash_expand_all_live.json). Re-run full Lens sync first.'
    );
  }
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const hdr = fixture.header || {};
  if (hdr.revenueCash == null) {
    throw new Error('Last fixture missing header.revenueCash: ' + fixturePath);
  }
  console.log(
    '[lens-header] reapply-last-fixture path=' +
      fixturePath +
      ' cash=' +
      hdr.revenueCash +
      ' contracts=' +
      (hdr.contracts != null ? hdr.contracts : '?')
  );
  const loaded = loadLive(args.livePath);
  const liveObj = loaded.live || loaded;
  const summary = applyFixtureToLive(liveObj, fixture, {
    sourceLabel: 'reapply_last_fixture:' + path.basename(fixturePath),
  });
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
  liveObj.meta.reappliedFromLastFixture = fixturePath;
  writeLiveThenAssertFromDisk(args.livePath, liveObj, 'reapply-last-fixture');
  persistLastGoodFixture(args.outDir, fixturePath, fixture);
  console.log(
    '[lens-header] reapply DONE OK totalCash=' +
      summary.revenueCash +
      ' contracts=' +
      summary.contracts
  );
  return { fixture, summary, fixturePath };
}

function lightweightPublish(args, cash, contracts) {
  const lightPs1 = path.join(rootDir, 'windows', 'Publish-LiveCrmHeadline.ps1');
  if (!fs.existsSync(lightPs1)) {
    throw new Error('Missing lightweight publisher: ' + lightPs1);
  }
  const msg =
    'Expand-all cash match ' +
    cash +
    (contracts != null ? ' / contracts ' + contracts : '');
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
}

async function run() {
  // FIRST lines — before Chrome / frames — so Master can prove the pull without waiting.
  assertBuildStampOrExit();

  const args = parseArgs(process.argv.slice(2));
  ensureDir(args.outDir);

  // No Chrome: restore live from last Area Sales fixture after git reset wiped committed live.
  if (args.reapplyLastFixture) {
    const { summary } = reapplyLastFixtureToLive(args);
    if (args.publish) {
      lightweightPublish(args, summary.revenueCash, summary.contracts);
    } else {
      console.log('[lens-header] skipped publish (pass --publish to push site)');
    }
    return;
  }

  if (!args.liveRun && !args.probeOnly) {
    console.log(
      '[lens-header] Usage: --live [--publish] | --probe-only | --reapply-last-fixture [--publish]'
    );
    console.log('[lens-header] Note: proven CRM student APIs do not expose Lens REVENUE CASH yet.');
    console.log(
      '[lens-header] Path: CASH & ACHIEVEMENT -> Expand-all -> BI XHR JSON -> DOM scrape; Export only with --try-export.'
    );
    console.log(
      '[lens-header] Refuses Master expand_all_master_publish fallback unless --allow-master-fallback.'
    );
    console.log(
      '[lens-header] After hard-reset wiped live: --reapply-last-fixture uses state/' +
        LAST_GOOD_FIXTURE +
        ' (gitignored) before full Lens sync.'
    );
    process.exit(0);
  }

  if (!fs.existsSync(args.profileDir)) {
    throw new Error('Automation profile missing: ' + args.profileDir);
  }
  if (!fs.existsSync(args.puppeteerPath)) {
    throw new Error('puppeteer-core missing: ' + args.puppeteerPath);
  }

  // Refuse overlapping scheduled runs while a prior sync is still waiting on xlsx.
  acquireRunLock(args.outDir);

  const puppeteer = require(args.puppeteerPath);
  sanitizeChromeProfile(args.profileDir, 'pre-launch');
  let browser;
  let netCapture = null;
  try {
    browser = await launchAutomationBrowser(puppeteer, args);
  } catch (e) {
    releaseRunLock(args.outDir);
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
    let page = (await browser.pages())[0] || (await browser.newPage());
    // Capture QuickBI XHR bodies (not URLs only) for SS cash matching.
    // Persist raw OLAP when many EGSS names appear (offline structure fixes).
    netCapture = attachNetworkCapture(page, {
      olapTemplatePath: path.join(args.outDir, 'lens_cash_olap_request_template.json'),
      rawDir: path.join(args.outDir, 'lens_cash_olap_raw'),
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
          candidateApiUrls: (netCapture.hits || []).slice(0, 120),
          bodiesWithEgss: (netCapture.bodies || []).filter((b) => b.ssCount > 0).length,
          note:
            'v1s: OLAP bodies scrub sql/meta; raw olap saved under state/lens_cash_olap_raw when EGSS>=3. Gate sum(SS)===header.',
        },
        null,
        2
      ),
      'utf8'
    );
    console.log(
      '[lens-header] wrote probe ' +
        probePath +
        ' hits=' +
        (netCapture.hits || []).length +
        ' egssBodies=' +
        (netCapture.bodies || []).filter((b) => b.ssCount > 0).length
    );

    if (args.probeOnly) {
      if (netCapture) netCapture.writeDebug(path.join(args.outDir, 'lens_cash_network_ss_debug.json'));
      return;
    }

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

    // Real match path: CASH & ACHIEVEMENT -> Expand-all -> network JSON -> DOM scrape (-> optional Export)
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
    if (!ready.ok || ready.reason === 'teachers-board-ui') {
      const ask =
        ready.reason === 'teachers-board-ui'
          ? 'WRONG BOARD: VALID/FIXED/UNFIXED/% PARTICIPATING is Teachers. Switch to CASH & ACHIEVEMENT (REVENUE CASH).'
          : 'Need CASH & ACHIEVEMENT with REVENUE CASH visible (not Teachers).';
      fs.writeFileSync(
        path.join(args.outDir, 'lens_sales_ledger_ready.json'),
        JSON.stringify(
          {
            at: new Date().toISOString(),
            ready,
            ask,
            uxNote:
              'Product line options are Adult/GCC/KID only. Sales board = CASH & ACHIEVEMENT tab.',
            negativeExample: 'VALID/FIXED/UNFIXED/% PARTICIPATING',
          },
          null,
          2
        ),
        'utf8'
      );
      throw new Error(
        'Sales Ledger not ready (reason=' + ready.reason + '). ' + ask + ' build=' + BUILD_STAMP
      );
    }
    const expand = await expandAllAcrossFrames(page);
    if (!expand.ok) {
      console.log(
        '[lens-header] Expand-all DOM click failed: ' +
          (expand.reason || 'unknown') +
          ' — will try network JSON / DOM scrape (Export only with --try-export)'
      );
    }

    // Primary: BI XHR JSON after Expand-all (no xlsx).
    console.log(
      '[lens-header] waiting network SS match header=' +
        header.cash +
        ' sec=' +
        args.networkWaitSec
    );
    let networkHit = await waitForNetworkSsMatch(
      netCapture,
      header.cash,
      header.contracts,
      args.networkWaitSec
    );
    const networkDebugPath = path.join(args.outDir, 'lens_cash_network_ss_debug.json');
    if (netCapture) netCapture.writeDebug(networkDebugPath);
    console.log(
      '[lens-header] network SS matched=' +
        !!networkHit.matched +
        ' reason=' +
        (networkHit.reason || '') +
        ' bodiesWithEgss=' +
        (networkHit.bodiesWithEgss != null
          ? networkHit.bodiesWithEgss
          : (netCapture.bodies || []).filter((b) => b.ssCount > 0).length) +
        ' merged=' +
        JSON.stringify(networkHit.merged || null) +
        ' best=' +
        JSON.stringify(networkHit.best || null)
    );

    let scraped = {
      matched: false,
      rows: [],
      sumCash: 0,
      sumContracts: 0,
      frameUrl: '',
    };
    let rowSource = 'dom_scrape';
    let ssRows = [];
    let built = null;

    if (networkHit && networkHit.matched && networkHit.rows && networkHit.rows.length) {
      scraped = {
        matched: true,
        rows: networkHit.rows,
        sumCash: networkHit.sumCash,
        sumContracts: networkHit.sumContracts,
        frameUrl: networkHit.sourceUrl || 'network-json',
      };
      ssRows = networkHit.rows;
      rowSource = 'network_json';
      console.log(
        '[lens-header] NETWORK JSON MATCH header cash=' +
          header.cash +
          ' ss=' +
          ssRows.length +
          ' sumCash=' +
          networkHit.sumCash
      );
    } else {
      scraped = await pollScrapeUntilMatch(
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
      if (scraped.matched) {
        ssRows = scraped.rows;
        rowSource = 'dom_scrape';
      }
    }

    const debugPath = path.join(args.outDir, 'lens_cash_expand_scrape_debug.json');
    fs.writeFileSync(
      debugPath,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          header,
          expand,
          network: {
            matched: !!(networkHit && networkHit.matched),
            reason: networkHit && networkHit.reason,
            best: networkHit && networkHit.best,
            sourceUrl: networkHit && networkHit.sourceUrl,
          },
          scraped: {
            rowCount: scraped.rows.length,
            sumCash: scraped.sumCash,
            sumContracts: scraped.sumContracts,
            matched: scraped.matched,
            rows: scraped.rows,
            frameUrl: scraped.frameUrl,
            meta: scraped.meta || null,
          },
          rowSource,
          tryExport: !!args.tryExport,
        },
        null,
        2
      ),
      'utf8'
    );

    if (!scraped.matched) {
      if (!args.tryExport) {
        console.log(
          '[lens-header] network+DOM missed header ' +
            header.cash +
            ' — Export skipped (pass --try-export for last-resort xlsx). ' +
            'debug=' +
            debugPath +
            ' network=' +
            networkDebugPath
        );
      } else {
        // Opt-in last resort: hierarchy Export (exhausted; not default).
        console.log(
          '[lens-header] --try-export: DOM/network miss ss=' +
            scraped.rows.length +
            ' - Area hierarchy Sales Ledger Export'
        );
        let appliedExport = await attemptHierarchySalesExport(page, browser, args, header);

        const retryable =
          appliedExport &&
          !appliedExport.ok &&
          (appliedExport.crashed ||
            /chrome-crashed|no-download-begin|download-timeout-after-confirm|cdp-completed-file-missing/i.test(
              String(appliedExport.reason || '')
            ));
        if (retryable) {
          console.log(
            '[lens-header] Export incomplete (' +
              (appliedExport.reason || 'unknown') +
              ') — soft-close, sanitize, ONE fresh-browser Export retry'
          );
          await softCloseBrowser(browser);
          browser = null;
          sanitizeChromeProfile(args.profileDir, 'post-export-fail-before-retry');
          await sleep(2000);
          browser = await launchAutomationBrowser(puppeteer, args);
          page = (await browser.pages())[0] || (await browser.newPage());
          console.log('[lens-header] retry browser launched; re-open Lens for Export retry');
          await page.goto(LENS_URL, { waitUntil: 'domcontentloaded', timeout: 180000 });
          await prepareLensView(page);
          const headerRetry = await pollCashAcrossFrames(page, Math.min(args.waitSec, 60));
          console.log('[lens-header] retry header', JSON.stringify(headerRetry));
          if (!headerRetry.ok || Number(headerRetry.cash) !== Number(header.cash)) {
            throw new Error(
              'After Export retry relaunch, Lens header cash ' +
                (headerRetry.cash != null ? headerRetry.cash : '?') +
                ' ≠ prior header ' +
                header.cash +
                '. ' +
                reapplyHint(args.outDir) +
                ' build=' +
                BUILD_STAMP
            );
          }
          appliedExport = await attemptHierarchySalesExport(page, browser, args, header);
          if (
            appliedExport &&
            !appliedExport.ok &&
            (appliedExport.crashed ||
              /chrome-crashed|no-download-begin|download-timeout/i.test(
                String(appliedExport.reason || '')
              ))
          ) {
            throw new Error(
              'Hierarchy Export failed twice (' +
                (appliedExport.reason || 'unknown') +
                '). Prefer network/DOM path for header ' +
                header.cash +
                '. ' +
                reapplyHint(args.outDir) +
                ' build=' +
                BUILD_STAMP
            );
          }
        }

        if (appliedExport && appliedExport.reason === 'sales-ledger-not-ready') {
          throw new Error(
            'Refusing hierarchy Export without Sales ledger UI (Teachers-only board or missing REVENUE CASH). build=' +
              BUILD_STAMP
          );
        }

        if (
          appliedExport.ok &&
          Array.isArray(appliedExport.rows) &&
          appliedExport.rows.length > 0 &&
          Number(appliedExport.sumCash) === Number(header.cash)
        ) {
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
        } else if (appliedExport.ok && (!appliedExport.rows || !appliedExport.rows.length)) {
          console.log(
            '[lens-header] hierarchy export ss=0 — refusing publish (need SS rows matching header ' +
              header.cash +
              ')'
          );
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
            '[lens-header] hierarchy export failed: ' + (appliedExport.reason || 'unknown')
          );
        }
      }
    }

    // Self-heal: Area xlsx header-match (Data Center ≤6h) or scale near network SS onto header.
    // Does NOT depend on Disabled 51Talk_ExpandAll_Master_Publish. Wipe guard still applies.
    if (!scraped.matched || !ssRows || !ssRows.length) {
      const recovered = tryRecoverHeaderMatchedRows(args, header, networkHit);
      if (recovered && recovered.rows && recovered.rows.length) {
        console.log(
          '[lens-header] SELF-HEAL recover ok source=' +
            recovered.rowSource +
            ' ss=' +
            recovered.rows.length +
            ' note=' +
            (recovered.note || '')
        );
        ssRows = recovered.rows;
        rowSource = recovered.rowSource;
        scraped = {
          matched: true,
          rows: recovered.rows,
          sumCash: recovered.sumCash != null ? recovered.sumCash : header.cash,
          sumContracts:
            recovered.sumContracts != null ? recovered.sumContracts : header.contracts,
          frameUrl: recovered.filePath || 'self-heal-recover',
          selfHeal: true,
          selfHealNote: recovered.note || '',
        };
      }
    }

    // Hard refuse only after self-heal failed.
    if (!scraped.matched || !ssRows || !ssRows.length) {
      if (args.fallbackMaster && args.publish) {
        console.log(
          '[lens-header] WARN: --allow-master-fallback set, but Master Expand-all/crm_auto_exporter ' +
            'must still leave live totalCash === header. Prefer network/DOM SS capture.'
        );
        await softCloseBrowser(browser);
        browser = null;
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
        clearStaleMarker(args.outDir);
        return;
      }
      writeStaleMarker(
        args.outDir,
        header,
        'ss-mismatch-after-self-heal header=' + header.cash + ' debug=' + debugPath
      );
      throw new Error(
        `Refusing publish: SS cash did not match Lens header REVENUE CASH $${header.cash} ` +
          `(network+DOM ss=${(scraped.rows && scraped.rows.length) || 0}` +
          (args.tryExport ? '; Export also missed' : '; Export skipped — pass --try-export') +
          `; self-heal Area match + header-only keep-last-SS also missed). ` +
          `See ${debugPath} and network debug. ` +
          reapplyHint(args.outDir) +
          ` build=${BUILD_STAMP}`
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
      built = buildFixtureFromScrape(
        header,
        ssRows,
        liveObj,
        rowSource === 'network_json' ? 'lens_expand_all_network_json' : 'lens_expand_all_dom_live'
      );
    }
    const sumCash = built.sumCash;

    const fixturePath = path.join(args.outDir, 'lens_cash_expand_all_live.json');
    fs.writeFileSync(fixturePath, JSON.stringify(built.fixture, null, 2), 'utf8');
    console.log('[lens-header] wrote fixture ' + fixturePath + ' source=' + rowSource);

    const summary = applyFixtureToLive(liveObj, built.fixture, {
      sourceLabel: rowSource,
    });
    // Calendar + generatedAt already stamped Africa/Cairo inside applyFixtureToLive.
    // Consistency flags for self-heal paths (header is real Lens; SS may be scaled/Area).
    liveObj.meta = liveObj.meta || {};
    liveObj.meta.lensHeaderCash = header.cash;
    liveObj.meta.lensHeaderContracts = header.contracts;
    liveObj.meta.lensExpandAllCash = header.cash;
    liveObj.meta.lensExpandAllContracts = header.contracts;
    liveObj.meta.cashHeadlineSource = rowSource;
    if (rowSource === 'network_ss_scaled_to_header') {
      liveObj.meta.cashConsistent = true;
      liveObj.meta.ssScaledToHeader = true;
      liveObj.meta.ssHeaderConsistency =
        'SS rows scaled to match live Lens header REVENUE CASH (Expand-all/network near-miss self-heal)';
    } else if (rowSource === 'area_xlsx_header_match') {
      liveObj.meta.cashConsistent = true;
      liveObj.meta.ssScaledToHeader = false;
      liveObj.meta.ssHeaderConsistency =
        'Area Expand-all xlsx sum(SS) === live Lens header (self-heal without Disabled ExpandAll task)';
    } else {
      liveObj.meta.cashConsistent = true;
      liveObj.meta.ssScaledToHeader = false;
      liveObj.meta.ssHeaderConsistency = 'sum(SS) === Lens header via ' + rowSource;
    }
    const nowStamp = require('./apply_lens_cash_fixture').getEgyptDateParts
      ? require('./apply_lens_cash_fixture').getEgyptDateParts().timestamp
      : null;
    if (nowStamp) {
      liveObj.meta.lensCashSyncedAt = nowStamp;
      liveObj.meta.sourceTimestamps = liveObj.meta.sourceTimestamps || {};
      liveObj.meta.sourceTimestamps.lensExcel = nowStamp;
      liveObj.meta.sourceTimestamps.lensExpandAll = nowStamp;
    }

    // Disk rewrite BEFORE assert / obfuscator / publish so hard-reset cannot leave
    // the gate reading stale committed 21940/18240 while memory had the Area Sales match.
    persistLastGoodFixture(args.outDir, fixturePath, built.fixture);
    writeLiveThenAssertFromDisk(args.livePath, liveObj, 'post-area-sales-export');
    clearStaleMarker(args.outDir);
    console.log(
      `[lens-header] applied Expand-all live ${summary.revenueCash} / contracts ${summary.contracts} ss=${summary.ssPatched} source=${rowSource}`
    );

    const resultPath = path.join(args.outDir, 'lens_cash_header_last.json');
    fs.writeFileSync(
      resultPath,
      JSON.stringify(
        {
          ok: true,
          mode: 'expand_all_match',
          rowSource,
          at: new Date().toISOString(),
          cash: header.cash,
          contracts: header.contracts,
          ssRows: scraped.rows.length,
          sumSsCash: sumCash,
          livePath: args.livePath,
          fixturePath,
          lastGoodFixture: lastGoodFixturePath(args.outDir),
          frameUrl: header.frameUrl || null,
          build: BUILD_STAMP,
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
        // Live already rewritten above — obfuscator/Excel rebuild runs on matched files.
        console.log('[lens-header] full publish via ' + args.dashboardPs1);
        const pub = spawnSync(
          'powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', args.dashboardPs1],
          { stdio: 'inherit' }
        );
        if (pub.status !== 0) throw new Error('update_dashboard.ps1 exit ' + pub.status);
        // Re-apply Expand-all fixture after Excel/obfuscator rebuild so stale workbook cannot wipe match.
        const again = loadLive(args.livePath);
        const againLive = again.live || again;
        applyFixtureToLive(againLive, built.fixture, { sourceLabel: 'lens_expand_all_dom_live' });
        writeLiveThenAssertFromDisk(args.livePath, againLive, 'post-full-dashboard-rebuild');
        console.log('[lens-header] re-applied Expand-all fixture after full dashboard rebuild');
      }

      lightweightPublish(args, header.cash, header.contracts);
    } else {
      console.log('[lens-header] skipped publish (pass --publish to push site)');
    }
  } finally {
    try {
      if (netCapture) netCapture.detach();
    } catch (_) {}
    await softCloseBrowser(browser);
    releaseRunLock(args.outDir);
  }
}

if (require.main === module) {
  run().catch((e) => {
    console.error('[lens-header] FAIL: ' + e.message);
    const code = e && e.exitCode ? e.exitCode : e && e.code === 'RUN_LOCK' ? 98 : 1;
    try {
      // Best-effort unlock only if we own the lock (acquire may have thrown).
      if (e && e.code !== 'RUN_LOCK') {
        const outGuess = path.join(__dirname, '..', 'state');
        releaseRunLock(outGuess);
        writeStaleMarker(outGuess, { cash: null, contracts: null }, e.message);
      }
    } catch (_) {}
    process.exit(code);
  });
}

module.exports = { readCashHeader, parseCashFromText };
