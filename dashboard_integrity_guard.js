/**
 * Dashboard integrity guard (DL-3).
 * Runs after live_crm_data.js + dashboard.js.
 * - Fixes stale hardcoded Next Day BM header (was stuck on D19: 53%)
 * - When cashTargetsPending / all targets are $0: replaces false "✓ Met" BM pills with N/A
 * - Surfaces honesty banners: targets pending, source staleness, MTD vs KPI cash mismatch
 * Does not invent Lens KPIs. Does not share files.
 */
(function () {
  'use strict';

  function live() {
    return window.__LIVE_CRM_DATA__ || null;
  }

  function pacingForDay(day) {
    const d = live();
    if (!d) return null;
    const curve = d.pacingCurve || {};
    const v = curve[String(day)] != null ? curve[String(day)] : curve[day];
    return v != null ? Number(v) : null;
  }

  function fixBmHeader() {
    const d = live();
    if (!d || !d.meta) return;
    const day = Number(d.meta.dayOfMonth) || 0;
    const nextDay = Math.min(Number(d.meta.daysInMonth) || 31, day + 1);
    const pct = pacingForDay(nextDay);
    const label =
      pct != null
        ? 'Next Day BM (D' + nextDay + ': ' + pct + '%)'
        : 'Next Day BM (D' + nextDay + ')';
    const nodes = document.querySelectorAll(
      '#individualFullTable thead th, th[title*="Next day benchmark"], th[title*="benchmark"]'
    );
    nodes.forEach(function (th) {
      const t = (th.textContent || '').replace(/\s+/g, ' ');
      if (/Next Day BM|بنشمارك الغد|明日基准/i.test(t) || (th.getAttribute('title') || '').includes('benchmark')) {
        // keep emoji if present
        const hasRocket = /🚀/.test(th.textContent || '');
        const next = (hasRocket ? '🚀 ' : '') + label;
        // Only write when changed — rewriting textContent always fires MutationObserver.
        if (th.textContent !== next) th.textContent = next;
        th.setAttribute('data-integrity-bm-header', '1');
      }
    });
  }

  function targetsPending() {
    const d = live();
    if (!d || !d.kpis) return false;
    if (d.kpis.cashTargetsPending) return true;
    const reps = d.reps || [];
    if (!reps.length) return false;
    return reps.every(function (r) {
      return !r.target;
    });
  }

  function neutralizeFalseMet(root) {
    if (!targetsPending()) return 0;
    const scope = root || document;
    let n = 0;
    const walk = scope.querySelectorAll
      ? scope.querySelectorAll('span, div, td, li, button')
      : [];
    walk.forEach(function (el) {
      if (el.children && el.children.length > 2) return;
      if (el.getAttribute('data-integrity-bm-na')) return;
      const txt = (el.textContent || '').trim();
      if (!txt) return;
      // False Met when BM cash floor is $0 because targets are pending
      if (/^✓?\s*Met\b/i.test(txt) || /^Met\s*\(/i.test(txt) || /Met \(\+\$/.test(txt)) {
        const next = 'BM N/A (targets pending)';
        if (el.textContent !== next) el.textContent = next;
        el.setAttribute('title', 'December cash targets not loaded - Next Day BM Met is disabled');
        el.style.opacity = '0.85';
        el.setAttribute('data-integrity-bm-na', '1');
        n += 1;
      }
    });
    return n;
  }

  function hoursBetween(a, b) {
    return Math.abs(a.getTime() - b.getTime()) / 36e5;
  }

  function parseStamp(s) {
    if (!s) return null;
    // "YYYY-MM-DD HH:MM:SS" as Cairo wall — treat as local-like Date
    const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  }

  function ensureBanner() {
    let el = document.getElementById('integrityGuardBanner');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'integrityGuardBanner';
    el.setAttribute('role', 'status');
    el.style.cssText =
      'margin:8px 12px 0;padding:10px 14px;border-radius:10px;border:1px solid rgba(245,158,11,.45);' +
      'background:rgba(245,158,11,.10);color:inherit;font-size:0.82rem;line-height:1.45;display:none;';
    const host =
      document.querySelector('.sheet-sync-container') ||
      document.querySelector('main') ||
      document.body;
    if (host && host.parentNode) {
      host.parentNode.insertBefore(el, host.nextSibling);
    } else {
      document.body.insertBefore(el, document.body.firstChild);
    }
    return el;
  }

  function money(n) {
    return '$' + Number(n || 0).toLocaleString();
  }

  function setText(id, next) {
    const el = document.getElementById(id);
    if (!el || next == null) return;
    if (el.textContent !== next) el.textContent = next;
  }

  function sumRepsCash(d) {
    return (d.reps || []).reduce(function (a, r) {
      return a + Number(r.cash || r.mtdCash || 0);
    }, 0);
  }

  /**
   * Prefer Lens header / kpis.totalCash for the hero cash tile.
   * dashboard.js often paints #totalCash from the Expand-all SS/reps sum
   * (e.g. $18,240) even after live_crm_data.js was patched to Lens header
   * REVENUE CASH (e.g. $21,940). Re-assert the KPI so site matches CRM.
   */
  function paintLensHeadlineKpis() {
    const d = live();
    if (!d || !d.kpis) return;
    const k = d.kpis;
    const meta = d.meta || {};
    const headline =
      meta.cashHeadlineSource === 'lens_header_dom' ||
      (k.totalCash != null && Number(k.totalCash) !== sumRepsCash(d));

    if (k.totalCash == null) return;

    // Always keep hero cash aligned to authoritative KPI cash.
    setText('totalCash', money(k.totalCash));

    if (k.totalContracts != null) {
      setText('totalContracts', String(Number(k.totalContracts)));
    }

    if (headline || targetsPending()) {
      const upgrades = Number(k.mtdUpgradeOrders || 0);
      const normals =
        k.mtdNormalOrders != null && Number(k.mtdNormalOrders) > 0
          ? Number(k.mtdNormalOrders)
          : Math.max(0, Number(k.totalContracts || 0) - upgrades);
      const avg = Number(k.avgTicket || 0);
      if (targetsPending()) {
        setText(
          'contractsSub',
          'Target: pending | Normal: ' + normals + ' | Upgrade: ' + upgrades
        );
        setText(
          'contractsPct',
          'Targets pending | Avg: ' + money(avg) + ' / contract'
        );
        setText(
          'cashPct',
          'Lens header cash · targets pending (not % of Dec quota)'
        );
        const cashBar = document.getElementById('cashBar');
        if (cashBar && cashBar.style.width !== '0%') cashBar.style.width = '0%';
        const contractsBar = document.getElementById('contractsBar');
        if (contractsBar && contractsBar.style.width !== '0%') {
          contractsBar.style.width = '0%';
        }
      } else if (k.totalTarget) {
        const ach = (Number(k.totalCash) / Number(k.totalTarget)) * 100;
        setText('cashPct', ach.toFixed(1) + '% Achieved');
        const cashBar = document.getElementById('cashBar');
        if (cashBar) {
          const w = Math.max(0, Math.min(100, ach)).toFixed(1) + '%';
          if (cashBar.style.width !== w) cashBar.style.width = w;
        }
      }
    }
  }

  function paintKpiPlaceholders() {
    const d = live();
    if (!d || !d.kpis) return;
    const k = d.kpis;
    const day = Number((d.meta && d.meta.dayOfMonth) || k.dayOfMonth || 0);
    const bm = Number(k.expectedPctByToday);
    const cashTarget = document.getElementById('cashTarget');
    const achSub = document.getElementById('achSub');
    paintLensHeadlineKpis();
    if (targetsPending()) {
      if (cashTarget) {
        cashTarget.textContent =
          'Target: pending (Dec quotas not loaded) | MTD Cash $' +
          Number(k.totalCash || 0).toLocaleString();
      }
      if (achSub) {
        achSub.textContent =
          'Day ' +
          day +
          ' Benchmark: ' +
          (Number.isFinite(bm) ? bm + '%' : '—') +
          ' | Target: pending';
      }
    } else if (k.totalTarget) {
      if (cashTarget) {
        cashTarget.textContent =
          'Target: $' +
          Number(k.totalTarget).toLocaleString() +
          ' | MTD Cash $' +
          Number(k.totalCash || 0).toLocaleString();
      }
      if (achSub) {
        achSub.textContent =
          'Day ' +
          day +
          ' Benchmark: ' +
          (Number.isFinite(bm) ? bm + '%' : '—') +
          ' | Target: $' +
          Number(k.totalTarget).toLocaleString();
      }
    }
  }

  function paintBanner() {
    const d = live();
    if (!d) return;
    const notes = [];
    const k = d.kpis || {};
    const meta = d.meta || {};

    if (targetsPending()) {
      notes.push(
        'Cash targets pending (all TARGET $0) — ACH% and Next Day BM Met are not meaningful until December quotas load. Stale $173,541 placeholders are suppressed.'
      );
    }

    const mtd = d.mtdTimeline || [];
    if (mtd.length && k.totalCash != null && !meta.mtdTimelineReconciledToLensCash) {
      const last = mtd[mtd.length - 1];
      const cum = last && last.cumCash;
      if (cum != null && Number(cum) !== Number(k.totalCash)) {
        notes.push(
          'MTD timeline cumCash $' +
            Number(cum).toLocaleString() +
            ' ≠ Individuals totalCash $' +
            Number(k.totalCash).toLocaleString() +
            ' — trust Individuals / Lens Expand-all cash until Master republish reconciles the curve.'
        );
      }
    }

    const stamps = meta.sourceTimestamps || {};
    const gen = parseStamp(meta.generatedAt);
    const ec = parseStamp(stamps.englishClubExcel);
    if (gen && ec && hoursBetween(gen, ec) >= 18) {
      notes.push(
        'English Club Excel is stale (' +
          stamps.englishClubExcel +
          ' vs generatedAt ' +
          meta.generatedAt +
          ').'
      );
    }

    if (k.unprocessedUsd && Number(k.unprocessedUsd) > 0) {
      notes.push(
        'Unprocessed CRM pending ~$' +
          Number(k.unprocessedUsd).toLocaleString() +
          ' is separate from Lens REVENUE CASH $' +
          Number(k.totalCash || 0).toLocaleString() +
          '.'
      );
    }

    if (meta.cashHeadlineSource === 'lens_header_dom') {
      const expand = meta.lensExpandAllCash != null ? Number(meta.lensExpandAllCash) : sumRepsCash(d);
      if (expand != null && Number(k.totalCash) !== expand) {
        notes.push(
          'Hero cash uses Lens REVENUE CASH $' +
            Number(k.totalCash || 0).toLocaleString() +
            ' (CRM header). Expand-all / SS rows still sum to $' +
            Number(expand).toLocaleString() +
            ' until Master Expand-all republish.'
        );
      } else if (meta.cashHeadlineNote) {
        notes.push(String(meta.cashHeadlineNote));
      }
    }

    const el = ensureBanner();
    if (!notes.length) {
      el.style.display = 'none';
      el.textContent = '';
      return;
    }
    el.style.display = 'block';
    el.innerHTML =
      '<strong style="font-weight:800;">Data honesty</strong> — ' +
      notes
        .map(function (n) {
          return '<span style="margin-right:8px;">• ' + n + '</span>';
        })
        .join('');
  }

  function run() {
    fixBmHeader();
    paintKpiPlaceholders();
    paintBanner();
    neutralizeFalseMet(document);
  }

  function start() {
    run();
    // dashboard.js paints async from reps sum — keep re-asserting Lens headline cash
    let tries = 0;
    const iv = setInterval(function () {
      tries += 1;
      fixBmHeader();
      paintKpiPlaceholders();
      neutralizeFalseMet(document);
      paintBanner();
      if (tries >= 40) clearInterval(iv);
    }, 500);

    // Slow keep-alive: dashboard animations can overwrite #totalCash after the burst above
    setInterval(function () {
      paintLensHeadlineKpis();
    }, 2000);

    let applying = false;
    const mo = new MutationObserver(function (muts) {
      if (applying) return;
      let relevant = false;
      for (let i = 0; i < muts.length; i++) {
        const m = muts[i];
        if (m.addedNodes && m.addedNodes.length) {
          relevant = true;
          break;
        }
        const t = m.target;
        if (
          t &&
          t.id &&
          (t.id === 'totalCash' ||
            t.id === 'totalContracts' ||
            t.id === 'cashTarget' ||
            t.id === 'cashPct' ||
            t.id === 'contractsSub' ||
            t.id === 'contractsPct')
        ) {
          relevant = true;
          break;
        }
        if (t && t.parentElement) {
          const pid = t.parentElement.id;
          if (pid === 'totalCash' || pid === 'totalContracts') {
            relevant = true;
            break;
          }
        }
      }
      if (!relevant) return;
      applying = true;
      try {
        neutralizeFalseMet(document.getElementById('individualFullTable') || document);
        fixBmHeader();
        paintLensHeadlineKpis();
      } finally {
        applying = false;
      }
    });
    mo.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }

  window.DASHBOARD_INTEGRITY_GUARD = {
    run: run,
    fixBmHeader: fixBmHeader,
    paintLensHeadlineKpis: paintLensHeadlineKpis,
  };
})();
