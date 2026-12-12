/**
 * Compact "last updated" badges next to cash + ops surfaces.
 * Reads live_crm meta only — does not change KPI numbers.
 * Warn (amber) when age > 30 minutes.
 */
(function () {
  'use strict';

  var WARN_MIN = 30;
  var STYLE_ID = 'dashboard-freshness-badge-styles-v1';
  var timer = null;

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = [
      '.fresh-badge{display:inline-flex;align-items:center;gap:5px;margin-inline-start:8px;',
      'font-size:.68rem;font-weight:700;letter-spacing:.02em;padding:2px 8px;border-radius:999px;',
      'border:1px solid rgba(148,163,184,.35);background:rgba(148,163,184,.12);color:#cbd5e1;',
      'vertical-align:middle;white-space:nowrap}',
      '.fresh-badge.ok{border-color:rgba(16,185,129,.4);background:rgba(16,185,129,.12);color:#6ee7b7}',
      '.fresh-badge.warn{border-color:rgba(245,158,11,.55);background:rgba(245,158,11,.16);color:#fbbf24}',
      '.fresh-badge .dot{width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.9}',
      '#tab-dailyplan .fresh-badge{font-size:.7rem}'
    ].join('');
    document.head.appendChild(s);
  }

  function live() {
    return (typeof window !== 'undefined' && window.__LIVE_CRM_DATA__) || null;
  }

  /** Parse "YYYY-MM-DD HH:MM:SS" as Africa/Cairo (UTC+2), or ISO with zone. */
  function parseStamp(raw) {
    if (raw == null || raw === '') return null;
    var s = String(raw).trim();
    var t;
    if (/T/.test(s)) {
      t = Date.parse(s);
    } else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) {
      t = Date.parse(s.replace(' ', 'T') + '+02:00');
    } else {
      t = Date.parse(s);
    }
    return isFinite(t) ? t : null;
  }

  function ageMinutes(ms) {
    if (ms == null) return null;
    return (Date.now() - ms) / 60000;
  }

  function formatAgeAr(mins) {
    if (mins == null || !isFinite(mins)) return 'وقت التحديث غير معروف';
    if (mins < 0) mins = 0;
    var m = Math.floor(mins);
    if (m < 1) return 'الآن';
    if (m === 1) return 'قبل دقيقة';
    if (m === 2) return 'قبل دقيقتين';
    if (m < 11) return 'قبل ' + m + ' دقائق';
    if (m < 60) return 'قبل ' + m + ' دقيقة';
    var h = Math.floor(m / 60);
    var rem = m % 60;
    if (h === 1) return rem ? ('قبل ساعة و' + rem + ' د') : 'قبل ساعة';
    if (h === 2) return rem ? ('قبل ساعتين و' + rem + ' د') : 'قبل ساعتين';
    if (h < 24) return 'قبل ' + h + ' ساعات';
    var d = Math.floor(h / 24);
    if (d === 1) return 'قبل يوم';
    if (d === 2) return 'قبل يومين';
    return 'قبل ' + d + ' أيام';
  }

  function formatAgeEn(mins) {
    if (mins == null || !isFinite(mins)) return 'unknown';
    if (mins < 0) mins = 0;
    var m = Math.floor(mins);
    if (m < 1) return 'just now';
    if (m === 1) return '1 minute ago';
    if (m < 60) return m + ' minutes ago';
    var h = Math.floor(m / 60);
    if (h === 1) return '1 hour ago';
    if (h < 24) return h + ' hours ago';
    var d = Math.floor(h / 24);
    return d === 1 ? '1 day ago' : (d + ' days ago');
  }

  function pickCashStamp(meta) {
    meta = meta || {};
    var st = meta.sourceTimestamps || {};
    return meta.lensCashSyncedAt || st.lensExpandAll || st.lensExcel || meta.generatedAt || null;
  }

  function pickOpsStamp(meta) {
    meta = meta || {};
    var st = meta.sourceTimestamps || {};
    // Prefer overall publish for ops rows in live_crm; fall back to EC/SOP file stamps.
    return meta.generatedAt || st.englishClubExcel || st.sopExcel || null;
  }

  function ensureCashSlot() {
    var el = document.getElementById('cashFreshnessBadge');
    if (el) return el;
    var cashVal = document.getElementById('totalCash');
    var host = cashVal && cashVal.parentElement;
    if (!host) return null;
    el = document.createElement('span');
    el.id = 'cashFreshnessBadge';
    el.className = 'fresh-badge';
    el.style.display = 'none';
    var label = host.querySelector('.kpi-label') || host;
    label.appendChild(el);
    return el;
  }

  function paintSlot(idOrEl, labelAr, stampRaw, kind) {
    var el = typeof idOrEl === 'string' ? document.getElementById(idOrEl) : idOrEl;
    if (!el) return false;
    var ms = parseStamp(stampRaw);
    var mins = ageMinutes(ms);
    var warn = mins != null && mins > WARN_MIN;
    var text = labelAr + ' · ' + formatAgeAr(mins);
    var title = (kind || 'data') + ': ' + (stampRaw || '—') + ' (' + formatAgeEn(mins) + ')' +
      (warn ? ' — older than ' + WARN_MIN + ' min' : '');
    el.className = 'fresh-badge ' + (warn ? 'warn' : 'ok');
    el.title = title;
    el.innerHTML = '<span class="dot"></span>' + text;
    el.style.display = 'inline-flex';
    return true;
  }

  function renderFreshnessBadges() {
    ensureStyles();
    var L = live();
    var meta = (L && L.meta) || {};
    var cashStamp = pickCashStamp(meta);
    var opsStamp = pickOpsStamp(meta);
    paintSlot(ensureCashSlot() || 'cashFreshnessBadge', 'كاش', cashStamp, 'cash');
    paintSlot('opsFreshnessBadge', 'عمليات', opsStamp, 'ops');
    paintSlot('dapFreshnessBadge', 'بيانات', meta.generatedAt || cashStamp, 'dap');
    paintSlot('navFreshnessBadge', 'تحديث', meta.generatedAt || cashStamp, 'nav');
  }

  function startFreshnessBadgeTicker() {
    renderFreshnessBadges();
    if (timer) clearInterval(timer);
    timer = setInterval(renderFreshnessBadges, 60000);
  }

  window.formatDataAgeAr = formatAgeAr;
  window.parseLiveStampMs = parseStamp;
  window.renderFreshnessBadges = renderFreshnessBadges;
  window.startFreshnessBadgeTicker = startFreshnessBadgeTicker;
  window.__freshnessWarnMinutes = WARN_MIN;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startFreshnessBadgeTicker);
  } else {
    startFreshnessBadgeTicker();
  }
  // Re-run after deferred live_crm loads
  window.addEventListener('load', function () {
    setTimeout(renderFreshnessBadges, 400);
    setTimeout(renderFreshnessBadges, 2000);
  });
})();
