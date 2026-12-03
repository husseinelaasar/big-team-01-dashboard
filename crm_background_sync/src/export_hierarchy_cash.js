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
/**
 * Adaptive Export wait (seconds). Do NOT blind-wait 300s+150s.
 * Phase 1: must see CDP downloadWillBegin / .crdownload / new xlsx.
 * Phase 2: finish after begin signal.
 */
const DEFAULT_DOWNLOAD_BEGIN_SEC = 45;
const DEFAULT_DOWNLOAD_FINISH_SEC = 90;
const DEFAULT_DOWNLOAD_TIMEOUT_SEC = DEFAULT_DOWNLOAD_BEGIN_SEC + DEFAULT_DOWNLOAD_FINISH_SEC;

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
 * Prefer Page.downloadWillBegin / Page.downloadProgress (and Browser.* fallback)
 * with downloadPath forced to Data Center day folder. Do not kill Chrome here.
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
    beganAtMs: null,
    completedAtMs: null,
    pageEventsOk: false,
    browserEventsOk: false,
  };

  const attach = async (cdp, label) => {
    if (!cdp) return;
    state.sessions.push({ cdp, label });
    const onWillBegin = (ev) => {
      state.suggestedFilename = ev.suggestedFilename || state.suggestedFilename;
      state.guid = ev.guid || state.guid;
      if (!state.beganAtMs) state.beganAtMs = Date.now();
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
      if (ev.state === 'completed') {
        state.completed = true;
        state.completedAtMs = Date.now();
      }
      if (ev.state === 'canceled') state.canceled = true;
      if (ev.state === 'inProgress' && !state.beganAtMs) state.beganAtMs = Date.now();
      if (ev.state === 'completed' || ev.state === 'canceled' || ev.state === 'inProgress') {
        if (ev.state !== 'inProgress' || Date.now() - (state._lastProgLog || 0) > 5000) {
          state._lastProgLog = Date.now();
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
      }
    };
    try {
      // Prefer Page.* events (Hussein / Chromium Export path).
      cdp.on('Page.downloadWillBegin', onWillBegin);
      cdp.on('Page.downloadProgress', onProgress);
      cdp.on('Browser.downloadWillBegin', onWillBegin);
      cdp.on('Browser.downloadProgress', onProgress);
    } catch (_) {}

    let pageOk = false;
    let browserOk = false;
    try {
      await cdp.send('Page.setDownloadBehavior', {
        behavior: 'allow',
        downloadPath: dir,
        eventsEnabled: true,
      });
      pageOk = true;
      if (label === 'page') state.pageEventsOk = true;
      console.log('[hierarchy-export] CDP Page.setDownloadBehavior ok path=' + dir + ' via=' + label);
    } catch (_) {
      try {
        await cdp.send('Page.setDownloadBehavior', {
          behavior: 'allow',
          downloadPath: dir,
        });
        pageOk = true;
        console.log(
          '[hierarchy-export] CDP Page.setDownloadBehavior (no eventsEnabled) ok path=' +
            dir +
            ' via=' +
            label
        );
      } catch (ePage) {
        console.log(
          '[hierarchy-export] warn: Page.setDownloadBehavior failed via=' +
            label +
            ' ' +
            ((ePage && ePage.message) || 'unknown').toString().slice(0, 120)
        );
      }
    }
    try {
      await cdp.send('Browser.setDownloadBehavior', {
        behavior: 'allow',
        downloadPath: dir,
        eventsEnabled: true,
      });
      browserOk = true;
      if (label === 'browser') state.browserEventsOk = true;
      console.log('[hierarchy-export] CDP Browser.setDownloadBehavior ok path=' + dir + ' via=' + label);
    } catch (eBrowser) {
      if (!pageOk) {
        console.log(
          '[hierarchy-export] warn: Browser.setDownloadBehavior failed via=' +
            label +
            ' ' +
            ((eBrowser && eBrowser.message) || 'unknown').toString().slice(0, 120)
        );
      }
    }
    return pageOk || browserOk;
  };

  // Page session first so Page.downloadWillBegin/Progress fire for the Export tab.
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

function pickExportMenuItemInDom() {
  // Prefer Export dialog path (exact Export/导出). Fallback: Download / 下载 menu
  // (QuickBI card ⋯ sometimes exposes Download instead of Export).
  const items = Array.from(
    document.querySelectorAll(
      '.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item:not(.ant-dropdown-menu-item-disabled), .ant-dropdown:not(.ant-dropdown-hidden) [role="menuitem"], .bi-menu-item, .qbi-dropdown-menu-item, li.ant-dropdown-menu-item'
    )
  );
  const labels = items.map((i) => (i.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const score = (el) => {
    const t = ((el && el.innerText) || '').replace(/\s+/g, ' ').trim();
    const low = t.toLowerCase();
    if (/image|pdf|png|jpg|截图|图片|copy|复制/i.test(t)) return -50;
    if (t === 'Export' || t === '导出') return 100;
    if (low === 'export data' || t === '导出数据') return 95;
    if (t === 'Download' || t === '下载' || low === 'download excel') return 85;
    if (el && el.querySelector && el.querySelector('i.anticon-download, i.anticon-export, [data-icon="download"], [data-icon="export"]')) {
      return 70;
    }
    if (low.startsWith('export') || t.startsWith('导出')) return 50;
    if (low.startsWith('download') || t.startsWith('下载')) return 45;
    if (low.includes('export') || t.includes('导出')) return 20;
    if (low.includes('download') || t.includes('下载')) return 15;
    return -1;
  };
  let best = null;
  let bestScore = 0;
  for (const i of items) {
    const s = score(i);
    if (s > bestScore) {
      bestScore = s;
      best = i;
    }
  }
  if (!best || bestScore < 40) {
    return { ok: false, reason: 'export-label-not-found', menu: labels.slice(0, 10), bestScore };
  }
  const r = best.getBoundingClientRect();
  const label = (best.innerText || '').replace(/\s+/g, ' ').trim();
  try {
    best.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    best.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
    best.click();
    best.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  } catch (_) {}
  return {
    ok: true,
    reason: 'clicked-export',
    label,
    bestScore,
    x: r.x,
    y: r.y,
    w: r.width,
    h: r.height,
    menu: labels.slice(0, 10),
  };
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
  let menu = await frame.evaluate(pickExportMenuItemInDom);
  // Portal menus sometimes render on the top-level page, not the BI iframe.
  if (!menu.ok) {
    try {
      menu = await page.mainFrame().evaluate(pickExportMenuItemInDom);
      if (menu.ok) menu.via = 'main-frame-menu';
    } catch (_) {}
  }
  if (menu.ok && menu.x != null) {
    try {
      const fh = await frame.frameElement();
      const fb = fh ? await fh.boundingBox() : null;
      if (fb && !menu.via) {
        await page.mouse.click(
          Math.round(fb.x + menu.x + menu.w / 2),
          Math.round(fb.y + menu.y + menu.h / 2)
        );
      } else if (menu.via === 'main-frame-menu') {
        await page.mouse.click(
          Math.round(menu.x + menu.w / 2),
          Math.round(menu.y + menu.h / 2)
        );
      }
    } catch (_) {}
  }
  return { ...dots, ...menu };
}

/**
 * QuickBI Export dialog confirm — ported from crm_auto_exporter clickModalConfirm.
 * Modals mount via createPortal on page AND iframes; prefer real modal footer OK/Export/Download.
 */
async function clickModalConfirm(page, frame, maxAttempts = 12) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await sleep(700);
    const contexts = [frame, page.mainFrame()];
    try {
      for (const f of page.frames()) {
        if (f && !contexts.includes(f)) contexts.push(f);
      }
    } catch (_) {}

    for (const ctx of contexts.filter(Boolean)) {
      try {
        // Prefer Excel/xlsx radio if present before OK.
        try {
          await ctx.evaluate(() => {
            const labels = Array.from(document.querySelectorAll('label, span, div, .ant-radio-wrapper'));
            const excel = labels.find((n) => {
              const t = (n.innerText || '').replace(/\s+/g, ' ').trim().toLowerCase();
              return t === 'excel' || t === 'xlsx' || t.includes('excel') || t.includes('.xlsx');
            });
            if (excel) {
              try {
                excel.click();
              } catch (_) {}
            }
          });
        } catch (_) {}

        const btnResult = await ctx.evaluate(() => {
          const modalSels =
            '.ant-modal, [role="dialog"], .ant-modal-content, .next-dialog, .next-overlay-wrapper, .qbi-modal-content, .bi-modal-content';
          const modals = Array.from(document.querySelectorAll(modalSels)).reverse();
          for (const m of modals) {
            const wrap = m.closest('.ant-modal-wrap, .next-overlay-wrapper, [class*="modal-wrap"]');
            if (
              wrap &&
              (wrap.classList.contains('ant-modal-wrap-hidden') || wrap.style.display === 'none')
            ) {
              continue;
            }
            const style = window.getComputedStyle(m);
            if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
              continue;
            }
            if (m.offsetWidth === 0 || m.offsetHeight === 0) continue;

            const buttons = Array.from(m.querySelectorAll('button, .ant-btn, .next-btn')).filter(
              (b) => b.offsetWidth > 0 && !b.hasAttribute('disabled')
            );
            const confirmWords = [
              'ok',
              '确定',
              '确认',
              'confirm',
              'export',
              '导出',
              'download',
              '下载',
              'yes',
            ];
            let btn = buttons.find((b) => {
              const cleanTxt = (b.innerText || '').replace(/\s+/g, '').toLowerCase();
              return confirmWords.some((w) => cleanTxt === w || cleanTxt.includes(w));
            });
            if (!btn) {
              btn =
                m.querySelector(
                  '.ant-modal-footer .ant-btn-primary:not([disabled]), .ant-modal-footer button.ant-btn-primary'
                ) ||
                m.querySelector('.next-dialog-footer .next-btn-primary:not([disabled])') ||
                buttons.find((b) => b.classList.contains('ant-btn-primary'));
            }
            if (!btn) continue;
            btn.scrollIntoView({ behavior: 'instant', block: 'center' });
            btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
            btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
            try {
              btn.click();
            } catch (_) {}
            btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
            const r = btn.getBoundingClientRect();
            return {
              x: r.x,
              y: r.y,
              w: r.width,
              h: r.height,
              label: (btn.innerText || '').replace(/\s+/g, ' ').trim(),
            };
          }
          return null;
        });

        if (!btnResult) continue;

        let clickX = btnResult.x + btnResult.w / 2;
        let clickY = btnResult.y + btnResult.h / 2;
        if (ctx !== page.mainFrame() && typeof ctx.frameElement === 'function') {
          try {
            const fh = await ctx.frameElement();
            const fb = fh ? await fh.boundingBox() : null;
            if (fb) {
              clickX += fb.x;
              clickY += fb.y;
            }
          } catch (_) {}
        }
        if (clickX > 0 && clickY > 0) {
          await page.mouse.move(Math.round(clickX), Math.round(clickY));
          await sleep(100);
          await page.mouse.click(Math.round(clickX), Math.round(clickY));
        }
        try {
          await page.keyboard.press('Enter');
        } catch (_) {}
        await sleep(1200);
        return { ok: true, label: btnResult.label, attempt: attempt + 1 };
      } catch (_) {}
    }
  }
  return { ok: false, reason: 'modal-confirm-not-found' };
}

/**
 * After Export dialog OK, QuickBI may show a toast/link "Download" instead of
 * starting a browser download immediately — click it so CDP downloadWillBegin fires.
 */
async function clickPostExportDownloadLink(page, maxWaitSec = 25) {
  const end = Date.now() + maxWaitSec * 1000;
  while (Date.now() < end) {
    const contexts = [page.mainFrame()];
    try {
      for (const f of page.frames()) {
        if (f && !contexts.includes(f)) contexts.push(f);
      }
    } catch (_) {}
    for (const ctx of contexts) {
      try {
        const hit = await ctx.evaluate(() => {
          const nodes = Array.from(
            document.querySelectorAll('a, button, span, .ant-btn, .ant-notification-notice a, .ant-message a')
          );
          const target = nodes.find((n) => {
            const t = (n.innerText || n.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
            const low = t.toLowerCase();
            if (!t || t.length > 40) return false;
            if (n.offsetWidth === 0 && n.offsetHeight === 0) return false;
            return (
              t === 'Download' ||
              t === '下载' ||
              low === 'download excel' ||
              low === 'click to download' ||
              (low.includes('download') && !/image|pdf|png/i.test(t))
            );
          });
          if (!target) return null;
          const r = target.getBoundingClientRect();
          try {
            target.click();
          } catch (_) {}
          return {
            label: (target.innerText || '').replace(/\s+/g, ' ').trim(),
            x: r.x,
            y: r.y,
            w: r.width,
            h: r.height,
            href: target.href || null,
          };
        });
        if (hit) {
          let clickX = hit.x + hit.w / 2;
          let clickY = hit.y + hit.h / 2;
          if (ctx !== page.mainFrame() && typeof ctx.frameElement === 'function') {
            try {
              const fh = await ctx.frameElement();
              const fb = fh ? await fh.boundingBox() : null;
              if (fb) {
                clickX += fb.x;
                clickY += fb.y;
              }
            } catch (_) {}
          }
          if (hit.w > 0) {
            await page.mouse.click(Math.round(clickX), Math.round(clickY));
          }
          console.log('[hierarchy-export] clicked post-Export Download link ' + JSON.stringify(hit));
          return { ok: true, ...hit };
        }
      } catch (_) {}
    }
    await sleep(1000);
  }
  return { ok: false, reason: 'no-post-export-download-link' };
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
 * Phased download wait (no blind 300s+150s):
 *  1) beginSec — require CDP Page/Browser.downloadWillBegin, .crdownload, or new xlsx
 *  2) finishSec — after begin, wait for stable xlsx / CDP completed
 * Fail-fast on Chrome Aw Snap. Never kills Chrome.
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

  const beginSec = Math.max(
    15,
    Number(opts.beginTimeoutSec != null ? opts.beginTimeoutSec : DEFAULT_DOWNLOAD_BEGIN_SEC) ||
      DEFAULT_DOWNLOAD_BEGIN_SEC
  );
  const finishSec = Math.max(
    30,
    Number(
      opts.finishTimeoutSec != null
        ? opts.finishTimeoutSec
        : timeoutSec
          ? Math.max(30, timeoutSec - beginSec)
          : DEFAULT_DOWNLOAD_FINISH_SEC
    ) || DEFAULT_DOWNLOAD_FINISH_SEC
  );
  const beginEnd = startedAtMs + beginSec * 1000;
  let hardEnd = startedAtMs + (beginSec + finishSec) * 1000;
  if (timeoutSec) {
    hardEnd = Math.min(hardEnd, startedAtMs + timeoutSec * 1000);
  }
  console.log(
    '[hierarchy-export] wait phases beginSec=' +
      beginSec +
      ' finishSec=' +
      finishSec +
      ' hardCapSec=' +
      Math.round((hardEnd - startedAtMs) / 1000)
  );

  const minSize = 2000;
  let lastProgressLog = 0;
  let lastCrSize = -1;
  let stallMs = 0;
  let softAliveFails = 0;
  let sawBegin = false;
  const page = opts.page || null;
  const browser = opts.browser || null;
  const downloadState = opts.downloadState || null;

  const collectHits = () => {
    let hits = [];
    for (const dir of watchDirs) {
      hits = hits.concat(listRecentXlsx(dir, startedAtMs, minSize, filters));
    }
    if (downloadState && downloadState.suggestedFilename) {
      const prefer = hits.filter((h) => h.name === downloadState.suggestedFilename);
      if (prefer.length) {
        hits = prefer.concat(hits.filter((h) => h.name !== downloadState.suggestedFilename));
      }
    }
    hits.sort((a, b) => {
      const d = scoreXlsxName(b.name) - scoreXlsxName(a.name);
      return d !== 0 ? d : b.mtime - a.mtime;
    });
    return hits;
  };

  while (Date.now() < hardEnd) {
    await sleep(1000);

    if (page || browser) {
      const alive = await probeChromeAlive(page, browser);
      if (!alive.ok) {
        await sleep(2000);
        const lateHits = collectHits();
        if (lateHits.length) {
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
        if (softAliveFails >= 8) {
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

    const hits = collectHits();
    const inProgress = listInProgressDownloads(watchDirs, startedAtMs);
    const cdpBegan =
      downloadState &&
      (downloadState.beganAtMs ||
        downloadState.guid ||
        downloadState.suggestedFilename ||
        downloadState.progressState === 'inProgress' ||
        downloadState.completed);
    const cdpBusy =
      downloadState &&
      !downloadState.completed &&
      !downloadState.canceled &&
      (downloadState.guid || downloadState.progressState === 'inProgress');

    if (!sawBegin && (cdpBegan || inProgress.length || hits.length)) {
      sawBegin = true;
      hardEnd = Math.max(hardEnd, Date.now() + finishSec * 1000);
      if (timeoutSec) {
        hardEnd = Math.min(hardEnd, startedAtMs + timeoutSec * 1000);
      }
      console.log(
        '[hierarchy-export] download begin signal ok — finish window sec≈' +
          Math.round((hardEnd - Date.now()) / 1000)
      );
    }

    // Phase 1 fail-fast: no CDP begin / crdownload / xlsx after beginSec.
    if (!sawBegin && Date.now() >= beginEnd) {
      console.log(
        '[hierarchy-export] FAIL FAST no download begin within ' +
          beginSec +
          's (no Page/Browser.downloadWillBegin, .crdownload, or new xlsx)'
      );
      return { filePath: null, reason: 'no-download-begin', crashed: false };
    }

    if (inProgress.length || cdpBusy) {
      const top = inProgress.length
        ? inProgress.sort((a, b) => b.mtime - a.mtime)[0]
        : {
            name: (downloadState && downloadState.suggestedFilename) || '(cdp)',
            size: (downloadState && downloadState.receivedBytes) || 0,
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
      // Stall with no growth after begin → fail (do not hang forever).
      if (sawBegin && stallMs > 60000) {
        console.log('[hierarchy-export] FAIL FAST download stall 60s with no size growth');
        return { filePath: null, reason: 'download-stall', crashed: false };
      }
      continue;
    }

    if (hits.length || (downloadState && downloadState.completed)) {
      if (!hits.length && downloadState && downloadState.completed) {
        if (Date.now() - (downloadState.completedAtMs || Date.now()) > 20000) {
          return { filePath: null, reason: 'cdp-completed-file-missing', crashed: false };
        }
        if (Date.now() - lastProgressLog > 5000) {
          console.log(
            '[hierarchy-export] CDP completed but xlsx not in watch dirs yet name=' +
              (downloadState.suggestedFilename || '?')
          );
          lastProgressLog = Date.now();
        }
        continue;
      }
      if (!hits.length) continue;
      const best = hits[0];
      await sleep(1500);
      try {
        const st1 = fs.statSync(best.full);
        await sleep(1000);
        const st2 = fs.statSync(best.full);
        if (st2.size !== st1.size || st2.size < minSize) continue;
      } catch (_) {
        continue;
      }
      return { filePath: settleXlsxPath(primaryDir, best), reason: 'ok', crashed: false };
    }

    if (Date.now() - lastProgressLog > 15000) {
      console.log(
        '[hierarchy-export] still waiting for xlsx… phase=' +
          (sawBegin ? 'finish' : 'begin') +
          ' remainingSec=' +
          Math.max(0, Math.round((hardEnd - Date.now()) / 1000))
      );
      lastProgressLog = Date.now();
    }
  }
  return {
    filePath: null,
    reason: sawBegin ? 'download-timeout' : 'no-download-begin',
    crashed: false,
  };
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

/**
 * Disk recovery only when file is fresh AND Sales sumCash === live Lens header.
 * Prevents applying stale 26860 xlsx when header has moved to 29340.
 */
function findFreshMatchingSalesExport(searchDirs, headerCash, opts = {}) {
  const maxAgeMs = opts.maxAgeMs != null ? opts.maxAgeMs : 8 * 60 * 1000;
  const notBeforeMs = opts.notBeforeMs != null ? opts.notBeforeMs : Date.now() - maxAgeMs;
  const filters = ['Area', 'SS Lens', 'Hierarchy', 'Dashboard', 'Team'];
  const hits = [];
  for (const dir of expandSearchDirs(searchDirs)) {
    for (const h of listRecentXlsx(dir, notBeforeMs, 2000, filters)) {
      if (h.mtime < notBeforeMs) continue;
      hits.push(h);
    }
  }
  hits.sort((a, b) => b.mtime - a.mtime);
  for (const h of hits.slice(0, 10)) {
    const ageSec = Math.round((Date.now() - h.mtime) / 1000);
    const parsed = parseAreaExportXlsx(h.full);
    if (!parsed || !parsed.ok || parsed.ledger !== 'sales' || !parsed.rows || !parsed.rows.length) {
      if (parsed && (parsed.ledger === 'teachers' || parsed.error === 'teachers_table_not_sales')) {
        console.log('[hierarchy-export] skip Teachers xlsx ' + h.full);
      }
      continue;
    }
    if (Number(parsed.sumCash) !== Number(headerCash)) {
      console.log(
        '[hierarchy-export] skip fresh xlsx sumCash=' +
          parsed.sumCash +
          ' != header ' +
          headerCash +
          ' ageSec=' +
          ageSec +
          ' file=' +
          h.full
      );
      continue;
    }
    console.log(
      '[hierarchy-export] fresh matching Sales xlsx ' +
        h.full +
        ' sumCash=' +
        parsed.sumCash +
        ' ss=' +
        parsed.rows.length +
        ' ageSec=' +
        ageSec
    );
    return {
      ok: true,
      filePath: h.full,
      rows: parsed.rows,
      sumCash: parsed.sumCash,
      sumContracts: parsed.sumContracts,
      headers: parsed.headers,
      ledger: 'sales',
      reason: 'fresh-mtime-header-match',
      ageSec,
    };
  }
  return null;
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
      // Export dialog (Excel) confirm — search all frames like crm_auto_exporter.
      let conf = await clickModalConfirm(page, frame);
      console.log('[hierarchy-export] confirm', JSON.stringify(conf));

      // If dialog OK did not start CDP download, QuickBI may show a Download toast/link.
      const earlyBegin = await waitForNewXlsx(primaryDir, started, 12, nameFilters, {
        ...waitOpts,
        beginTimeoutSec: 10,
        finishTimeoutSec: 8,
      });
      if (earlyBegin.filePath) {
        return finishParse(earlyBegin.filePath);
      }
      if (earlyBegin.crashed) {
        return {
          ok: false,
          reason: earlyBegin.reason || 'chrome-crashed',
          crashed: true,
          frameUrl: url,
          downloadDir: primaryDir,
          watched: downloadWatchDirs(primaryDir),
          alive: earlyBegin.alive || null,
        };
      }
      if (earlyBegin.reason === 'no-download-begin' || !downloadState.beganAtMs) {
        console.log(
          '[hierarchy-export] no CDP download after Export confirm — try Download link / Downloads menu path'
        );
        const dlLink = await clickPostExportDownloadLink(page, 20);
        console.log('[hierarchy-export] post-export download link', JSON.stringify(dlLink));
        // Also try card ⋯ Download menu once if Export dialog produced no file.
        if (!dlLink.ok) {
          await scrollToHierarchyCard(frame);
          await sleep(500);
          // Re-open ⋯ and prefer Download item.
          const dots2 = await locateHierarchyMoreIcon(frame);
          if (dots2.ok) {
            try {
              const fh = await frame.frameElement();
              const fb = fh ? await fh.boundingBox() : null;
              if (fb && dots2.x != null) {
                await page.mouse.click(
                  Math.round(fb.x + dots2.x + Math.max(dots2.w, 4) / 2),
                  Math.round(fb.y + dots2.y + Math.max(dots2.h, 4) / 2)
                );
              }
            } catch (_) {}
            await sleep(1000);
            await frame.evaluate(() => {
              const items = Array.from(
                document.querySelectorAll(
                  '.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item, [role="menuitem"]'
                )
              );
              const target = items.find((i) => {
                const t = (i.innerText || '').replace(/\s+/g, ' ').trim().toLowerCase();
                return t === 'download' || t === '下载' || t.includes('download') || t.includes('下载');
              });
              if (target) target.click();
            });
            await sleep(1200);
            await clickModalConfirm(page, frame, 8);
          }
        }
      }

      // CRITICAL: phased CDP wait from post-confirm/download-link moment (not abandoned start).
      const waitStarted = Date.now();
      const waited = await waitForNewXlsx(primaryDir, waitStarted, timeoutSec, nameFilters, {
        ...waitOpts,
        beginTimeoutSec: opts.beginTimeoutSec || DEFAULT_DOWNLOAD_BEGIN_SEC,
        finishTimeoutSec: opts.finishTimeoutSec || DEFAULT_DOWNLOAD_FINISH_SEC,
      });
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
        last = {
          ok: false,
          reason: waited.reason || 'download-timeout',
          frameUrl: url,
          downloadDir: primaryDir,
          watched: downloadWatchDirs(primaryDir),
        };
        // Confirm OK but no begin/file: fail this attempt (caller may fresh-browser retry).
        // Short settle only if CDP completed but FS lag — not another long blind wait.
        if (conf && conf.ok && downloadState && downloadState.completed) {
          console.log('[hierarchy-export] CDP completed — brief FS settle 20s (no long retry)');
          const settle = await waitForNewXlsx(primaryDir, started, 25, nameFilters, {
            ...waitOpts,
            beginTimeoutSec: 5,
            finishTimeoutSec: 20,
          });
          if (settle.filePath) return finishParse(settle.filePath);
          if (settle.crashed) {
            return {
              ok: false,
              reason: settle.reason || 'chrome-crashed',
              crashed: true,
              frameUrl: url,
              downloadDir: primaryDir,
              watched: downloadWatchDirs(primaryDir),
              alive: settle.alive || null,
            };
          }
        }
        if (conf && conf.ok) {
          return {
            ok: false,
            reason: waited.reason || 'download-timeout-after-confirm',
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
  findFreshMatchingSalesExport,
  exporterTargetDir,
  downloadWatchDirs,
  waitForNewXlsx,
  probeChromeAlive,
  DOWNLOADS_DIR,
  DEFAULT_DOWNLOAD_TIMEOUT_SEC,
  DEFAULT_DOWNLOAD_BEGIN_SEC,
  DEFAULT_DOWNLOAD_FINISH_SEC,
  DASHBOARD_ROOT,
};
