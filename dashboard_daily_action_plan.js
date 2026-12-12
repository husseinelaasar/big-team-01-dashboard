/**
 * Daily Action Plan — Big Team 01
 * Cash BM uses OFFICIAL_PACING_CURVE (same as dashboard.src.js).
 * Class / Schedule / EC rates reuse MASTER_OPERATIONS_DATA (same as Class Consumption,
 * Fixed Teacher ops module, English Club hub) with live_crm ops as fallback.
 * Lens cash from live_crm reps.
 */
(function () {
  'use strict';

  var STYLE_ID = 'daily-action-plan-styles-v7';
  var exportCache = { callsRows: [], overviewRows: [], teamRows: {}, rep: '', ymd: '' };
  var TEAM_ORDER = ['EGSS01', 'EGSS05', 'EGSS10', 'EGSS13', 'EGSS30'];

  // Keep in sync with dashboard.src.js OFFICIAL_PACING_CURVE (Dec 2026 BM).
  var OFFICIAL_PACING_CURVE = {
    1: 6, 2: 10, 3: 13, 4: 14.5, 5: 16,
    6: 19, 7: 22, 8: 25, 9: 28, 10: 31,
    11: 32, 12: 33, 13: 36, 14: 39, 15: 42,
    16: 45, 17: 48, 18: 49, 19: 50, 20: 51,
    21: 54, 22: 56, 23: 59, 24: 62, 25: 63.5,
    26: 65, 27: 77, 28: 85, 29: 92, 30: 99,
    31: 107
  };

  // Shared Met/Below target for Class (≥8%) + Schedule fixing — see ops_rate_target.js.
  var OPS_RATE_TARGET = (typeof window !== 'undefined' && isFinite(Number(window.OPS_RATE_TARGET)))
    ? Number(window.OPS_RATE_TARGET)
    : 95;
  var CLASS_GTE8_TARGET = OPS_RATE_TARGET;
  var SCHEDULE_FIX_TARGET = OPS_RATE_TARGET;

  var DEFAULT_ASSUMPTIONS = {
    cashCloseRate: 0.31, // overwritten each day from BM unless user overrides
    scheduleFixRate: 0.40,
    ecBookRate: 0.45,
    m2CloseRate: 0.20
  };

  var state = {
    selectedRep: '',
    view: 'overview',
    assumptions: Object.assign({}, DEFAULT_ASSUMPTIONS),
    showAdvanced: false,
    bmRateUserOverride: false
  };

  function teamKeyOf(p) {
    var raw = String((p && (p.team || p.teamFull)) || '').trim();
    var t = raw.replace(/^ME-/i, '').toUpperCase();
    if (TEAM_ORDER.indexOf(t) >= 0) return t;
    var m = t.match(/EGSS\d+/);
    return m ? m[0] : (t || 'OTHER');
  }

  function teamTitle(tk) {
    var map = (typeof window !== 'undefined' && window.TL_MAPPING) ? window.TL_MAPPING : null;
    if (map && map[tk] && map[tk].fullName) return map[tk].fullName;
    return 'ME-' + tk;
  }

  function $(id) { return document.getElementById(id); }
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function normRep(n) { return String(n || '').trim().toLowerCase(); }
  function live() { return window.__LIVE_CRM_DATA__ || null; }
  function uncovered() {
    var u = window.__UNCOVERED_LEADS_DATA__;
    return (u && u.leads) ? u : null;
  }
  function fmtMoney(n) {
    if (n == null || !isFinite(Number(n))) return null;
    return '$' + Math.round(Number(n)).toLocaleString();
  }
  function fmtNum(n, d) {
    if (n == null || !isFinite(Number(n))) return null;
    return Number(n).toFixed(d == null ? 0 : d);
  }
  function parsePct(v) {
    if (v == null) return null;
    if (typeof v === 'number' && isFinite(v)) return v;
    var n = Number(String(v).replace('%', '').trim());
    return isFinite(n) ? n : null;
  }
  function chip(text, kind) {
    var cls = kind === 'ok' ? 'dap-chip ok' : kind === 'warn' ? 'dap-chip warn' : kind === 'bad' ? 'dap-chip bad' : 'dap-chip';
    return '<span class="' + cls + '">' + escapeHtml(text) + '</span>';
  }
  function isBadDate(v) {
    if (v == null || v === '' || v === '—') return true;
    var s = String(v);
    if (/^1970-01-01/.test(s) || s.indexOf('1970-01-01') === 0) return true;
    if (s === '0' || s === 'null') return true;
    var t = Date.parse(s);
    if (isFinite(t) && t < Date.parse('2000-01-01')) return true;
    return false;
  }
  function friendlyContact(v) {
    return isBadDate(v) ? 'Not contacted' : String(v);
  }
  /** CRM student/customer ID from Lens Student_Detail / SOP stu_id / uncovered StudentId — never phone. */
  function crmStudentId(raw) {
    if (raw == null || raw === '') return null;
    var s = String(raw).trim().replace(/\.0$/, '');
    if (!s || s === 'null' || s === 'undefined' || s === '—') return null;
    // Reject obvious phone-like values (keep numeric CRM student ids).
    if (/^01\d{8,}$/.test(s) || /^\+\d{10,}$/.test(s)) return null;
    if (!/^\d{5,12}$/.test(s)) return null;
    return s;
  }
  function pctLabel(frac) {
    return Math.round(Number(frac) * 100);
  }
  function officialBmPct(day) {
    var curve = (typeof window !== 'undefined' && window.OFFICIAL_PACING_CURVE) || OFFICIAL_PACING_CURVE;
    var d = Number(day);
    if (curve && isFinite(curve[d])) return Number(curve[d]);
    return null;
  }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = [
      '#tab-dailyplan{padding:14px 10px 48px;color:#e2e8f0 !important}',
      '#tab-dailyplan .dap-wrap{max-width:1120px;margin:0 auto;color:#e2e8f0 !important}',
      '#tab-dailyplan .dap-head{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:flex-end;margin-bottom:14px}',
      '#tab-dailyplan .dap-head h2{margin:0 0 4px;font-size:1.25rem;color:#f8fafc !important}',
      '#tab-dailyplan .dap-sub{margin:0;color:#94a3b8 !important;font-size:.82rem}',
      '#tab-dailyplan .dap-badge{display:inline-block;font-size:.65rem;font-weight:800;letter-spacing:.05em;color:#7dd3fc;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.3);padding:2px 8px;border-radius:999px;margin-bottom:6px}',
      '#tab-dailyplan .dap-controls{display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
      '#tab-dailyplan .dap-controls select{background:#0f172a;border:1px solid #334155;color:#e2e8f0;border-radius:8px;padding:7px 10px}',
      '#tab-dailyplan .dap-btn{cursor:pointer;border-radius:8px;padding:7px 12px;font-size:.8rem;font-weight:700;border:1px solid #475569;background:#1e293b;color:#e2e8f0}',
      '#tab-dailyplan .dap-card{background:#0b1220;border:1px solid #334155;border-radius:14px;padding:14px;margin-bottom:12px;color:#e2e8f0 !important}',
      '#tab-dailyplan .dap-card strong{color:#f8fafc !important}',
      '#tab-dailyplan .dap-chip{display:inline-block;font-size:.68rem;font-weight:700;padding:2px 7px;border-radius:999px;background:rgba(148,163,184,.2);color:#e2e8f0}',
      '#tab-dailyplan .dap-chip.ok{background:rgba(16,185,129,.2);color:#6ee7b7}',
      '#tab-dailyplan .dap-chip.warn{background:rgba(251,191,36,.2);color:#fcd34d}',
      '#tab-dailyplan .dap-chip.bad{background:rgba(244,63,94,.2);color:#fda4af}',
      '#tab-dailyplan .dap-table,#tab-dailyplan .dap-calls,#tab-dailyplan .dap-goals-table{width:100%;border-collapse:collapse;table-layout:auto;font-size:.78rem;color:#e2e8f0}',
      '#tab-dailyplan .dap-table th,#tab-dailyplan .dap-table td,#tab-dailyplan .dap-calls th,#tab-dailyplan .dap-calls td,#tab-dailyplan .dap-goals-table th,#tab-dailyplan .dap-goals-table td{padding:9px 8px;border-bottom:1px solid #1e293b;text-align:left;vertical-align:middle;color:#e2e8f0 !important;white-space:nowrap}',
      '#tab-dailyplan .dap-table th,#tab-dailyplan .dap-calls th,#tab-dailyplan .dap-goals-table th{color:#cbd5e1 !important;font-size:.68rem;text-transform:uppercase;letter-spacing:.03em;background:#0f172a}',
      '#tab-dailyplan .dap-calls td:nth-child(2),#tab-dailyplan .dap-calls th:nth-child(2){font-family:ui-monospace,Consolas,monospace;font-weight:800;color:#f8fafc !important;background:rgba(56,189,248,.08)}',
      '#tab-dailyplan .dap-calls td:nth-child(4){white-space:normal;max-width:280px}',
      '#tab-dailyplan .dap-num{font-family:ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums}',
      '#tab-dailyplan .dap-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}',
      '#tab-dailyplan .dap-adv{margin:8px 0 12px;border:1px dashed #475569;border-radius:10px;padding:8px 10px;color:#e2e8f0}',
      '#tab-dailyplan .dap-adv summary{cursor:pointer;color:#cbd5e1 !important;font-size:.78rem;font-weight:700}',
      '#tab-dailyplan .dap-adv .body{margin-top:8px;font-size:.78rem;color:#e2e8f0 !important;display:flex;flex-wrap:wrap;gap:10px;align-items:center}',
      '#tab-dailyplan .dap-adv label{display:inline-flex;align-items:center;gap:4px;color:#e2e8f0}',
      '#tab-dailyplan .dap-adv input{width:56px;background:#0f172a;border:1px solid #475569;color:#f8fafc;border-radius:6px;padding:4px 6px}',
      '#tab-dailyplan .dap-link{background:none;border:none;color:#38bdf8 !important;cursor:pointer;text-decoration:underline;font:inherit;padding:0}',
      '#tab-dailyplan .dap-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}',
      '#tab-dailyplan .dap-col-target,#tab-dailyplan th.dap-col-target,#tab-dailyplan td.dap-col-target{color:#fbbf24 !important}',
      '#tab-dailyplan th.dap-col-target{background:rgba(251,191,36,.10)}',
      '#tab-dailyplan .dap-col-ach,#tab-dailyplan th.dap-col-ach,#tab-dailyplan td.dap-col-ach{color:#6ee7b7 !important}',
      '#tab-dailyplan th.dap-col-ach{background:rgba(16,185,129,.10)}',
      '#tab-dailyplan .dap-legend{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:0 0 10px;font-size:.72rem;color:#94a3b8}',
      '#tab-dailyplan .dap-legend-item{display:inline-flex;align-items:center;gap:6px}',
      '#tab-dailyplan .dap-swatch{width:10px;height:10px;border-radius:2px;display:inline-block}',
      '#tab-dailyplan .dap-swatch.target{background:#fbbf24}',
      '#tab-dailyplan .dap-swatch.ach{background:#6ee7b7}',
      '#tab-dailyplan .dap-meta{display:block;font-size:.68rem;color:#94a3b8 !important;font-weight:500;margin-top:2px;white-space:normal;max-width:280px}',
      '#tab-dailyplan .dap-met{color:#6ee7b7 !important;font-weight:800}',
      '#tab-dailyplan .dap-below{color:#fda4af !important;font-weight:800}'
    ].join('');
    document.head.appendChild(s);
  }

  function dayInfo(L) {
    var m = (L && L.meta) || {};
    var k = (L && L.kpis) || {};
    var day = Number(k.dayOfMonth || m.dayOfMonth) || new Date().getDate();
    var dim = Number(k.daysInMonth || m.daysInMonth) || 31;
    var rem = Number(k.daysRemaining);
    if (!isFinite(rem)) rem = Math.max(0, dim - day);
    var bmPct = officialBmPct(day);
    if (bmPct == null) {
      var fallback = Number(k.expectedPctByToday);
      bmPct = isFinite(fallback) ? fallback : (day / dim) * 100;
    }
    return {
      day: day,
      dim: dim,
      remDays: rem,
      bmPct: bmPct,
      expectedPct: bmPct,
      monthLabel: m.monthLabel || 'MTD',
      avgTicket: Number(k.avgTicket) || null
    };
  }

  function findRow(list, name) {
    if (!Array.isArray(list)) return null;
    var n = normRep(name);
    for (var i = 0; i < list.length; i++) {
      if (normRep(list[i].name) === n) return list[i];
    }
    return null;
  }

  function ecSourceRow(name) {
    return opsSourceRow('englishClub', name);
  }

  /** Prefer MASTER_OPERATIONS_DATA (same as Class / Fixed Teacher / EC tabs), then live ops. */
  function opsSourceRow(kind, name) {
    var hub = window.MASTER_OPERATIONS_DATA && window.MASTER_OPERATIONS_DATA[kind];
    var fromHub = findRow(hub, name);
    if (fromHub) return { row: fromHub, source: 'hub' };
    var L = live();
    var fromLive = findRow(L && L.operations && L.operations[kind], name);
    if (fromLive) return { row: fromLive, source: 'live' };
    return { row: null, source: null };
  }

  function round1(n) {
    if (n == null || !isFinite(Number(n))) return null;
    return Math.round(Number(n) * 10) / 10;
  }

  /**
   * Same tier math as Operations Module 3 / Class Consumption tab
   * (c4_7+c8_11+c12_14+c15, c8_11+c12_14+c15, … over total).
   */
  function classTierFromRow(row) {
    if (!row) return null;
    var total = Number(row.total);
    if (!isFinite(total) || total <= 0) return null;
    var c0 = Number(row.c0) || 0;
    var c4 = Number(row.c4_7) || 0;
    var c8 = Number(row.c8_11) || 0;
    var c12 = Number(row.c12_14) || 0;
    var c15 = Number(row.c15) || 0;
    var gte4 = (c4 + c8 + c12 + c15) / total * 100;
    var gte8 = (c8 + c12 + c15) / total * 100;
    var gte12 = (c12 + c15) / total * 100;
    var gte15 = c15 / total * 100;
    var activeRate = (total - c0) / total * 100;
    return {
      total: total,
      c0: c0,
      activeRate: round1(activeRate),
      gte4: round1(gte4),
      gte8: round1(gte8),
      gte12: round1(gte12),
      gte15: round1(gte15),
      avg: row.avg_classes != null && isFinite(Number(row.avg_classes))
        ? Number(row.avg_classes)
        : (isFinite(Number(row.end_classes)) ? Number(row.end_classes) / total : null)
    };
  }

  /** M0/M1/M2 fix % from Fixed Teacher / ops unfixed rows. M3+ only when present. */
  function scheduleMetricsFromRow(row) {
    if (!row) return null;
    var m0Pct = parsePct(row.m0Pct);
    var m1Pct = parsePct(row.m1Pct);
    var m2Pct = parsePct(row.m2Pct);
    var m3Pct = parsePct(row.m3Pct != null ? row.m3Pct : row.m3PlusPct);
    var m0Tot = Number(row.m0Tot);
    var m0Fix = Number(row.m0Fix);
    var m1Tot = Number(row.m1Tot);
    var m1Fix = Number(row.m1Fix);
    var m2Tot = Number(row.m2Tot);
    var m2Fix = Number(row.m2Fix);
    var tot = 0;
    var fix = 0;
    var hasCohort = false;
    [[m0Tot, m0Fix], [m1Tot, m1Fix], [m2Tot, m2Fix]].forEach(function (pair) {
      if (isFinite(pair[0]) && pair[0] > 0) {
        hasCohort = true;
        tot += pair[0];
        fix += isFinite(pair[1]) ? pair[1] : 0;
      }
    });
    var overall = hasCohort && tot > 0
      ? (fix / tot) * 100
      : parsePct(row.pct);
    return {
      m0Pct: m0Pct,
      m1Pct: m1Pct,
      m2Pct: m2Pct,
      m3Pct: m3Pct,
      overall: overall == null ? null : round1(overall),
      valid: isFinite(Number(row.valid)) ? Number(row.valid) : null,
      fixed: isFinite(Number(row.fixed)) ? Number(row.fixed) : null,
      unfixed: isFinite(Number(row.unfixed)) ? Number(row.unfixed) : null
    };
  }

  function metBelowKind(achPct, targetPct) {
    if (achPct == null || targetPct == null || !isFinite(Number(achPct)) || !isFinite(Number(targetPct))) {
      return 'muted';
    }
    return Number(achPct) >= Number(targetPct) ? 'ok' : 'bad';
  }

  function statusKind(achPct, expectedPct, needMore) {
    if (needMore === 0) return 'ok';
    if (achPct == null && needMore == null) return 'muted';
    if (achPct != null && expectedPct != null) {
      if (achPct >= expectedPct) return 'ok';
      if (achPct >= expectedPct - 10) return 'warn';
      return 'bad';
    }
    if (needMore != null) return needMore > 0 ? 'bad' : 'ok';
    return 'muted';
  }

  function buildPlans(L) {
    var di = dayInfo(L);
    var ops = L.operations || {};
    var st = (L.kpis && L.kpis.serviceTargets) || {};
    // Schedule gap / Met use shared OPS_RATE_TARGET (95), not live fixedRate 80.
    var fixTargetPct = SCHEDULE_FIX_TARGET;
    var upgTargetPct = Number(st.upgrade);
    var a = state.assumptions;

    var leadsByRep = {};
    var uncov = uncovered();
    if (uncov) {
      uncov.leads.forEach(function (lead) {
        var rk = normRep(lead.Rep);
        if (!leadsByRep[rk]) leadsByRep[rk] = [];
        leadsByRep[rk].push(lead);
      });
    }
    var sopByRep = {};
    (ops.sopPendingDetails || []).forEach(function (row) {
      var rk = normRep(row.ss);
      if (!sopByRep[rk]) sopByRep[rk] = [];
      sopByRep[rk].push(row);
    });
    var ubsByRep = {};
    (L.upgradeBaseStudents || []).forEach(function (row) {
      var rk = normRep(row.Representative);
      if (!ubsByRep[rk]) ubsByRep[rk] = [];
      ubsByRep[rk].push(row);
    });

    function contactsFor(units, rate) {
      if (units == null || !isFinite(units) || units <= 0) return 0;
      if (!rate || rate <= 0) return null;
      return Math.ceil(units / rate);
    }

    return (L.reps || []).map(function (r) {
      var name = r.name;
      var rk = normRep(name);

      var cash = Number(r.cash);
      var target = Number(r.target);
      var hasCashTarget = isFinite(target) && target > 0;
      var hasCash = isFinite(cash);
      var cashAch = (hasCashTarget && hasCash) ? (cash / target) * 100 : null;
      var bmCash = (hasCashTarget && isFinite(di.bmPct)) ? Math.round(target * (di.bmPct / 100)) : null;
      var gapToBm = (bmCash != null && hasCash) ? Math.max(0, bmCash - cash) : null;
      var monthlyGap = (hasCashTarget && hasCash) ? Math.max(0, target - cash) : null;
      var dailyToMonth = (monthlyGap != null && di.remDays > 0) ? (monthlyGap / di.remDays) : null;
      // Same as Executive Overview: amount still needed to hit today's BM is the catch-up gap.
      var neededTodayBm = gapToBm;
      var cashDeals = (neededTodayBm != null && neededTodayBm > 0 && di.avgTicket && di.avgTicket > 0)
        ? Math.ceil(neededTodayBm / di.avgTicket)
        : ((dailyToMonth != null && di.avgTicket && di.avgTicket > 0) ? Math.ceil(dailyToMonth / di.avgTicket) : null);
      var cashContacts = contactsFor(cashDeals, a.cashCloseRate);

      var consPack = opsSourceRow('consumption', name);
      var cons = consPack.row;
      var classTiers = classTierFromRow(cons);
      var classSop = (sopByRep[rk] || []).filter(function (s) {
        var n = String(s.sopName || '').toLowerCase();
        return n.indexOf('class interruption') >= 0 || n.indexOf('absence') >= 0 || n.indexOf('round 4') >= 0;
      });

      var unfPack = opsSourceRow('unfixed', name);
      var unf = unfPack.row;
      var schedMx = scheduleMetricsFromRow(unf);
      var fixedPct = schedMx ? schedMx.overall : null;
      var fixedNeed = null;
      var unfValid = unf && isFinite(Number(unf.valid)) ? Number(unf.valid) : null;
      var unfFixed = unf && isFinite(Number(unf.fixed)) ? Number(unf.fixed) : null;
      if (unfValid != null && isFinite(fixTargetPct)) {
        var want = Math.ceil(unfValid * (fixTargetPct / 100));
        fixedNeed = Math.max(0, want - (unfFixed || 0));
      } else if (schedMx && schedMx.overall != null && isFinite(SCHEDULE_FIX_TARGET)) {
        // Cohort-only MASTER rows: gap vs shared OPS_RATE_TARGET on combined M0–M2 pool.
        var m0t = Number(unf.m0Tot) || 0;
        var m1t = Number(unf.m1Tot) || 0;
        var m2t = Number(unf.m2Tot) || 0;
        var m0f = Number(unf.m0Fix) || 0;
        var m1f = Number(unf.m1Fix) || 0;
        var m2f = Number(unf.m2Fix) || 0;
        var poolTot = m0t + m1t + m2t;
        if (poolTot > 0) {
          var wantCohort = Math.ceil(poolTot * (SCHEDULE_FIX_TARGET / 100));
          fixedNeed = Math.max(0, wantCohort - (m0f + m1f + m2f));
        }
      }
      var schedDaily = (fixedNeed != null && di.remDays > 0) ? Math.ceil(fixedNeed / di.remDays) : fixedNeed;
      var schedContacts = contactsFor(schedDaily, a.scheduleFixRate);
      var schedSop = (sopByRep[rk] || []).filter(function (s) {
        var n = String(s.sopName || '').toLowerCase();
        return n.indexOf('round 2') >= 0 || n.indexOf('first class') >= 0 || n.indexOf('trust') >= 0;
      });

      var ecPack = ecSourceRow(name);
      var ec = ecPack.row;
      var ecAtt = ec && isFinite(Number(ec.att)) ? Number(ec.att) : null;
      var ecGoal = ec && isFinite(Number(ec.goal)) ? Number(ec.goal) : null;
      var ecNeed = ec && isFinite(Number(ec.need)) ? Number(ec.need) : null;
      var ecBase = ec && isFinite(Number(ec.base)) ? Number(ec.base) : null;
      // Attended vs goal % (same goal/att fields as English Club hub).
      var ecAchVsGoal = (ecGoal != null && ecGoal > 0 && ecAtt != null)
        ? round1((ecAtt / ecGoal) * 100)
        : null;
      var ecDaily = (ecNeed != null && di.remDays > 0) ? Math.ceil(ecNeed / di.remDays) : ecNeed;
      var ecContacts = contactsFor(ecDaily, a.ecBookRate);
      var ecSop = (sopByRep[rk] || []).filter(function (s) {
        return String(s.sopName || '').toLowerCase().indexOf('english club') >= 0;
      });

      var upg = findRow(ops.upgrade, name);
      var upgradeBase = Number(r.upgradeBase) || (upg && Number(upg.upgradeBase)) || 0;
      var upgradeM2 = Number(r.upgradeM2) || (upg && Number(upg.upgradeM2)) || 0;
      var upgradeGoal = Number(r.upgradeGoal20);
      if (!isFinite(upgradeGoal) && upgradeBase > 0 && isFinite(upgTargetPct)) {
        upgradeGoal = Math.ceil(upgradeBase * (upgTargetPct / 100));
      }
      var upgradeNeed = (isFinite(upgradeGoal)) ? Math.max(0, upgradeGoal - upgradeM2) : null;
      var m2Daily = (upgradeNeed != null && di.remDays > 0) ? Math.ceil(upgradeNeed / di.remDays) : upgradeNeed;
      var m2Contacts = contactsFor(m2Daily, a.m2CloseRate);
      var m2Pool = (ubsByRep[rk] || []).filter(function (u) {
        return !u.UpgradeM2 || Number(u.UpgradeM2) === 0;
      });

      var cashPool = (leadsByRep[rk] || []).map(function (lead) {
        var lastM = Number(lead.LastMonthClasses) || 0;
        var thisM = Number(lead.ThisMonthClasses) || 0;
        var pts = Number(lead.CurrentPoints);
        var uncoveredPri = (!lead.LastConnectionTime || lead.IsCovered === false || lead.IsCovered === 0) ? 1 : 0;
        // StudentId from generate_uncovered_leads ← Lens Student_Detail col "student id"
        return {
          studentId: crmStudentId(lead.StudentId || lead.StudentID || lead.student_id),
          lastMonth: isFinite(lastM) ? lastM : null,
          thisMonth: isFinite(thisM) ? thisM : null,
          balance: isFinite(pts) ? pts : null,
          lastContact: lead.LastConnectionTime,
          tag: 'Cash',
          why: uncoveredPri ? 'Uncovered / high attendance' : 'High attendance history',
          score: (lastM + thisM) * 10 + uncoveredPri * 1000 - (isFinite(pts) ? Math.min(pts, 500) : 0)
        };
      }).filter(function (x) { return !!x.studentId; })
        .sort(function (x, y) { return y.score - x.score; });

      function mapSop(rows, tag) {
        // studentId from live_crm sopPendingDetails ← SOP 明细表 "stu_id 学员id"
        return rows.map(function (s) {
          return {
            studentId: crmStudentId(s.studentId || s.stu_id || s.StudentId),
            lastMonth: null,
            thisMonth: null,
            balance: null,
            lastContact: s.addTime || s.expireTime,
            tag: tag,
            why: String(s.sopName || tag),
            score: 1
          };
        }).filter(function (x) { return !!x.studentId; });
      }

      function take(arr, n) {
        if (!n || n <= 0) return [];
        return arr.slice(0, Math.min(n, arr.length));
      }

      var customers = []
        .concat(take(cashPool, cashContacts || 0))
        .concat(take(mapSop(classSop, 'Class'), Math.min(6, classSop.length)))
        .concat(take(mapSop(schedSop, 'Schedule'), schedContacts || 0))
        .concat(take(mapSop(ecSop, 'English Club'), ecContacts || 0))
        .concat(take(m2Pool.map(function (u) {
          return {
            studentId: crmStudentId(u.StudentID || u.StudentId || u.studentId),
            lastMonth: null,
            thisMonth: null,
            balance: null,
            lastContact: null,
            tag: 'M2',
            why: 'Upgrade base — first package in month−2',
            score: 1
          };
        }).filter(function (x) { return !!x.studentId; }), m2Contacts || 0))
        .map(function (c) {
          c.rep = name;
          return c;
        });

      return {
        name: name,
        team: r.team || r.teamFull || '',
        di: di,
        goals: {
          cash: {
            key: 'cash',
            title: 'Cash',
            unit: 'cash_bm',
            target: hasCashTarget ? target : null,
            done: hasCash ? cash : null,
            achPct: cashAch,
            bmPct: di.bmPct,
            bmCash: bmCash,
            gapToBm: gapToBm,
            neededTodayBm: neededTodayBm,
            monthlyGap: monthlyGap,
            perDay: dailyToMonth,
            todayCalls: cashContacts,
            status: statusKind(cashAch, di.bmPct, gapToBm),
            missing: !hasCashTarget ? 'no target' : (!hasCash ? 'no data' : null)
          },
          classAttend: {
            key: 'class',
            title: 'Class attendance',
            target: classTiers ? CLASS_GTE8_TARGET : null,
            done: classTiers ? classTiers.gte8 : null,
            achPct: classTiers ? classTiers.gte8 : null,
            needMore: classTiers
              ? Math.max(0, Math.ceil(classTiers.total * (CLASS_GTE8_TARGET / 100)) - (
                (Number(cons.c8_11) || 0) + (Number(cons.c12_14) || 0) + (Number(cons.c15) || 0)
              ))
              : (classSop.length || null),
            perDay: null,
            todayCalls: Math.min(6, classSop.length) || 0,
            unit: 'class_gte8',
            status: classTiers
              ? metBelowKind(classTiers.gte8, CLASS_GTE8_TARGET)
              : (classSop.length ? 'warn' : 'muted'),
            missing: classTiers ? null : 'no data',
            meta: classTiers
              ? ('≥4 ' + classTiers.gte4 + '% · ≥8 ' + classTiers.gte8 + '% · ≥12 ' + classTiers.gte12 +
                '% · ≥15 ' + classTiers.gte15 + '% · active ' + classTiers.activeRate + '% · target ' + CLASS_GTE8_TARGET + '%')
              : null,
            tiers: classTiers
          },
          schedule: {
            key: 'sched',
            title: 'Schedule fixing',
            target: SCHEDULE_FIX_TARGET,
            done: fixedPct,
            achPct: fixedPct,
            needMore: fixedNeed,
            perDay: schedDaily,
            todayCalls: schedContacts,
            unit: 'fix',
            status: metBelowKind(fixedPct, SCHEDULE_FIX_TARGET),
            missing: unf ? null : 'no data',
            meta: schedMx
              ? ('M0 ' + (schedMx.m0Pct == null ? 'no data' : schedMx.m0Pct + '%') +
                ' · M1 ' + (schedMx.m1Pct == null ? 'no data' : schedMx.m1Pct + '%') +
                ' · M2 ' + (schedMx.m2Pct == null ? 'no data' : schedMx.m2Pct + '%') +
                ' · M3+ ' + (schedMx.m3Pct == null ? 'no data' : schedMx.m3Pct + '%') +
                ' · target ' + SCHEDULE_FIX_TARGET + '%')
              : null,
            cohorts: schedMx
          },
          englishClub: {
            key: 'ec',
            title: 'English Club',
            target: ecGoal,
            done: ecAtt,
            achPct: ecAchVsGoal,
            needMore: ecNeed,
            perDay: ecDaily,
            todayCalls: ecContacts,
            unit: 'ec',
            status: ecNeed === 0
              ? 'ok'
              : (ecAchVsGoal != null
                ? metBelowKind(ecAchVsGoal, 100)
                : 'muted'),
            missing: ec ? null : 'no data',
            meta: ec
              ? ('Att ' + (ecAtt == null ? '—' : ecAtt) + ' / goal ' + (ecGoal == null ? '—' : ecGoal) +
                (ecBase == null ? '' : (' · Base ' + ecBase)) +
                (ec.book == null ? '' : (' · Booked ' + ec.book)))
              : null
          },
          m2: {
            key: 'm2',
            title: 'M2 Upgrade',
            target: isFinite(upgradeGoal) ? upgradeGoal : null,
            done: upgradeM2,
            achPct: upgradeBase > 0 ? (upgradeM2 / upgradeBase) * 100 : null,
            needMore: upgradeNeed,
            perDay: m2Daily,
            todayCalls: m2Contacts,
            unit: 'm2',
            status: statusKind(upgradeBase > 0 ? (upgradeM2 / upgradeBase) * 100 : null, upgTargetPct, upgradeNeed),
            missing: upgradeBase > 0 ? null : 'no data',
            meta: upgradeBase > 0 ? ('Base ' + upgradeBase) : null
          }
        },
        customers: customers
      };
    });
  }

  function statusLabel(st, unit) {
    var rateGoal = unit === 'class_gte8' || unit === 'fix' || unit === 'ec';
    if (rateGoal) {
      if (st === 'ok') return 'Met';
      if (st === 'bad') return 'Below';
      if (st === 'warn') return 'Close';
      return 'No data';
    }
    if (st === 'ok') return 'On track';
    if (st === 'warn') return 'Close';
    if (st === 'bad') return 'Behind';
    return 'No data';
  }

  function cellVal(v) {
    if (v == null || v === '') return '—';
    return String(v);
  }

  function goalsTable(goals, di) {
    function row(g) {
      var isCash = g.unit === 'cash_bm';
      var isRatePct = g.unit === 'class_gte8' || g.unit === 'fix';
      var bmAmt = isCash ? (g.bmCash != null ? Math.round(g.bmCash) : null) : null;
      var bmPct = isCash ? g.bmPct : null;
      var monthlyTarget = g.target;
      var done = g.done;
      var ach = g.achPct;
      var need = isCash ? g.gapToBm : g.needMore;
      var perDay = g.perDay;
      var monthlyRem = isCash ? g.monthlyGap : null;
      var doneDisp;
      if (done == null) doneDisp = null;
      else if (g.missing === 'no data') doneDisp = 'no data';
      else if (isCash || g.unit === 'money') doneDisp = Math.round(Number(done));
      else if (isRatePct) doneDisp = Number(done).toFixed(1) + '%';
      else doneDisp = Math.round(Number(done));
      var targetDisp;
      if (monthlyTarget == null) targetDisp = null;
      else if (isCash || g.unit === 'money') targetDisp = Math.round(Number(monthlyTarget));
      else if (isRatePct || g.unit === 'ec') targetDisp = Number(monthlyTarget).toFixed(g.unit === 'ec' ? 0 : 0) + (isRatePct ? '%' : '');
      else targetDisp = Math.round(Number(monthlyTarget));
      var achDisp = ach == null ? null : Number(ach).toFixed(1) + '%';
      var statusText = g.missing === 'no data' ? 'No data' : statusLabel(g.status, g.unit);
      var statusChip = g.missing === 'no data'
        ? chip('No data', '')
        : chip(statusText, g.status === 'ok' ? 'ok' : g.status === 'warn' ? 'warn' : g.status === 'bad' ? 'bad' : '');
      var titleCell = escapeHtml(g.title) +
        (g.meta ? '<span class="dap-meta">' + escapeHtml(g.meta) + '</span>' : '');
      return '<tr>' +
        '<td>' + titleCell + '</td>' +
        '<td>' + statusChip + '</td>' +
        '<td class="dap-num dap-col-target">' + escapeHtml(cellVal(bmAmt)) + '</td>' +
        '<td class="dap-num dap-col-target">' + escapeHtml(cellVal(bmPct == null ? null : Number(bmPct).toFixed(bmPct % 1 ? 1 : 0))) + '</td>' +
        '<td class="dap-num dap-col-target">' + escapeHtml(cellVal(targetDisp)) + '</td>' +
        '<td class="dap-num dap-col-ach">' + escapeHtml(cellVal(doneDisp)) + '</td>' +
        '<td class="dap-num dap-col-ach">' + escapeHtml(cellVal(achDisp)) + '</td>' +
        '<td class="dap-num dap-col-target">' + escapeHtml(cellVal(need == null ? null : Math.round(Number(need)))) + '</td>' +
        '<td class="dap-num dap-col-target">' + escapeHtml(cellVal(perDay == null ? null : Math.round(Number(perDay)))) + '</td>' +
        '<td class="dap-num dap-col-target">' + escapeHtml(cellVal(monthlyRem == null ? null : Math.round(Number(monthlyRem)))) + '</td>' +
        '<td class="dap-num">' + escapeHtml(cellVal(g.todayCalls)) + '</td>' +
        '</tr>';
    }
    var legend = '<div class="dap-legend" id="dapColorLegend">' +
      '<span class="dap-legend-item"><span class="dap-swatch target"></span> Target (BM amount, BM %, Monthly target, Need / gap, Per day, Monthly remaining)</span>' +
      '<span class="dap-legend-item"><span class="dap-swatch ach"></span> Achieved (Done, Ach %)</span>' +
      '</div>';
    return '<div class="dap-card"><div class="dap-toolbar">' +
      '<h3 style="margin:0;font-size:.95rem;color:#f8fafc;flex:1">Goal summary</h3>' +
      '<span class="dap-sub">Day ' + di.day + '/' + di.dim + ' · BM ' + fmtNum(di.bmPct, di.bmPct % 1 ? 1 : 0) + '%</span>' +
      '</div>' + legend +
      '<div class="dap-scroll"><table class="dap-goals-table" id="dapGoalsTable"><thead><tr>' +
      '<th>Goal</th><th>Status</th>' +
      '<th class="dap-col-target">BM amount</th><th class="dap-col-target">BM %</th><th class="dap-col-target">Monthly target</th>' +
      '<th class="dap-col-ach">Done</th><th class="dap-col-ach">Ach %</th>' +
      '<th class="dap-col-target">Need / gap</th><th class="dap-col-target">Per day</th><th class="dap-col-target">Monthly remaining</th>' +
      '<th>Today calls</th>' +
      '</tr></thead><tbody>' +
      row(goals.cash) + row(goals.classAttend) + row(goals.schedule) + row(goals.englishClub) + row(goals.m2) +
      '</tbody></table></div></div>';
  }

  function normalizeCallRows(rows, repName) {
    return (rows || []).filter(function (c) { return !!crmStudentId(c.studentId); }).map(function (c, idx) {
      return {
        Priority: idx + 1,
        'Customer ID': crmStudentId(c.studentId),
        Goal: c.tag || '',
        Reason: c.why || '',
        'Last contact': friendlyContact(c.lastContact),
        'Attended last month': c.lastMonth == null ? '' : c.lastMonth,
        'Attended this month': c.thisMonth == null ? '' : c.thisMonth,
        Balance: c.balance == null ? '' : c.balance,
        Rep: c.rep || repName || ''
      };
    });
  }

  /** Morning call list only: priority, customer id, reason — download, never send. */
  function morningListRows(rows, repName) {
    return normalizeCallRows(rows, repName).map(function (r) {
      return {
        'أولوية': r.Priority,
        'رقم العميل': r['Customer ID'],
        'السبب': r.Reason
      };
    });
  }

  function downloadMorningCsvForRep(repName, customers) {
    var stamp = ymdStamp();
    var rep = String(repName || 'rep').replace(/[^\w\-]+/g, '_');
    var rows = morningListRows(customers || [], repName);
    downloadCsv('DAP_Morning_' + rep + '_' + stamp + '.csv', rows);
  }

  function customersBlock(rows, repName) {
    var normalized = normalizeCallRows(rows, repName);
    exportCache.callsRows = normalized;
    exportCache.morningRows = morningListRows(rows, repName);
    exportCache.rep = repName || '';
    if (!normalized.length) {
      return '<div class="dap-card"><h3 style="margin:0 0 8px;font-size:.95rem;color:#f8fafc">Today\'s calls</h3>' +
        '<p class="dap-sub">No customers queued for today (gap closed or no matching pool).</p></div>';
    }
    var body = normalized.map(function (r) {
      return '<tr>' +
        '<td class="dap-num">' + escapeHtml(String(r.Priority)) + '</td>' +
        '<td class="dap-num">' + escapeHtml(String(r['Customer ID'])) + '</td>' +
        '<td>' + escapeHtml(String(r.Goal)) + '</td>' +
        '<td>' + escapeHtml(String(r.Reason)) + '</td>' +
        '<td>' + escapeHtml(String(r['Last contact'])) + '</td>' +
        '<td class="dap-num">' + escapeHtml(r['Attended last month'] === '' ? '—' : String(r['Attended last month'])) + '</td>' +
        '<td class="dap-num">' + escapeHtml(r['Attended this month'] === '' ? '—' : String(r['Attended this month'])) + '</td>' +
        '<td class="dap-num">' + escapeHtml(r.Balance === '' ? '—' : String(r.Balance)) + '</td>' +
        '<td>' + escapeHtml(String(r.Rep)) + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="dap-card"><div class="dap-toolbar">' +
      '<h3 style="margin:0;font-size:.95rem;color:#f8fafc;flex:1">Today\'s calls (' + normalized.length + ')</h3>' +
      '<button type="button" class="dap-btn" id="dapDlMorningCsv" title="أولوية + رقم العميل + السبب فقط">تحميل قائمة الصباح CSV</button>' +
      '<button type="button" class="dap-btn" id="dapDlCallsCsv">Download full CSV</button>' +
      '</div><p class="dap-sub" style="margin-bottom:8px">قائمة الصباح = أولوية، رقم العميل، السبب (تحميل فقط — بدون إرسال). Customer ID = Lens student id.</p>' +
      '<div class="dap-scroll"><table class="dap-calls" id="dapCallsTable"><thead><tr>' +
      '<th>Priority</th><th>Customer ID</th><th>Goal</th><th>Reason</th><th>Last contact</th><th>Attended last month</th><th>Attended this month</th><th>Balance</th><th>Rep</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div></div>';
  }

  function overviewExportRows(plans) {
    return plans.map(function (p) {
      var g = p.goals;
      return {
        Rep: p.name,
        Team: p.team || '',
        'Cash status': statusLabel(g.cash.status, g.cash.unit),
        'Cash today calls': g.cash.todayCalls == null ? '' : g.cash.todayCalls,
        'Cash BM amount': g.cash.bmCash == null ? '' : Math.round(g.cash.bmCash),
        'Cash achieved': g.cash.done == null ? '' : Math.round(g.cash.done),
        'Cash gap to BM': g.cash.gapToBm == null ? '' : Math.round(g.cash.gapToBm),
        'Cash monthly remaining': g.cash.monthlyGap == null ? '' : Math.round(g.cash.monthlyGap),
        'Class status': statusLabel(g.classAttend.status, g.classAttend.unit),
        'Class ≥8 %': g.classAttend.achPct == null ? 'no data' : g.classAttend.achPct,
        'Class today calls': g.classAttend.todayCalls == null ? '' : g.classAttend.todayCalls,
        'Schedule status': statusLabel(g.schedule.status, g.schedule.unit),
        'Schedule fix %': g.schedule.achPct == null ? 'no data' : g.schedule.achPct,
        'Schedule today calls': g.schedule.todayCalls == null ? '' : g.schedule.todayCalls,
        'EC status': statusLabel(g.englishClub.status, g.englishClub.unit),
        'EC att/goal %': g.englishClub.achPct == null ? 'no data' : g.englishClub.achPct,
        'EC today calls': g.englishClub.todayCalls == null ? '' : g.englishClub.todayCalls,
        'M2 status': statusLabel(g.m2.status, g.m2.unit),
        'M2 today calls': g.m2.todayCalls == null ? '' : g.m2.todayCalls
      };
    });
  }

  function overviewHeaders() {
    return '<tr>' +
      '<th>Rep</th><th>Team</th><th>Cash status</th><th>Cash today calls</th><th class="dap-col-target">Cash gap to BM</th>' +
      '<th>Class</th><th class="dap-col-ach">Class ≥8 %</th><th>Class calls</th>' +
      '<th>Schedule</th><th class="dap-col-ach">Fix %</th><th>Sched calls</th>' +
      '<th>EC</th><th class="dap-col-ach">EC att/goal %</th><th>EC calls</th>' +
      '<th>M2 status</th><th>M2 today calls</th>' +
      '</tr>';
  }

  function rateStatusHtml(goal) {
    if (goal.missing === 'no data' || goal.achPct == null) {
      return '<span class="dap-sub">no data</span>';
    }
    var label = statusLabel(goal.status, goal.unit);
    var cls = goal.status === 'ok' ? 'dap-met' : (goal.status === 'bad' ? 'dap-below' : '');
    return '<span class="' + cls + '">' + escapeHtml(label) + '</span>';
  }

  function ratePctHtml(goal) {
    if (goal.achPct == null) return '<span class="dap-sub">no data</span>';
    var cls = goal.status === 'ok' ? 'dap-met' : (goal.status === 'bad' ? 'dap-below' : 'dap-col-ach');
    return '<span class="' + cls + '">' + escapeHtml(Number(goal.achPct).toFixed(1) + '%') + '</span>';
  }

  function overviewRepRow(p) {
    var g = p.goals;
    function stCash(goal) { return escapeHtml(statusLabel(goal.status, goal.unit)); }
    function n(goal) { return escapeHtml(cellVal(goal.todayCalls)); }
    return '<tr>' +
      '<td><button type="button" class="dap-link" data-rep="' + escapeHtml(p.name) + '">' + escapeHtml(p.name) + '</button>' +
      ' <button type="button" class="dap-btn dap-dl-morning" data-morning-rep="' + escapeHtml(p.name) + '" style="padding:3px 8px;font-size:.65rem;margin-inline-start:4px" title="تحميل قائمة الصباح">CSV صباح</button></td>' +
      '<td>' + escapeHtml(teamKeyOf(p)) + '</td>' +
      '<td>' + stCash(g.cash) + '</td>' +
      '<td class="dap-num">' + n(g.cash) + '</td>' +
      '<td class="dap-num dap-col-target">' + escapeHtml(cellVal(g.cash.gapToBm == null ? null : Math.round(g.cash.gapToBm))) + '</td>' +
      '<td>' + rateStatusHtml(g.classAttend) + '</td>' +
      '<td class="dap-num">' + ratePctHtml(g.classAttend) + '</td>' +
      '<td class="dap-num">' + n(g.classAttend) + '</td>' +
      '<td>' + rateStatusHtml(g.schedule) + '</td>' +
      '<td class="dap-num">' + ratePctHtml(g.schedule) + '</td>' +
      '<td class="dap-num">' + n(g.schedule) + '</td>' +
      '<td>' + rateStatusHtml(g.englishClub) + '</td>' +
      '<td class="dap-num">' + ratePctHtml(g.englishClub) + '</td>' +
      '<td class="dap-num">' + n(g.englishClub) + '</td>' +
      '<td>' + stCash(g.m2) + '</td>' +
      '<td class="dap-num">' + n(g.m2) + '</td>' +
      '</tr>';
  }

  function sumCalls(plans, key) {
    return plans.reduce(function (s, p) {
      var v = p.goals[key] && p.goals[key].todayCalls;
      return s + (isFinite(Number(v)) ? Number(v) : 0);
    }, 0);
  }

  function weightedTeamRate(plans, goalKey, pick) {
    var num = 0;
    var den = 0;
    var any = false;
    plans.forEach(function (p) {
      var g = p.goals[goalKey];
      if (!g) return;
      var w = pick(g, p);
      if (!w || w.den <= 0 || w.num == null) return;
      any = true;
      num += w.num;
      den += w.den;
    });
    if (!any || den <= 0) return null;
    return round1((num / den) * 100);
  }

  function overviewSubtotalRow(tk, plans) {
    var gap = plans.reduce(function (s, p) {
      var v = p.goals.cash.gapToBm;
      return s + (isFinite(Number(v)) ? Number(v) : 0);
    }, 0);
    var classPct = weightedTeamRate(plans, 'classAttend', function (g) {
      var t = g.tiers;
      if (!t || !t.total) return null;
      var gte8n = (Number(t.gte8) / 100) * t.total;
      return { num: gte8n, den: t.total };
    });
    var sNum = 0, sDen = 0, sAny = false;
    plans.forEach(function (p) {
      var pack = opsSourceRow('unfixed', p.name);
      var row = pack.row;
      if (!row) return;
      var t = (Number(row.m0Tot) || 0) + (Number(row.m1Tot) || 0) + (Number(row.m2Tot) || 0);
      var f = (Number(row.m0Fix) || 0) + (Number(row.m1Fix) || 0) + (Number(row.m2Fix) || 0);
      if (t > 0) {
        sAny = true;
        sDen += t;
        sNum += f;
      } else if (isFinite(Number(row.valid)) && Number(row.valid) > 0) {
        sAny = true;
        sDen += Number(row.valid);
        sNum += Number(row.fixed) || 0;
      }
    });
    var schedPct = (sAny && sDen > 0) ? round1((sNum / sDen) * 100) : null;

    var ecNum = 0, ecDen = 0, ecAny = false;
    plans.forEach(function (p) {
      var g = p.goals.englishClub;
      if (!g || g.target == null || g.target <= 0 || g.done == null) return;
      ecAny = true;
      ecNum += Number(g.done);
      ecDen += Number(g.target);
    });
    var ecPct = (ecAny && ecDen > 0) ? round1((ecNum / ecDen) * 100) : null;

    function subRate(pct, target) {
      if (pct == null) return '<span class="dap-sub">no data</span>';
      var ok = pct >= target;
      return '<span class="' + (ok ? 'dap-met' : 'dap-below') + '">' + pct.toFixed(1) + '%</span>';
    }

    return '<tr style="font-weight:800;background:rgba(56,189,248,.08)">' +
      '<td>Team subtotal</td><td>' + escapeHtml(tk) + '</td>' +
      '<td>—</td>' +
      '<td class="dap-num">' + sumCalls(plans, 'cash') + '</td>' +
      '<td class="dap-num dap-col-target">' + Math.round(gap) + '</td>' +
      '<td>—</td><td class="dap-num">' + subRate(classPct, CLASS_GTE8_TARGET) + '</td>' +
      '<td class="dap-num">' + sumCalls(plans, 'classAttend') + '</td>' +
      '<td>—</td><td class="dap-num">' + subRate(schedPct, SCHEDULE_FIX_TARGET) + '</td>' +
      '<td class="dap-num">' + sumCalls(plans, 'schedule') + '</td>' +
      '<td>—</td><td class="dap-num">' + subRate(ecPct, 100) + '</td>' +
      '<td class="dap-num">' + sumCalls(plans, 'englishClub') + '</td>' +
      '<td>—</td><td class="dap-num">' + sumCalls(plans, 'm2') + '</td>' +
      '</tr>';
  }

  function overview(plans) {
    exportCache.overviewRows = overviewExportRows(plans);
    exportCache.teamRows = {};
    exportCache.plansByRep = {};
    plans.forEach(function (p) { exportCache.plansByRep[p.name] = p; });
    var byTeam = {};
    plans.forEach(function (p) {
      var tk = teamKeyOf(p);
      if (!byTeam[tk]) byTeam[tk] = [];
      byTeam[tk].push(p);
    });
    var order = TEAM_ORDER.slice();
    Object.keys(byTeam).forEach(function (tk) {
      if (order.indexOf(tk) < 0) order.push(tk);
    });

    var blocks = order.filter(function (tk) { return byTeam[tk] && byTeam[tk].length; }).map(function (tk) {
      var group = byTeam[tk];
      exportCache.teamRows[tk] = overviewExportRows(group);
      var body = group.map(overviewRepRow).join('') + overviewSubtotalRow(tk, group);
      return '<div class="dap-card dap-team-block" data-team="' + escapeHtml(tk) + '">' +
        '<div class="dap-toolbar">' +
        '<h3 style="margin:0;font-size:.95rem;color:#f8fafc;flex:1">' + escapeHtml(teamTitle(tk)) + ' <span class="dap-sub">(' + group.length + ' reps)</span></h3>' +
        '<button type="button" class="dap-btn dap-dl-team" data-team="' + escapeHtml(tk) + '">Download ' + escapeHtml(tk) + ' CSV</button>' +
        '</div><div class="dap-scroll"><table class="dap-table dap-overview-team"><thead>' + overviewHeaders() +
        '</thead><tbody>' + body + '</tbody></table></div></div>';
    }).join('');

    return '<div class="dap-toolbar" style="margin-bottom:12px">' +
      '<h3 style="margin:0;font-size:1rem;color:#f8fafc;flex:1">All reps by Small Team</h3>' +
      '<button type="button" class="dap-btn" id="dapDlOverviewCsv">Download all teams CSV</button>' +
      '</div>' + blocks;
  }

  function csvEscape(v) {
    var s = v == null ? '' : String(v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function rowsToCsv(rows) {
    if (!rows || !rows.length) return '';
    var headers = Object.keys(rows[0]);
    var lines = [headers.map(csvEscape).join(',')];
    rows.forEach(function (r) {
      lines.push(headers.map(function (h) { return csvEscape(r[h]); }).join(','));
    });
    return lines.join('\r\n');
  }

  function downloadCsv(filename, rows) {
    var csv = '\uFEFF' + rowsToCsv(rows);
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function ymdStamp() {
    var L = live();
    var y = (L && L.meta && L.meta.ymd) || '';
    if (y) return String(y).replace(/-/g, '');
    var d = new Date();
    return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  }

  function advancedBox(di) {
    var a = state.assumptions;
    // Always display whole-number percents (31 not 0.31). BM today follows curve unless user overrode.
    var bmShow = state.bmRateUserOverride
      ? pctLabel(a.cashCloseRate)
      : Math.round(Number(di.bmPct));
    var schedShow = pctLabel(a.scheduleFixRate);
    var ecShow = pctLabel(a.ecBookRate);
    var m2Show = pctLabel(a.m2CloseRate);
    return '<details class="dap-adv"' + (state.showAdvanced ? ' open' : '') + '>' +
      '<summary>Advanced — conversion assumptions (percent)</summary>' +
      '<div class="body">' +
      '<label>BM today <input id="dapACash" type="number" min="1" max="120" step="1" value="' + bmShow + '"> %</label>' +
      '<label>Schedule <input id="dapASched" type="number" min="1" max="100" step="1" value="' + schedShow + '"> %</label>' +
      '<label>English Club <input id="dapAEc" type="number" min="1" max="100" step="1" value="' + ecShow + '"> %</label>' +
      '<label>M2 <input id="dapAM2" type="number" min="1" max="100" step="1" value="' + m2Show + '"> %</label>' +
      '<button type="button" class="dap-btn" id="dapApplyAssumptions">Apply</button>' +
      '<span class="dap-sub">BM today defaults to official Day ' + di.day + ' BM (' + Math.round(Number(di.bmPct)) + '%).</span>' +
      '</div></details>';
  }

  function paint() {
    ensureStyles();
    var box = $('tab-dailyplan');
    if (!box) return;
    var L = live();
    if (!L) {
      box.innerHTML = '<div class="dap-wrap"><div class="dap-card">' + chip('Waiting for live_crm_data.js', 'warn') + '</div></div>';
      return;
    }
    var di = dayInfo(L);
    // Sync BM today rate from OFFICIAL_PACING_CURVE unless user overrode.
    if (!state.bmRateUserOverride && isFinite(di.bmPct)) {
      state.assumptions.cashCloseRate = Number(di.bmPct) / 100;
    }
    var plans = buildPlans(L);
    var opts = ['<option value="">All reps (18)</option>'].concat(plans.map(function (p) {
      return '<option value="' + escapeHtml(p.name) + '"' + (p.name === state.selectedRep ? ' selected' : '') + '>' + escapeHtml(p.name) + '</option>';
    }));

    var body;
    if (state.view === 'detail' && state.selectedRep) {
      var plan = null;
      for (var i = 0; i < plans.length; i++) if (plans[i].name === state.selectedRep) plan = plans[i];
      if (!plan) body = '<div class="dap-card">' + chip('Rep not found', 'warn') + '</div>';
      else {
        body = '<div class="dap-card" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
          '<div><strong style="color:#f8fafc">' + escapeHtml(plan.name) + '</strong> <span class="dap-sub">' + escapeHtml(plan.team) +
          ' · Day ' + di.day + '/' + di.dim + ' · BM ' + fmtNum(di.bmPct, di.bmPct % 1 ? 1 : 0) + '% · ' + di.remDays + ' days left</span></div>' +
          '<button type="button" class="dap-btn" id="dapBack">← All reps</button></div>' +
          goalsTable(plan.goals, di) +
          customersBlock(plan.customers, plan.name);
      }
    } else {
      body = overview(plans);
    }

    box.innerHTML = '<div class="dap-wrap">' +
      '<div class="dap-head"><div>' +
      '<div class="dap-badge">DAILY ACTION PLAN</div>' +
      '<h2>Today\'s checklist — Big Team 01 <span id="dapFreshnessBadge" class="fresh-badge" style="display:none"></span></h2>' +
      '<p class="dap-sub">' + escapeHtml(di.monthLabel) + ' · Official BM today ' + fmtNum(di.bmPct, di.bmPct % 1 ? 1 : 0) + '% (Day ' + di.day + ')</p>' +
      '</div><div class="dap-controls">' +
      '<select id="dapRepSelect">' + opts.join('') + '</select>' +
      '<button type="button" class="dap-btn" id="dapRefresh">Refresh</button>' +
      '</div></div>' +
      advancedBox(di) +
      body +
      '</div>';

    bind();
    try {
      if (typeof window.renderFreshnessBadges === 'function') window.renderFreshnessBadges();
    } catch (eFresh) { /* ignore */ }
  }

  function bind() {
    var sel = $('dapRepSelect');
    if (sel) sel.onchange = function () {
      state.selectedRep = sel.value;
      state.view = sel.value ? 'detail' : 'overview';
      paint();
    };
    var back = $('dapBack');
    if (back) back.onclick = function () {
      state.view = 'overview';
      state.selectedRep = '';
      paint();
    };
    var ref = $('dapRefresh');
    if (ref) ref.onclick = function () { paint(); };
    document.querySelectorAll('#tab-dailyplan [data-rep]').forEach(function (btn) {
      btn.onclick = function () {
        state.selectedRep = btn.getAttribute('data-rep') || '';
        state.view = 'detail';
        paint();
      };
    });
    var adv = document.querySelector('#tab-dailyplan details.dap-adv');
    if (adv) {
      adv.addEventListener('toggle', function () { state.showAdvanced = adv.open; });
    }
    var apply = $('dapApplyAssumptions');
    if (apply) apply.onclick = function () {
      function pctToRate(id, defFrac) {
        var el = $(id);
        var n = el ? Number(el.value) : pctLabel(defFrac);
        if (!isFinite(n) || n <= 0) return defFrac;
        // UI is percent (31). Reject accidental 0.31 typed as fraction by requiring > 1 for BM-scale.
        if (n > 0 && n <= 1) return n;
        return Math.min(120, n) / 100;
      }
      var bmEl = $('dapACash');
      var bmPctTyped = bmEl ? Number(bmEl.value) : null;
      state.assumptions.cashCloseRate = pctToRate('dapACash', state.assumptions.cashCloseRate);
      state.assumptions.scheduleFixRate = pctToRate('dapASched', DEFAULT_ASSUMPTIONS.scheduleFixRate);
      state.assumptions.ecBookRate = pctToRate('dapAEc', DEFAULT_ASSUMPTIONS.ecBookRate);
      state.assumptions.m2CloseRate = pctToRate('dapAM2', DEFAULT_ASSUMPTIONS.m2CloseRate);
      // Mark override if BM today differs from curve default for this day.
      var L = live();
      var di = dayInfo(L || {});
      state.bmRateUserOverride = !(isFinite(bmPctTyped) && Math.round(bmPctTyped) === Math.round(Number(di.bmPct)));
      paint();
    };
    var dlMorning = $('dapDlMorningCsv');
    if (dlMorning) dlMorning.onclick = function () {
      if (exportCache.morningRows && exportCache.morningRows.length) {
        var stamp = ymdStamp();
        var rep = String(exportCache.rep || 'rep').replace(/[^\w\-]+/g, '_');
        downloadCsv('DAP_Morning_' + rep + '_' + stamp + '.csv', exportCache.morningRows);
        return;
      }
      var plan = exportCache.plansByRep && exportCache.plansByRep[exportCache.rep];
      downloadMorningCsvForRep(exportCache.rep, plan && plan.customers);
    };
    var dlCalls = $('dapDlCallsCsv');
    if (dlCalls) dlCalls.onclick = function () {
      var stamp = ymdStamp();
      var rep = (exportCache.rep || 'rep').replace(/[^\w\-]+/g, '_');
      downloadCsv('DAP_Calls_' + rep + '_' + stamp + '.csv', exportCache.callsRows || []);
    };
    var dlOv = $('dapDlOverviewCsv');
    if (dlOv) dlOv.onclick = function () {
      downloadCsv('DAP_Overview_AllTeams_' + ymdStamp() + '.csv', exportCache.overviewRows || []);
    };
    document.querySelectorAll('#tab-dailyplan .dap-dl-team').forEach(function (btn) {
      btn.onclick = function () {
        var tk = btn.getAttribute('data-team') || 'team';
        var rows = (exportCache.teamRows && exportCache.teamRows[tk]) || [];
        downloadCsv('DAP_Overview_' + tk + '_' + ymdStamp() + '.csv', rows);
      };
    });
    document.querySelectorAll('#tab-dailyplan .dap-dl-morning').forEach(function (btn) {
      btn.onclick = function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        var name = btn.getAttribute('data-morning-rep') || '';
        var plan = exportCache.plansByRep && exportCache.plansByRep[name];
        downloadMorningCsvForRep(name, plan && plan.customers);
      };
    });
  }

  // Test helpers
  window.__dapExportCache = function () { return exportCache; };
  window.__dapRowsToCsv = rowsToCsv;
  window.__dapMorningListRows = morningListRows;

  function renderDailyActionPlan() {
    try { paint(); }
    catch (e) {
      var box = $('tab-dailyplan');
      if (box) box.innerHTML = '<div class="dap-wrap"><div class="dap-card">' + chip(String(e && e.message || e), 'bad') + '</div></div>';
      console.error('Daily Action Plan render error', e);
    }
  }

  window.renderDailyActionPlan = renderDailyActionPlan;
  window.__dapBuildPlans = function () {
    var L = live();
    return L ? buildPlans(L) : [];
  };
  window.__DAP_OFFICIAL_PACING_CURVE = OFFICIAL_PACING_CURVE;
})();
