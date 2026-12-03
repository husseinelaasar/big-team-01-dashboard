'use strict';

/**
 * Export Area/Big Team/Small Team/SS hierarchy via card ⋯ → Export,
 * then parse xlsx into SS cash rows (Hussein path when DOM scrape ss=0).
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { rootDir } = require('./config');

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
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

async function waitForNewXlsx(dir, startedAtMs, timeoutSec, filters) {
  const end = Date.now() + timeoutSec * 1000;
  while (Date.now() < end) {
    await sleep(1000);
    let files = [];
    try {
      files = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.xlsx') && !f.endsWith('.crdownload') && !f.startsWith('~$'));
    } catch (_) {
      continue;
    }
    const hits = files
      .filter((f) => {
        if (filters && filters.length && !filters.some((kw) => f.includes(kw))) {
          // still allow any recent xlsx if filter miss — QuickBI names vary
        }
        try {
          const st = fs.statSync(path.join(dir, f));
          return st.mtimeMs >= startedAtMs - 5000 && st.size >= 2000;
        } catch (_) {
          return false;
        }
      })
      .map((f) => ({ f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    if (hits.length) {
      await sleep(1500);
      return path.join(dir, hits[0].f);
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

/**
 * Full export path on an already-open Lens page/frame set.
 */
async function exportHierarchyCashRows(page, browser, opts = {}) {
  const downloadDir = opts.downloadDir || path.join(rootDir, 'state', 'hierarchy_exports');
  ensureDir(downloadDir);
  await setupDownload(page, browser, downloadDir);

  const frames = page.frames().filter((f) => {
    try {
      const u = f.url() || '';
      return u.includes('9255940d') || /quickbi|bi\.|alibaba/i.test(u);
    } catch (_) {
      return false;
    }
  });
  frames.push(page.mainFrame());

  let last = { ok: false, reason: 'no-frame' };
  for (const frame of frames) {
    try {
      await frame.evaluate(() => {
        window.scrollTo(0, 1500);
      });
      const started = Date.now();
      const before = fs.readdirSync(downloadDir);
      last = await clickExportMenu(page, frame);
      console.log('[hierarchy-export] menu', JSON.stringify(last));
      if (!last.ok) continue;
      await sleep(1200);
      const conf = await clickModalConfirm(page, frame);
      console.log('[hierarchy-export] confirm', JSON.stringify(conf));
      const filePath = await waitForNewXlsx(
        downloadDir,
        started,
        opts.timeoutSec || 90,
        ['Area', 'SS Lens', 'Hierarchy', 'Team', 'Dashboard']
      );
      if (!filePath) {
        last = { ok: false, reason: 'download-timeout', beforeCount: before.length };
        continue;
      }
      console.log('[hierarchy-export] downloaded', filePath);
      const parsed = parseAreaExportXlsx(filePath);
      console.log(
        '[hierarchy-export] parsed',
        JSON.stringify({
          ok: parsed.ok,
          ssCount: parsed.ssCount,
          sumCash: parsed.sumCash,
          sumContracts: parsed.sumContracts,
          error: parsed.error || null,
        })
      );
      if (!parsed.ok || !parsed.rows || !parsed.rows.length) {
        last = { ok: false, reason: 'parse-failed', parsed, filePath };
        continue;
      }
      return {
        ok: true,
        filePath,
        rows: parsed.rows,
        sumCash: parsed.sumCash,
        sumContracts: parsed.sumContracts,
        headers: parsed.headers,
      };
    } catch (e) {
      last = { ok: false, reason: e.message || String(e) };
    }
  }
  return last;
}

module.exports = {
  setupDownload,
  exportHierarchyCashRows,
  parseAreaExportXlsx,
  rowsToFixture,
};
