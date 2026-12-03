'use strict';

/**
 * Catalog-driven Expand-all driver for Windows Master.
 *
 * Uses D:\Lens\automation_chrome_profile (same as crm_auto_exporter.js).
 * Opens every expandAllRequired board/tab from fixtures/expand_all_catalog.json,
 * clicks Expand all on hierarchy tables, and records a machine-local run report.
 *
 * Scope: live dashboard data capture only — no file sharing / DingTalk / email.
 * Cloud VMs without the profile run --plan / dry paths via the orchestrator.
 */

const fs = require('fs');
const path = require('path');
const { rootDir } = require('./config');

const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEFAULT_PROFILE = 'D:\\Lens\\automation_chrome_profile';
const DEFAULT_PUPPETEER = 'D:\\Lens\\node_modules\\puppeteer-core';

function parseArgs(argv) {
  const get = (k, d) => argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) || d;
  return {
    planOnly: argv.includes('--plan') || argv.includes('--dry-run'),
    catalogPath: get('--catalog', path.join(rootDir, 'fixtures', 'expand_all_catalog.json')),
    outDir: get('--out', path.join(rootDir, 'state', 'expand_all_runs')),
    chromePath: process.env.LENS_CHROME_PATH || get('--chrome', DEFAULT_CHROME),
    profileDir: process.env.LENS_AUTOMATION_PROFILE || get('--profile', DEFAULT_PROFILE),
    puppeteerPath: process.env.LENS_PUPPETEER_PATH || get('--puppeteer', DEFAULT_PUPPETEER),
    boardFilter: get('--board', ''),
    headless: argv.includes('--headless'),
  };
}

function loadCatalog(catalogPath) {
  return JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
}

function planJobs(catalog, boardFilter) {
  const jobs = [];
  for (const board of catalog.boards || []) {
    if (boardFilter && board.id !== boardFilter) continue;
    for (const tab of board.tabs || []) {
      if (!tab.expandAllRequired) continue;
      jobs.push({
        boardId: board.id,
        sidebar: board.sidebar,
        url: board.url || null,
        worksIdHint: board.worksIdHint || null,
        tabId: tab.id,
        uiLabels: tab.uiLabels || [],
        hierarchyTable: tab.hierarchyTable || null,
        primaryMetrics: tab.primaryMetrics || [],
        feedsSite: tab.feedsSite || [],
        boardStatus: tab.boardStatus || tab.exporterStatus || null,
        fixture: tab.fixture || null,
      });
    }
  }
  return jobs;
}

async function clickExpandAllInFrame(page, frame) {
  // Prefer expand op inside Area/Big Team hierarchy card; CDP click; never last-menu-item.
  const loc = await frame.evaluate(() => {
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
      '.cross-table-expand-operator, [class*="expand-operator"], .crossTable-expand-icon, th .anticon, [class*="expand-icon"], [class*="Expand"]';
    let ops = Array.from(card.querySelectorAll(sels));
    if (!ops.length) ops = Array.from(document.querySelectorAll(sels));
    if (!ops.length) return { ok: false, reason: 'no-expand-op', scoped: !!titleEl };
    const op = ops[0];
    op.scrollIntoView({ behavior: 'instant', block: 'center' });
    const r = op.getBoundingClientRect();
    return { ok: true, scoped: !!titleEl, x: r.x, y: r.y, w: r.width, h: r.height, opCount: ops.length };
  });
  if (!loc.ok) return loc;
  try {
    const fh = await frame.frameElement();
    const fb = fh ? await fh.boundingBox() : null;
    if (page && fb && loc.x != null) {
      await page.mouse.click(
        Math.round(fb.x + loc.x + Math.max(loc.w, 4) / 2),
        Math.round(fb.y + loc.y + Math.max(loc.h, 4) / 2)
      );
    }
  } catch (_) {}
  await new Promise((r) => setTimeout(r, 900));
  const menu = await frame.evaluate(() => {
    const items = Array.from(
      document.querySelectorAll(
        '.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item, .bi-menu-item, [role="menuitem"]'
      )
    );
    const exp = items.find(
      (i) =>
        (i.innerText || '').trim().toLowerCase().includes('expand all') ||
        (i.innerText || '').includes('全部展开')
    );
    if (!exp) {
      return {
        ok: false,
        reason: 'expand-all-label-not-found',
        menu: items.map((i) => (i.innerText || '').trim()).filter(Boolean).slice(0, 8),
      };
    }
    try {
      exp.click();
    } catch (_) {}
    const r = exp.getBoundingClientRect();
    return { ok: true, reason: 'clicked-expand-all', x: r.x, y: r.y, w: r.width, h: r.height };
  });
  if (menu.ok && page && menu.x != null) {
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
  return { ...loc, ...menu };
}

async function selectTabByLabels(page, frame, labels) {
  const tabCoord = await frame.evaluate((uiLabels) => {
    const tabTexts = Array.from(
      document.querySelectorAll('.bi-tab-item-text, [class*="tab-item"], [role="tab"], div, span, a, li')
    );
    const lower = uiLabels.map((s) => String(s).toLowerCase());
    const target = tabTexts.find((t) => {
      const txt = (t.innerText || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (!txt || txt.length > 100) return false;
      return lower.some((l) => txt.includes(l.toLowerCase()) || l.toLowerCase().includes(txt));
    });
    if (!target) return null;
    const clickable = target.closest('.bi-tab-item, [class*="tab-item"], [role="tab"]') || target;
    try {
      clickable.click();
    } catch (_) {}
    const r = clickable.getBoundingClientRect();
    if (!r || r.width < 2 || r.height < 2) {
      return { ok: true, label: (target.innerText || '').trim() };
    }
    return {
      ok: true,
      label: (target.innerText || '').trim(),
      x: r.x,
      y: r.y,
      w: r.width,
      h: r.height,
    };
  }, labels);
  if (!tabCoord) return { ok: false, reason: 'tab-not-found' };
  if (page && tabCoord.x != null) {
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

async function clickFixedClassIfPresent(page, frame) {
  // Mirror header-sync: open Product line filter first, then Fixed class (Sales Ledger).
  const product = await selectTabByLabels(page, frame, [
    'Product line',
    'Product Line',
    '产品线',
  ]);
  if (product && product.ok) {
    await new Promise((r) => setTimeout(r, 900));
  }
  let fixed = await selectTabByLabels(page, frame, [
    'Fixed class',
    'Fixed Class',
    'FIXED CLASS',
    '固定班',
    '固定课',
    '固定班级',
  ]);
  if (fixed && fixed.ok) return fixed;
  // Dropdown options after Product line open
  fixed = await frame.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const items = Array.from(
      document.querySelectorAll(
        '.ant-select-item, .ant-select-item-option, [role="option"], li, label'
      )
    );
    const hit = items.find((el) => {
      const t = norm(el.innerText);
      if (!t || t.length > 48) return false;
      const u = t.toUpperCase();
      return (
        (u.includes('FIXED CLASS') || u.includes('固定班') || u.includes('固定课')) &&
        !/TEACHER/i.test(t)
      );
    });
    if (!hit) return { ok: false, reason: 'label-not-found' };
    try {
      hit.click();
    } catch (_) {}
    const r = hit.getBoundingClientRect();
    return {
      ok: true,
      label: norm(hit.innerText).slice(0, 60),
      x: r.x,
      y: r.y,
      w: r.width,
      h: r.height,
    };
  });
  if (fixed && fixed.ok && fixed.x != null) {
    try {
      const fh = await frame.frameElement();
      const fb = fh ? await fh.boundingBox() : null;
      if (fb) {
        await page.mouse.click(
          Math.round(fb.x + fixed.x + Math.max(fixed.w, 4) / 2),
          Math.round(fb.y + fixed.y + Math.max(fixed.h, 4) / 2)
        );
      }
    } catch (_) {}
  }
  return fixed || { ok: false, reason: 'label-not-found' };
}

async function findBiFrame(page, worksHint, tries = 20) {
  for (let i = 0; i < tries; i++) {
    const frames = page.frames();
    const hit = frames.find((f) => {
      const u = f.url() || '';
      if (worksHint && u.includes(String(worksHint).slice(0, 8))) return true;
      return u.includes('quickbi') || u.includes('alibaba') || u.includes('bi.');
    });
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}

async function runLive(opts, jobs) {
  if (!fs.existsSync(opts.puppeteerPath)) {
    throw new Error(`puppeteer-core not found at ${opts.puppeteerPath} (Master Windows path expected)`);
  }
  if (!fs.existsSync(opts.profileDir)) {
    throw new Error(`automation profile missing: ${opts.profileDir}`);
  }
  if (!fs.existsSync(opts.chromePath)) {
    throw new Error(`Chrome not found: ${opts.chromePath}`);
  }

  // eslint-disable-next-line import/no-dynamic-require, global-require
  const puppeteer = require(opts.puppeteerPath);
  const browser = await puppeteer.launch({
    executablePath: opts.chromePath,
    userDataDir: opts.profileDir,
    headless: opts.headless,
    defaultViewport: null,
    args: ['--start-maximized', '--disable-popup-blocking'],
  });

  const results = [];
  try {
    const page = await browser.newPage();
    for (const job of jobs) {
      const started = new Date().toISOString();
      const entry = {
        ...job,
        startedAt: started,
        status: 'PENDING',
        expand: null,
        tabSelect: null,
        error: null,
      };
      try {
        if (!job.url) {
          entry.status = 'SKIPPED_NO_URL';
          entry.error = 'Board URL unknown — fill catalog url on Master after first discovery';
          results.push(entry);
          continue;
        }
        await page.goto(job.url, { waitUntil: 'networkidle2', timeout: 90000 }).catch(() => {});
        await new Promise((r) => setTimeout(r, job.tabId === 'cash_achievement' ? 10000 : 5000));
        let frame = await findBiFrame(page, job.worksIdHint, 25);
        if (!frame) {
          entry.status = 'AUTH_OR_FRAME_BLOCKED';
          entry.error = 'QuickBI frame not found — re-login automation_chrome_profile on Master';
          results.push(entry);
          continue;
        }
        // cash_achievement: Fixed class → CASH & ACHIEVEMENT before Expand-all (Hussein order).
        if (job.tabId === 'cash_achievement') {
          entry.fixedClass = await clickFixedClassIfPresent(page, frame);
          await new Promise((r) => setTimeout(r, 2500));
          frame = (await findBiFrame(page, job.worksIdHint, 10)) || frame;
        }
        if (job.uiLabels.length) {
          entry.tabSelect = await selectTabByLabels(page, frame, job.uiLabels);
          await new Promise((r) => setTimeout(r, job.tabId === 'cash_achievement' ? 5000 : 3500));
          frame = (await findBiFrame(page, job.worksIdHint, 10)) || frame;
        }
        await frame.evaluate(() => {
          window.scrollTo(0, 1500);
          for (const el of Array.from(document.querySelectorAll('*'))) {
            if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = 1500;
          }
        });
        await new Promise((r) => setTimeout(r, 2000));
        entry.expand = await clickExpandAllInFrame(page, frame);
        // Retry for cash tab if hierarchy/expand op not ready yet.
        if ((!entry.expand || !entry.expand.ok) && job.tabId === 'cash_achievement') {
          for (let retry = 1; retry <= 2 && (!entry.expand || !entry.expand.ok); retry++) {
            await new Promise((r) => setTimeout(r, 3000));
            frame = (await findBiFrame(page, job.worksIdHint, 10)) || frame;
            await clickFixedClassIfPresent(page, frame);
            await new Promise((r) => setTimeout(r, 1500));
            await selectTabByLabels(
              page,
              frame,
              job.uiLabels.length ? job.uiLabels : ['CASH & ACHIEVEMENT']
            );
            await new Promise((r) => setTimeout(r, 5000));
            await frame.evaluate(() => {
              window.scrollTo(0, 1500);
              for (const el of Array.from(document.querySelectorAll('*'))) {
                if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = 1500;
              }
            });
            entry.expand = await clickExpandAllInFrame(page, frame);
            entry.expandRetry = retry;
          }
        }
        await new Promise((r) => setTimeout(r, 5000));
        entry.status = entry.expand && entry.expand.ok ? 'EXPAND_OK' : 'EXPAND_MISS';
      } catch (err) {
        entry.status = 'ERROR';
        entry.error = err.message || String(err);
      }
      entry.finishedAt = new Date().toISOString();
      results.push(entry);
      console.log(
        `[expand-driver] ${job.boardId}/${job.tabId} → ${entry.status}` +
          (entry.expand ? ` (${entry.expand.reason})` : '')
      );
    }
  } finally {
    await browser.close().catch(() => {});
  }
  return results;
}

function writeReport(outDir, payload) {
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outPath = path.join(outDir, `expand_all_run_${stamp}.json`);
  const latest = path.join(outDir, 'latest.json');
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
  fs.writeFileSync(latest, JSON.stringify(payload, null, 2));
  return outPath;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const catalog = loadCatalog(opts.catalogPath);
  const jobs = planJobs(catalog, opts.boardFilter);

  console.log(`[expand-driver] Catalog jobs needing Expand-all: ${jobs.length}`);
  for (const j of jobs) {
    console.log(`  - ${j.boardId}/${j.tabId} (${j.boardStatus}) url=${j.url ? 'yes' : 'no'}`);
  }

  if (opts.planOnly) {
    const reportPath = writeReport(opts.outDir, {
      mode: 'plan',
      generatedAt: new Date().toISOString(),
      profileDir: opts.profileDir,
      jobCount: jobs.length,
      jobs,
      note: 'Plan only — run without --plan/--dry-run on Master Windows to execute Expand-all',
    });
    console.log(`[expand-driver] Plan written: ${reportPath}`);
    console.log('[expand-driver] DONE OK (plan)');
    return;
  }

  const results = await runLive(opts, jobs);
  const ok = results.filter((r) => r.status === 'EXPAND_OK').length;
  const blocked = results.filter((r) => r.status === 'AUTH_OR_FRAME_BLOCKED').length;
  const reportPath = writeReport(opts.outDir, {
    mode: 'live',
    generatedAt: new Date().toISOString(),
    profileDir: opts.profileDir,
    jobCount: jobs.length,
    expandOk: ok,
    authBlocked: blocked,
    results,
    next: [
      'Run crm_auto_exporter.js for official xlsx captures (Area Hierarchy already Expand-alls cash)',
      'Run update_dashboard.ps1 to rebuild live_crm_data.js + publish (no DingTalk in this path)',
      'npm run expand-sim:strict as gate vs Lens cash fixture / live file',
    ],
  });
  console.log(`[expand-driver] Report: ${reportPath}`);
  console.log(`[expand-driver] expandOk=${ok}/${jobs.length} authBlocked=${blocked}`);
  if (blocked > 0) {
    console.error('[expand-driver] DONE FAIL — re-login D:\\Lens\\automation_chrome_profile');
    process.exit(3);
  }
  console.log('[expand-driver] DONE OK');
}

module.exports = { planJobs, loadCatalog, parseArgs };

if (require.main === module) {
  main().catch((err) => {
    console.error('[expand-driver] FATAL', err.message || err);
    process.exit(1);
  });
}
