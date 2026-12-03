'use strict';

/**
 * Export Area/Big Team/Small Team/SS hierarchy via card menu -> Export,
 * then parse xlsx into SS cash rows (when DOM scrape ss=0).
 * Download wait watches Data Center day folder (e.g. 3Dec) + Downloads +
 * in-progress .crdownload files. Prefer Sales Ledger only.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { rootDir } = require('./config');

const DOWNLOADS_DIR = process.env.LENS_DOWNLOADS_DIR || 'C:\\Users\\husse\\Downloads';
const DASHBOARD_ROOT = process.env.LENS_DASHBOARD_ROOT || 'D:\\Lens\\Dashboard';
/** Default post-confirm wait (seconds). Hierarchy Export can be slow after Expand-all. */
const DEFAULT_DOWNLOAD_TIMEOUT_SEC = 300;

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function dayFolderName(d = new Date()) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()}${months[d.getMonth()]}`;
}

function defaultExporterTargetDir() {
  return path.join(rootDir, '..', 'Data Center', dayFolderName());
}

function exporterTargetDir() {
  return process.env.LENS_EXPORT_DIR || defaultExporterTargetDir();
}

function isWindowsAbs(p) {
  return /^[A-Za-z]:[\\/]/.test(String(p || ''));
}

function joinMaybeWin(root, ...parts) {
  if (isWindowsAbs(root)) {
    const sep = '\\';
    const cleaned = parts.map((p) => String(p).replace(/^[/\\]+/, '').replace(/[/\\]+/g, sep));
    return [String(root).replace(/[/\\]+$/g, ''), ...cleaned].join(sep);
  }
  return path.join(root, ...parts);
}

function normalizeWatchDir(d) {
  if (!d) return null;
  if (isWindowsAbs(d)) return String(d).replace(/\//g, '\\');
  return path.resolve(d);
}

/**
 * All dirs that Chrome / exporter may drop the Area hierarchy xlsx into.
 * Always includes D:\\Lens\\Dashboard\\Data Center\\{day} even if repo root differs.
 */
function downloadWatchDirs(primaryDir) {
  const day = dayFolderName();
  const dirs = [
    primaryDir,
    exporterTargetDir(),
    joinMaybeWin(DASHBOARD_ROOT, 'Data Center', day),
    path.join(rootDir, '..', 'Data Center', day),
    DOWNLOADS_DIR,
    path.join(rootDir, 'state', 'hierarchy_exports'),
  ];
  const out = [];
  const seen = new Set();
  for (const d of dirs) {
    const norm = normalizeWatchDir(d);
    if (!norm) continue;
    const key = norm.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(norm);
  }
  return out;
}

/**
 * Probe Puppeteer browser/page for disconnect / Aw Snap / RESULT_CODE_KILLED.
 * Used during xlsx wait so we fail fast instead of hanging after Chrome dies.
 */
async function probeChromeAlive(page, browser) {
  try {
    if (browser && typeof browser.isConnected === 'function' && !browser.isConnected()) {
      return { ok: false, reason: 'browser-disconnected' };
    }
  } catch (_) {
    return { ok: false, reason: 'browser-probe-failed' };
  }
  try {
    if (page && typeof page.isClosed === 'function' && page.isClosed()) {
      return { ok: false, reason: 'page-closed' };
    }
  } catch (_) {
    return { ok: false, reason: 'page-closed' };
  }
  if (!page) return { ok: true, reason: 'no-page' };
  try {
    const probe = await Promise.race([
      page.evaluate(() => {
        const t = ((document.title || '') + ' ' + ((document.body && document.body.innerText) || ''))
          .replace(/\s+/g, ' ')
          .slice(0, 400);
        const crashed =
          /Aw,? Snap|RESULT_CODE_KILLED|STATUS_.*CRASH|He's Dead, Jim|Sad tab|page crashed|无法访问此网页|喔唷/i.test(
            t
          );
        return { crashed, title: document.title || '', snippet: t.slice(0, 160) };
      }),
      sleep(2500).then(() => ({ timedOut: true })),
    ]);
    if (probe && probe.timedOut) return { ok: false, reason: 'page-evaluate-timeout' };
    if (probe && probe.crashed) {
      return {
        ok: false,
        reason: 'aw-snap',
        title: probe.title,
        snippet: probe.snippet,
      };
    }
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    if (/Target closed|Session closed|Protocol error|Most likely the page has been closed|Browser closed/i.test(msg)) {
      return { ok: false, reason: 'target-closed', detail: msg.slice(0, 160) };
    }
    // Transient evaluate errors on heavy BI pages — treat as alive unless repeated.
    return { ok: true, reason: 'evaluate-error-soft', detail: msg.slice(0, 120) };
  }
  return { ok: true, reason: 'alive' };
}

/**
 * Prefer CDP Browser.setDownloadBehavior (eventsEnabled) so downloads land in day folder
 * even when Chrome default Downloads would otherwise be used. Do not kill Chrome here.
 */
async function setupDownload(page, browser, dir) {
  ensureDir(dir);
  const state = {
    dir,
    sessions: [],
    suggestedFilename: null,
    guid: null,
    progressState: null,
    receivedBytes: 0,
    completed: false,
    canceled: false,
  };

  const attach = async (cdp, label) => {
    if (!cdp) return;
    state.sessions.push({ cdp, label });
    const onWillBegin = (ev) => {
      state.suggestedFilename = ev.suggestedFilename || state.suggestedFilename;
      state.guid = ev.guid || state.guid;
      console.log(
        '[hierarchy-export] CDP downloadWillBegin ' +
          JSON.stringify({
            label,
            guid: state.guid,
            suggestedFilename: state.suggestedFilename,
            url: (ev.url || '').slice(0, 120),
          })
      );
    };
    const onProgress = (ev) => {
      state.progressState = ev.state || state.progressState;
      state.receivedBytes = ev.receivedBytes != null ? ev.receivedBytes : state.receivedBytes;
      if (ev.state === 'completed') state.completed = true;
      if (ev.state === 'canceled') state.canceled = true;
      if (ev.state === 'completed' || ev.state === 'canceled') {
        console.log(
          '[hierarchy-export] CDP downloadProgress ' +
            JSON.stringify({
              label,
              state: ev.state,
              guid: ev.guid,
              receivedBytes: ev.receivedBytes,
            })
        );
      }
    };
    try {
      cdp.on('Browser.downloadWillBegin', onWillBegin);
      cdp.on('Browser.downloadProgress', onProgress);
      cdp.on('Page.downloadWillBegin', onWillBegin);
      cdp.on('Page.downloadProgress', onProgress);
    } catch (_) {}
    try {
      await cdp.send('Browser.setDownloadBehavior', {
        behavior: 'allow',
        downloadPath: dir,
        eventsEnabled: true,
      });
      console.log('[hierarchy-export] CDP Browser.setDownloadBehavior ok path=' + dir + ' via=' + label);
      return;
    } catch (e1) {
      try {
        await cdp.send('Page.setDownloadBehavior', {
          behavior: 'allow',
          downloadPath: dir,
        });
        console.log('[hierarchy-export] CDP Page.setDownloadBehavior ok path=' + dir + ' via=' + label);
      } catch (e2) {
        console.log(
          '[hierarchy-export] warn: setDownloadBehavior failed via=' +
            label +
            ' ' +
            ((e2 && e2.message) || (e1 && e1.message) || 'unknown').toString().slice(0, 120)
        );
      }
    }
  };

  try {
    const pageCdp = await page.target().createCDPSession();
    await attach(pageCdp, 'page');
  } catch (_) {}
  try {
    const browserCdp = await browser.target().createCDPSession();
    await attach(browserCdp, 'browser');
  } catch (_) {}

  return state;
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
    // Soft name filter: prefer keyword hits but never drop a brand-new xlsx after Export confirm.
    const softMiss =
      filters && filters.length && !filters.some((kw) => f.toLowerCase().includes(String(kw).toLowerCase()));
    try {
      const full = path.join(dir, f);
      const st = fs.statSync(full);
      const veryRecent = st.mtimeMs >= startedAtMs - 15000;
      if (st.mtimeMs >= startedAtMs - 8000 && st.size >= minSize) {
        if (softMiss && !veryRecent) continue;
        out.push({ full, mtime: st.mtimeMs, size: st.size, name: f, softMiss: !!softMiss });
      }
    } catch (_) {}
  }
  return out;
}

function listInProgressDownloads(dirs, startedAtMs) {
  const hits = [];
  for (const dir of dirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    let files = [];
    try {
      files = fs.readdirSync(dir);
    } catch (_) {
      continue;
    }
    for (const f of files) {
      if (!/\.(crdownload|tmp|partial)$/i.test(f) && !f.endsWith('.xlsx.crdownload')) continue;
      try {
        const full = path.join(dir, f);
        const st = fs.statSync(full);
        if (st.mtimeMs >= startedAtMs - 15000) {
          hits.push({ full, mtime: st.mtimeMs, size: st.size, name: f, dir });
        }
      } catch (_) {}
    }
  }
  return hits;
}

function scoreXlsxName(name) {
  let s = 0;
  if (/Area/i.test(name)) s += 4;
  if (/SS Lens|Hierarchy|Dashboard|Team/i.test(name)) s += 2;
  if (/Fixed|Teacher|授课|教师/i.test(name)) s -= 5;
  return s;
}

function settleXlsxPath(primaryDir, best) {
  const primaryResolved = isWindowsAbs(primaryDir)
    ? normalizeWatchDir(primaryDir)
    : path.resolve(primaryDir);
  if (normalizeWatchDir(path.dirname(best.full)) !== primaryResolved) {
    const target = path.join(primaryDir, best.name);
    try {
      ensureDir(primaryDir);
      fs.copyFileSync(best.full, target);
      return target;
    } catch (_) {
      return best.full;
    }
  }
  return best.full;
}

/**
 * Smarter download wait: CDP progress + Data Center\\{day} + Downloads.
 * Fail-fast if Chrome Aw Snap / disconnect mid-wait (do not hang full timeout).
 * Never kills Chrome — caller owns lifecycle.
 *
 * Returns { filePath|null, reason, crashed }.
 */
async function waitForNewXlsx(primaryDir, startedAtMs, timeoutSec, filters, opts = {}) {
  ensureDir(primaryDir);
  const watchDirs = downloadWatchDirs(primaryDir);
  for (const d of watchDirs) {
    try {
      ensureDir(d);
    } catch (_) {}
  }
  console.log(
    '[hierarchy-export] watching download dirs: ' +
      watchDirs.map((d) => JSON.stringify(d)).join(', ')
  );

  const hardEnd = Date.now() + (timeoutSec || DEFAULT_DOWNLOAD_TIMEOUT_SEC) * 1000;
  const minSize = 2000;
  let lastProgressLog = 0;
  let lastCrSize = -1;
  let stallMs = 0;
  let softAliveFails = 0;
  const page = opts.page || null;
  const browser = opts.browser || null;
  const downloadState = opts.downloadState || null;

  while (Date.now() < hardEnd) {
    await sleep(1000);

    // Fail fast on Chrome crash / Aw Snap / RESULT_CODE_KILLED — do not wait out timeout.
    if (page || browser) {
      const alive = await probeChromeAlive(page, browser);
      if (!alive.ok) {
        // Brief grace: xlsx may have flushed just as renderer died.
        await sleep(2000);
        let lateHits = [];
        for (const dir of watchDirs) {
          lateHits = lateHits.concat(listRecentXlsx(dir, startedAtMs, minSize, filters));
        }
        if (lateHits.length) {
          lateHits.sort((a, b) => scoreXlsxName(b.name) - scoreXlsxName(a.name) || b.mtime - a.mtime);
          const pathOut = settleXlsxPath(primaryDir, lateHits[0]);
          console.log(
            '[hierarchy-export] Chrome dead but recovered xlsx after crash grace: ' + pathOut
          );
          return { filePath: pathOut, reason: 'recovered-after-chrome-death', crashed: true };
        }
        console.log(
          '[hierarchy-export] FAIL FAST chrome not alive: ' +
            JSON.stringify({ reason: alive.reason, detail: alive.detail || alive.snippet || null })
        );
        return {
          filePath: null,
          reason: 'chrome-crashed:' + alive.reason,
          crashed: true,
          alive,
        };
      }
      if (alive.reason === 'evaluate-error-soft') {
        softAliveFails += 1;
        if (softAliveFails >= 5) {
          console.log('[hierarchy-export] FAIL FAST repeated page evaluate errors during download wait');
          return {
            filePath: null,
            reason: 'chrome-crashed:evaluate-errors',
            crashed: true,
            alive,
          };
        }
      } else {
        softAliveFails = 0;
      }
    }

    if (downloadState && downloadState.canceled) {
      return { filePath: null, reason: 'cdp-download-canceled', crashed: false };
    }

    let hits = [];
    for (const dir of watchDirs) {
      for (const h of listRecentXlsx(dir, startedAtMs, minSize, filters)) {
        hits.push(h);
      }
    }
    // Prefer CDP suggested filename when present.
    if (downloadState && downloadState.suggestedFilename) {
      const prefer = hits.filter((h) => h.name === downloadState.suggestedFilename);
      if (prefer.length) hits = prefer.concat(hits.filter((h) => h.name !== downloadState.suggestedFilename));
    }

    const inProgress = listInProgressDownloads(watchDirs, startedAtMs);
    const cdpBusy =
      downloadState &&
      !downloadState.completed &&
      !downloadState.canceled &&
      (downloadState.guid || downloadState.progressState === 'inProgress');

    if (inProgress.length || cdpBusy) {
      const top = inProgress.length
        ? inProgress.sort((a, b) => b.mtime - a.mtime)[0]
        : {
            name: downloadState.suggestedFilename || '(cdp)',
            size: downloadState.receivedBytes || 0,
            dir: primaryDir,
          };
      const sizeNow = top.size;
      if (sizeNow !== lastCrSize) {
        lastCrSize = sizeNow;
        stallMs = 0;
      } else {
        stallMs += 1000;
      }
      if (Date.now() - lastProgressLog > 8000) {
        console.log(
          '[hierarchy-export] download in progress ' +
            JSON.stringify({
              name: top.name,
              size: top.size,
              dir: top.dir,
              stallMs,
              cdp: downloadState
                ? {
                    state: downloadState.progressState,
                    bytes: downloadState.receivedBytes,
                    completed: downloadState.completed,
                  }
                : null,
            })
        );
        lastProgressLog = Date.now();
      }
      // Keep waiting while Chrome is writing — do NOT kill Chrome mid-download.
      continue;
    }

    if (hits.length || (downloadState && downloadState.completed)) {
      if (!hits.length && downloadState && downloadState.suggestedFilename) {
        // CDP says completed but file not yet visible — keep scanning briefly.
        if (Date.now() - lastProgressLog > 5000) {
          console.log(
            '[hierarchy-export] CDP completed but xlsx not in watch dirs yet name=' +
              downloadState.suggestedFilename
          );
          lastProgressLog = Date.now();
        }
        continue;
      }
      if (!hits.length) continue;
      hits.sort((a, b) => {
        const d = scoreXlsxName(b.name) - scoreXlsxName(a.name);
        return d !== 0 ? d : b.mtime - a.mtime;
      });
      const best = hits[0];
      await sleep(2000);
      try {
        const st1 = fs.statSync(best.full);
        await sleep(1500);
        const st2 = fs.statSync(best.full);
        if (st2.size !== st1.size || st2.size < minSize) continue;
      } catch (_) {
        continue;
      }
      return { filePath: settleXlsxPath(primaryDir, best), reason: 'ok', crashed: false };
    }

    if (Date.now() - lastProgressLog > 20000) {
      console.log(
        '[hierarchy-export] still waiting for xlsx… remainingSec=' +
          Math.max(0, Math.round((hardEnd - Date.now()) / 1000))
      );
      lastProgressLog = Date.now();
    }

    if (stallMs > 90000 && lastCrSize >= 0) {
      console.log('[hierarchy-export] warn: download stall size unchanged for ' + stallMs + 'ms');
      stallMs = 0;
    }
  }
  return { filePath: null, reason: 'download-timeout', crashed: false };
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
 * Prefer frames that show Area hierarchy + Sales (REVENUE CASH), not Teachers board.
 */
async function rankFramesForSalesExport(page) {
  const ranked = rankFrames(page);
  const enriched = [];
  for (const item of ranked) {
    let bonus = 0;
    let meta = { hierarchy: false, sales: false, teachers: false };
    try {
      meta = await item.frame.evaluate(() => {
        const text = (document.body && document.body.innerText) || '';
        const t = text.replace(/\s+/g, ' ');
        return {
          hierarchy: /Area\/Big Team\/Small Team\/SS|Area\/Big Team/i.test(t),
          sales: /REVENUE CASH|CONTRACTS/i.test(t),
          teachers: /VALID|UNFIXED|% PARTICIPATING|FIXED TEACHERS/i.test(t) && !/REVENUE CASH/i.test(t),
        };
      });
      if (meta.hierarchy) bonus += 20;
      if (meta.sales) bonus += 15;
      if (meta.teachers) bonus -= 40;
    } catch (_) {}
    enriched.push({ ...item, score: item.score + bonus, meta });
  }
  enriched.sort((a, b) => b.score - a.score);
  return enriched;
}

async function scrollToHierarchyCard(frame) {
  try {
    await frame.evaluate(() => {
      window.scrollTo(0, 1500);
      const allEls = Array.from(document.querySelectorAll('*'));
      const titleEl = allEls.find((el) => {
        const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
        if (!t || t.length > 80) return false;
        return t === 'Area/Big Team/Small Team/SS' || t.startsWith('Area/Big Team');
      });
      if (titleEl) {
        const card =
          titleEl.closest(
            '.component-card-wrapper, .bi-layout-tile, .react-grid-item, [class*="card-wrapper"], [class*="tile"]'
          ) || titleEl.parentElement;
        if (card) card.scrollIntoView({ behavior: 'instant', block: 'center' });
      }
      for (const el of Array.from(document.querySelectorAll('*'))) {
        if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = 1500;
      }
    });
  } catch (_) {}
}

/**
 * Full export path on an already-open Lens page/frame set.
 * Exports Area hierarchy Sales Ledger only; waits long on day-folder + Downloads.
 * On Chrome Aw Snap mid-wait: returns chrome-crashed immediately (caller may retry once).
 */
async function exportHierarchyCashRows(page, browser, opts = {}) {
  const primaryDir = opts.downloadDir || exporterTargetDir();
  ensureDir(primaryDir);
  const downloadState = await setupDownload(page, browser, primaryDir);
  const timeoutSec = opts.timeoutSec || DEFAULT_DOWNLOAD_TIMEOUT_SEC;
  console.log(
    '[hierarchy-export] downloadDir=' +
      primaryDir +
      ' timeoutSec=' +
      timeoutSec +
      ' requireSalesLedger=' +
      !!opts.requireSalesLedger
  );

  const ranked = await rankFramesForSalesExport(page);
  if (!ranked.length) {
    return { ok: false, reason: 'no-bi-frame' };
  }
  console.log(
    '[hierarchy-export] frames',
    JSON.stringify(
      ranked.slice(0, 6).map((r) => ({
        score: r.score,
        meta: r.meta || null,
        url: (r.url || '').slice(0, 100),
      }))
    )
  );

  const waitOpts = { page, browser, downloadState };
  const nameFilters = ['Area', 'SS Lens', 'Hierarchy', 'Team', 'Dashboard'];

  let last = { ok: false, reason: 'no-export' };
  for (const { frame, url, meta } of ranked) {
    try {
      if (opts.requireSalesLedger && meta && meta.teachers && !meta.sales) {
        console.log(
          '[hierarchy-export] skip Teachers-only frame ' + JSON.stringify((url || '').slice(0, 100))
        );
        continue;
      }
      if (opts.requireSalesLedger && meta && !meta.hierarchy && !meta.sales) {
        console.log(
          '[hierarchy-export] skip frame without Area hierarchy / REVENUE CASH ' +
            JSON.stringify((url || '').slice(0, 100))
        );
        continue;
      }

      await scrollToHierarchyCard(frame);
      await sleep(800);

      const started = Date.now();
      last = await clickExportMenu(page, frame);
      console.log('[hierarchy-export] menu', JSON.stringify({ ...last, frameUrl: (url || '').slice(0, 120) }));
      if (!last.ok) continue;

      await sleep(1500);
      // Confirm may live on the same BI frame or on page (portal).
      let conf = await clickModalConfirm(page, frame);
      if (!conf.ok) {
        conf = await clickModalConfirm(page, page.mainFrame());
      }
      console.log('[hierarchy-export] confirm', JSON.stringify(conf));

      // CRITICAL: after Export confirm, wait HERE. Never kill Chrome mid-download.
      // Do NOT click other frames (abandons Chrome download / wrong card).
      const waited = await waitForNewXlsx(primaryDir, started, timeoutSec, nameFilters, waitOpts);
      if (waited.crashed) {
        return {
          ok: false,
          reason: waited.reason || 'chrome-crashed',
          crashed: true,
          frameUrl: url,
          downloadDir: primaryDir,
          watched: downloadWatchDirs(primaryDir),
          alive: waited.alive || null,
        };
      }
      if (!waited.filePath) {
        last = { ok: false, reason: waited.reason || 'download-timeout', frameUrl: url };
        if (conf && conf.ok) {
          console.log(
            '[hierarchy-export] confirm OK but still no xlsx after ' +
              timeoutSec +
              's — final extended wait (no other-frame clicks, no Chrome kill)'
          );
          const retry = await waitForNewXlsx(
            primaryDir,
            started,
            Math.max(90, Math.floor(timeoutSec / 2)),
            nameFilters,
            waitOpts
          );
          if (retry.crashed) {
            return {
              ok: false,
              reason: retry.reason || 'chrome-crashed',
              crashed: true,
              frameUrl: url,
              downloadDir: primaryDir,
              watched: downloadWatchDirs(primaryDir),
              alive: retry.alive || null,
            };
          }
          if (retry.filePath) return finishParse(retry.filePath);
          return {
            ok: false,
            reason: 'download-timeout-after-confirm',
            frameUrl: url,
            downloadDir: primaryDir,
            watched: downloadWatchDirs(primaryDir),
          };
        }
        continue;
      }
      return finishParse(waited.filePath);
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      if (/Target closed|Session closed|Protocol error|Browser closed/i.test(msg)) {
        return {
          ok: false,
          reason: 'chrome-crashed:exception',
          crashed: true,
          detail: msg.slice(0, 200),
          frameUrl: url,
        };
      }
      last = { ok: false, reason: msg };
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
  downloadWatchDirs,
  waitForNewXlsx,
  probeChromeAlive,
  DOWNLOADS_DIR,
  DEFAULT_DOWNLOAD_TIMEOUT_SEC,
  DASHBOARD_ROOT,
};
