'use strict';

/**
 * Export Area/Big Team/Small Team/SS hierarchy via card menu -> Export,
 * then parse xlsx into SS cash rows (when DOM scrape ss=0).
 * Download wait mirrors crm_auto_exporter Area path (Data Center + Downloads).
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { rootDir } = require('./config');

const DOWNLOADS_DIR = process.env.LENS_DOWNLOADS_DIR || 'C:\\Users\\husse\\Downloads';

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function defaultExporterTargetDir() {
  const now = new Date();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return path.join(
    rootDir,
    '..',
    'Data Center',
    `${now.getDate()}${months[now.getMonth()]}`
  );
}

function exporterTargetDir() {
  return process.env.LENS_EXPORT_DIR || defaultExporterTargetDir();
}

async function setupDownload(page, browser, dir) {
  ensureDir(dir);
  try {
    const cdp = await page.target().createCDPSession();
    await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
  } catch (_) {}
  try {
    const cdpBrowser = await browser.target().createCDPSession();
    await cdpBrowser.send('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: dir,
    });
  } catch (_) {}
}

async function locateHierarchyMoreIcon(frame) {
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
    const more = card.querySelector(
      '.card-menu-wrapper i.common-more-outlined, i.common-more-outlined, .card-menu-wrapper [class*="common-more"], .card-menu-wrapper, [class*="more-outlined"], [aria-label*="more" i]'
    );
    if (!more) return { ok: false, reason: 'no-more-icon' };
    more.classList.remove('card-menu-hide');
    const icon = more.tagName === 'I' ? more : more.querySelector('i.common-more-outlined') || more;
    icon.classList.remove('card-menu-hide');
    icon.style.opacity = '1';
    icon.style.visibility = 'visible';
    icon.style.display = 'inline-block';
    icon.scrollIntoView({ behavior: 'instant', block: 'center' });
    const r = icon.getBoundingClientRect();
    return { ok: true, x: r.x, y: r.y, w: r.width, h: r.height };
  });
}

async function clickExportMenu(page, frame) {
  const dots = await locateHierarchyMoreIcon(frame);
  if (!dots.ok) return dots;
  try {
    const fh = await frame.frameElement();
    const fb = fh ? await fh.boundingBox() : null;
    if (fb && dots.x != null) {
      await page.mouse.click(
        Math.round(fb.x + dots.x + Math.max(dots.w, 4) / 2),
        Math.round(fb.y + dots.y + Math.max(dots.h, 4) / 2)
      );
    }
  } catch (_) {}
  await sleep(1200);
  const menu = await frame.evaluate(() => {
    const items = Array.from(
      document.querySelectorAll(
        '.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item, .bi-menu-item, [role="menuitem"], li'
      )
    );
    const labels = items.map((i) => (i.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const target = items.find((i) => {
      const txt = (i.innerText || '').trim();
      return txt === 'Export' || txt === '导出' || txt.includes('Export');
    });
    if (!target) return { ok: false, reason: 'export-label-not-found', menu: labels.slice(0, 10) };
    const r = target.getBoundingClientRect();
    try {
      target.click();
    } catch (_) {}
    return { ok: true, reason: 'clicked-export', x: r.x, y: r.y, w: r.width, h: r.height, menu: labels.slice(0, 10) };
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
  return { ...dots, ...menu };
}

async function clickModalConfirm(page, frame) {
  const hit = await frame.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('button, span, a, div'));
    const btn = nodes.find((n) => {
      const t = (n.innerText || '').replace(/\s+/g, ' ').trim().toLowerCase();
      return t === 'ok' || t === 'confirm' || t === '确定' || t === '导出' || t === 'export';
    });
    if (!btn) return null;
    const el = btn.closest('button') || btn;
    const r = el.getBoundingClientRect();
    try {
      el.click();
    } catch (_) {}
    return { x: r.x, y: r.y, w: r.width, h: r.height, label: (btn.innerText || '').trim() };
  });
  if (!hit) return { ok: false };
  try {
    const fh = await frame.frameElement();
    const fb = fh ? await fh.boundingBox() : null;
    if (fb && hit.x != null) {
      await page.mouse.click(
        Math.round(fb.x + hit.x + hit.w / 2),
        Math.round(fb.y + hit.y + hit.h / 2)
      );
    }
  } catch (_) {}
  return { ok: true, label: hit.label };
}

function listRecentXlsx(dir, startedAtMs, minSize, filters) {
  if (!dir || !fs.existsSync(dir)) return [];
  let files = [];
  try {
    files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.xlsx') && !f.endsWith('.crdownload') && !f.startsWith('~$'));
  } catch (_) {
    return [];
  }
  const out = [];
  for (const f of files) {
    if (filters && filters.length && !filters.some((kw) => f.includes(kw))) {
      // name filter soft — still allow if very recent
    }
    try {
      const full = path.join(dir, f);
      const st = fs.statSync(full);
      if (st.mtimeMs >= startedAtMs - 8000 && st.size >= minSize) {
        out.push({ full, mtime: st.mtimeMs, size: st.size, name: f });
      }
    } catch (_) {}
  }
  return out;
}

/**
 * Like crm_auto_exporter waitForNewDownload: primary dir + Downloads copy-in.
 */
async function waitForNewXlsx(primaryDir, startedAtMs, timeoutSec, filters) {
  ensureDir(primaryDir);
  const end = Date.now() + timeoutSec * 1000;
  const minSize = 2000;
  while (Date.now() < end) {
    await sleep(1000);
    let hits = listRecentXlsx(primaryDir, startedAtMs, minSize, filters);

    if (!hits.length && fs.existsSync(DOWNLOADS_DIR)) {
      const dlHits = listRecentXlsx(DOWNLOADS_DIR, startedAtMs, minSize, filters);
      for (const h of dlHits) {
        const target = path.join(primaryDir, h.name);
        try {
          fs.copyFileSync(h.full, target);
          hits.push({ full: target, mtime: h.mtime, size: h.size, name: h.name });
        } catch (_) {}
      }
    }

    // Also scan exporter Data Center day folder if different from primary
    const exporterDir = exporterTargetDir();
    if (!hits.length && exporterDir !== primaryDir && fs.existsSync(exporterDir)) {
      hits = listRecentXlsx(exporterDir, startedAtMs, minSize, filters);
      for (const h of hits.slice()) {
        if (path.dirname(h.full) !== primaryDir) {
          const target = path.join(primaryDir, h.name);
          try {
            fs.copyFileSync(h.full, target);
            h.full = target;
          } catch (_) {}
        }
      }
    }

    if (hits.length) {
      hits.sort((a, b) => b.mtime - a.mtime);
      await sleep(1500);
      return hits[0].full;
    }
  }
  return null;
}

function parseAreaExportXlsx(xlsxPath) {
  const script = path.join(rootDir, 'src', 'parse_lens_area_export.py');
  const py = process.env.PYTHON_EXE || 'python';
  let r = spawnSync(py, [script, xlsxPath], { encoding: 'utf8' });
  if ((r.status == null || r.status !== 0) && py === 'python') {
    r = spawnSync('python3', [script, xlsxPath], { encoding: 'utf8' });
  }
  if (r.stdout) {
    try {
      return JSON.parse(r.stdout.trim().split('\n').pop());
    } catch (e) {
      return { ok: false, error: 'json_parse: ' + e.message, raw: (r.stdout || '').slice(0, 500) };
    }
  }
  return {
    ok: false,
    error: (r.stderr || r.error || 'parse failed').toString().slice(0, 400),
    status: r.status,
  };
}

function expandSearchDirs(searchDirs) {
  const out = [];
  for (const dir of searchDirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    out.push(dir);
    try {
      for (const name of fs.readdirSync(dir)) {
        const p = path.join(dir, name);
        try {
          if (fs.statSync(p).isDirectory()) out.push(p);
        } catch (_) {}
      }
    } catch (_) {}
  }
  return out;
}

function findNewestAreaXlsx(searchDirs, maxAgeMs) {
  const filters = ['Area', 'SS Lens', 'Hierarchy', 'Dashboard', 'Team'];
  const cutoff = Date.now() - (maxAgeMs || 6 * 60 * 60 * 1000);
  const hits = [];
  for (const dir of expandSearchDirs(searchDirs)) {
    for (const h of listRecentXlsx(dir, cutoff, 2000, filters)) {
      // Prefer Area/SS Lens names when present
      const soft =
        !filters.length ||
        filters.some((kw) => h.name.includes(kw)) ||
        /Area|SS Lens|Hierarchy/i.test(h.name);
      if (soft || h.mtime >= cutoff) hits.push(h);
    }
  }
  hits.sort((a, b) => {
    const score = (n) =>
      (/Area/i.test(n) ? 3 : 0) + (/SS Lens/i.test(n) ? 2 : 0) + (/Hierarchy/i.test(n) ? 1 : 0);
    const d = score(b.name) - score(a.name);
    return d !== 0 ? d : b.mtime - a.mtime;
  });
  // Prefer first Sales Ledger file; skip Fixed Teachers.
  for (const h of hits.slice(0, 8)) {
    const parsed = parseAreaExportXlsx(h.full);
    if (parsed && parsed.ok && parsed.ledger === 'sales') return h.full;
    if (parsed && (parsed.error === 'teachers_table_not_sales' || parsed.ledger === 'teachers')) {
      console.log('[hierarchy-export] skip Teachers xlsx ' + h.full);
      continue;
    }
    if (parsed && parsed.ok) return h.full;
  }
  return hits[0] ? hits[0].full : null;
}

function rowsToFixture(headerCash, headerContracts, rows) {
  const byTeam = new Map();
  for (const row of rows) {
    const code = row.teamCode && row.teamCode !== 'UNKNOWN' ? row.teamCode : 'UNKNOWN';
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
      contracts: row.contracts || 0,
    });
    team.revenueCash += row.revenueCash;
    team.contracts += row.contracts || 0;
  }
  const sumCash = rows.reduce((a, r) => a + Number(r.revenueCash || 0), 0);
  const sumContracts = rows.reduce((a, r) => a + Number(r.contracts || 0), 0);
  const contracts =
    headerContracts != null && Number.isFinite(headerContracts) ? headerContracts : sumContracts;
  return {
    fixture: {
      boardId: 'me_lens',
      tabId: 'cash_achievement',
      capturedAt: new Date().toISOString(),
      source: 'lens_hierarchy_export_xlsx',
      header: {
        revenueCash: headerCash,
        refund: 0,
        cashRefund: headerCash,
        contracts,
        unitPrice: contracts ? Math.round(headerCash / contracts) : null,
        basicCashTarget: null,
        cashAchievement: null,
      },
      expandAll: true,
      hierarchy: {
        area: 'EG',
        bigTeam: 'MEKSA-EGSS01大组',
        teams: Array.from(byTeam.values()),
      },
      notes: ['Parsed from hierarchy card Export xlsx after Expand-all.'],
    },
    sumCash,
    sumContracts,
  };
}

function rankFrames(page) {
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
    if (url.includes('9255940d')) score += 10;
    if (/bi\.aliyuncs|quickbi/i.test(url)) score += 5;
    if (/xdomain-storage|g\.alicdn/i.test(url)) score -= 20;
    if (score > 0) scored.push({ frame: f, score, url });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored;
}

/**
 * Full export path on an already-open Lens page/frame set.
 */
async function exportHierarchyCashRows(page, browser, opts = {}) {
  const primaryDir = opts.downloadDir || exporterTargetDir();
  ensureDir(primaryDir);
  await setupDownload(page, browser, primaryDir);
  console.log('[hierarchy-export] downloadDir=' + primaryDir);

  const ranked = rankFrames(page);
  if (!ranked.length) {
    return { ok: false, reason: 'no-bi-frame' };
  }

  let last = { ok: false, reason: 'no-export' };
  for (const { frame, url } of ranked) {
    try {
      await frame.evaluate(() => {
        window.scrollTo(0, 1500);
      });
      const started = Date.now();
      last = await clickExportMenu(page, frame);
      console.log('[hierarchy-export] menu', JSON.stringify({ ...last, frameUrl: (url || '').slice(0, 120) }));
      if (!last.ok) continue;

      await sleep(1500);
      const conf = await clickModalConfirm(page, frame);
      console.log('[hierarchy-export] confirm', JSON.stringify(conf));

      // CRITICAL: wait for download HERE before trying other frames
      // (second frame often no-hierarchy-title and must not abandon the download).
      const filePath = await waitForNewXlsx(
        primaryDir,
        started,
        opts.timeoutSec || 120,
        ['Area', 'SS Lens', 'Hierarchy', 'Team', 'Dashboard']
      );
      if (!filePath) {
        last = { ok: false, reason: 'download-timeout', frameUrl: url };
        // still continue to next frame only if confirm also failed
        if (conf && conf.ok) {
          console.log('[hierarchy-export] confirm OK but download timeout on this frame - keep waiting dirs once more');
          const retry = await waitForNewXlsx(primaryDir, started, 45, [
            'Area',
            'SS Lens',
            'Hierarchy',
            'Team',
            'Dashboard',
          ]);
          if (!retry) continue;
          return finishParse(retry);
        }
        continue;
      }
      return finishParse(filePath);
    } catch (e) {
      last = { ok: false, reason: e.message || String(e) };
    }
  }
  return last;
}

function finishParse(filePath) {
  console.log('[hierarchy-export] downloaded', filePath);
  const parsed = parseAreaExportXlsx(filePath);
  console.log(
    '[hierarchy-export] parsed',
    JSON.stringify({
      ok: parsed.ok,
      ledger: parsed.ledger || null,
      ssCount: parsed.ssCount,
      sumCash: parsed.sumCash,
      sumContracts: parsed.sumContracts,
      error: parsed.error || null,
    })
  );
  if (parsed.error === 'teachers_table_not_sales' || parsed.ledger === 'teachers') {
    console.log(
      '[hierarchy-export] INTEGRITY VIOLATION: Fixed Teachers table, not Sales Ledger - discarding ' +
        filePath
    );
    try {
      fs.unlinkSync(filePath);
    } catch (_) {}
    return { ok: false, reason: 'teachers_table_not_sales', parsed, filePath };
  }
  if (!parsed.ok || !parsed.rows || !parsed.rows.length) {
    return { ok: false, reason: 'parse-failed', parsed, filePath };
  }
  if (parsed.ledger && parsed.ledger !== 'sales') {
    return { ok: false, reason: 'not_sales_ledger', parsed, filePath };
  }
  return {
    ok: true,
    filePath,
    rows: parsed.rows,
    sumCash: parsed.sumCash,
    sumContracts: parsed.sumContracts,
    headers: parsed.headers,
    ledger: 'sales',
  };
}

module.exports = {
  setupDownload,
  exportHierarchyCashRows,
  parseAreaExportXlsx,
  rowsToFixture,
  findNewestAreaXlsx,
  exporterTargetDir,
  DOWNLOADS_DIR,
};
