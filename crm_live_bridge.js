/**
 * CRM live bridge — paints sync strip + calculator enrichment from CRM_LIVE_OVERLAY.
 * Does not touch Master Excel KPI objects inside dashboard.js.
 */
(function () {
  'use strict';

  function statusPayload() {
    return window.CRM_LIVE_STATUS || window.CRM_LIVE_OVERLAY || null;
  }

  function overlayPayload() {
    return window.CRM_LIVE_OVERLAY || null;
  }

  function formatTime(iso) {
    if (!iso) {
      return 'Overlay idle — team KPIs from Master publish (run refresh-site on Master to fill)';
    }
    try {
      return 'Updated: ' + new Date(iso).toLocaleString();
    } catch {
      return 'Updated: ' + iso;
    }
  }

  function paintSyncStrip() {
    const st = statusPayload();
    const item = document.getElementById('syncItemCrmApi');
    const timeEl = document.getElementById('timeCrmApi');
    const chk = document.getElementById('chkCrmApi');
    if (!item && !timeEl) return;

    const ok = !!(st && st.ok);
    const qb = (st && st.quickbi) || {};
    const lensOk = !!(qb.lens && qb.lens.ok);
    const secOk = !!(qb.secondary && qb.secondary.ok);
    const studentsOk = st && st.students ? Number(st.students.ok || 0) : 0;
    const studentsReq = st && st.students ? Number(st.students.requested || 0) : 0;

    if (chk) chk.checked = ok;
    if (timeEl) {
      const qbTxt = 'QB ' + (lensOk ? 'lens✓' : 'lens·') + '/' + (secOk ? '2nd✓' : '2nd·');
      const stuTxt = studentsReq ? 'students ' + studentsOk + '/' + studentsReq : 'students —';
      timeEl.textContent =
        formatTime(st && st.refreshedAt) +
        ' · ' +
        qbTxt +
        ' · ' +
        stuTxt +
        ' · KPIs: Master Excel';
    }
    if (item) {
      item.classList.toggle('crm-api-ok', ok);
      item.classList.toggle('crm-api-stale', !ok);
    }
  }

  function lookupLiveStudent(customerId) {
    const overlay = overlayPayload();
    if (!overlay || !overlay.students || !overlay.students.byId || !customerId) return null;
    const id = String(customerId).trim();
    return overlay.students.byId[id] || null;
  }

  function enrichCalculatorBadge(customerId) {
    const live = lookupLiveStudent(customerId);
    const el = document.getElementById('crmLiveStudentHint');
    if (!el) return live;
    if (!live) {
      el.textContent = '';
      el.style.display = 'none';
      return null;
    }
    const parts = [];
    if (live.base && live.base.lifeCycle) parts.push('LC: ' + live.base.lifeCycle);
    if (live.orders) {
      parts.push(live.orders.hasOrders ? 'orders: ' + live.orders.orderCount : 'orders: 0');
      if (live.orders.lastOrderMoney != null) parts.push('last $' + live.orders.lastOrderMoney);
    }
    if (live.assets) {
      parts.push(
        'assets en/dis/exp: ' +
          live.assets.enableCount +
          '/' +
          live.assets.disableCount +
          '/' +
          live.assets.expiredCount
      );
    }
    el.textContent = parts.join(' · ');
    el.style.display = parts.length ? 'inline-block' : 'none';
    return live;
  }

  window.CRM_LIVE_BRIDGE = {
    statusPayload: statusPayload,
    overlayPayload: overlayPayload,
    lookupLiveStudent: lookupLiveStudent,
    enrichCalculatorBadge: enrichCalculatorBadge,
    paintSyncStrip: paintSyncStrip,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', paintSyncStrip);
  } else {
    paintSyncStrip();
  }
})();
