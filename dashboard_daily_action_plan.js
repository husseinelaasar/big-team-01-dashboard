/**
 * Daily Action Plan — Big Team 01
 * Cash BM uses OFFICIAL_PACING_CURVE (same as dashboard.src.js).
 * EC from MASTER_OPERATIONS_DATA.englishClub. Lens cash from live_crm reps.
 */
(function () {
  'use strict';

  var STYLE_ID = 'daily-action-plan-styles-v6';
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
      '#tab-dailyplan .dap-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}'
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
    var hub = window.MASTER_OPERATIONS_DATA && window.MASTER_OPERATIONS_DATA.englishClub;
    var fromHub = findRow(hub, name);
    if (fromHub) return { row: fromHub, source: 'hub' };
    var L = live();
    var fromLive = findRow(L && L.operations && L.operations.englishClub, name);
    if (fromLive) return { row: fromLive, source: 'live' };
    return { row: null, source: null };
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
    var fixTargetPct = Number(st.fixedRate);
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

      var cons = findRow(ops.consumption, name);
      var classSop = (sopByRep[rk] || []).filter(function (s) {
        var n = String(s.sopName || '').toLowerCase();
        return n.indexOf('class interruption') >= 0 || n.indexOf('absence') >= 0 || n.indexOf('round 4') >= 0;
      });

      var unf = findRow(ops.unfixed, name);
      var fixedPct = unf ? parsePct(unf.pct) : null;
      var fixedNeed = null;
      if (unf && isFinite(fixTargetPct) && isFinite(Number(unf.valid))) {
        var want = Math.ceil(Number(unf.valid) * (fixTargetPct / 100));
        fixedNeed = Math.max(0, want - (Number(unf.fixed) || 0));
      }
      var schedDaily = (fixedNeed != null && di.remDays > 0) ? Math.ceil(fixedNeed / di.remDays) : fixedNeed;
      var schedContacts = contactsFor(schedDaily, a.scheduleFixRate);
      var schedSop = (sopByRep[rk] || []).filter(function (s) {
        var n = String(s.sopName || '').toLowerCase();
        return n.indexOf('round 2') >= 0 || n.indexOf('first class') >= 0 || n.indexOf('trust') >= 0;
      });

      var ecPack = ecSourceRow(name);
      var ec = ecPack.row;
      var ecAtt = ec ? Number(ec.att) : null;
      var ecGoal = ec && isFinite(Number(ec.goal)) ? Number(ec.goal) : null;
      var ecNeed = ec && isFinite(Number(ec.need)) ? Number(ec.need) : null;
      var ecBase = ec ? Number(ec.base) : null;
      var ecPct = ec ? parsePct(ec.pct) : null;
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
            target: null,
            done: cons ? Number(cons.avg_classes) : null,
            achPct: null,
            needMore: classSop.length || null,
            perDay: null,
            todayCalls: Math.min(6, classSop.length) || 0,
            unit: 'sop',
            status: classSop.length ? 'warn' : (cons ? 'ok' : 'muted'),
            missing: classSop.length ? null : (cons ? null : 'no data')
          },
          schedule: {
            key: 'sched',
            title: 'Schedule fixing',
            target: isFinite(fixTargetPct) ? fixTargetPct : null,
            done: fixedPct,
            achPct: fixedPct,
            needMore: fixedNeed,
            perDay: schedDaily,
            todayCalls: schedContacts,
            unit: 'fix',
            status: statusKind(fixedPct, fixTargetPct, fixedNeed),
            missing: unf ? null : 'no data'
          },
          englishClub: {
            key: 'ec',
            title: 'English Club',
            target: ecGoal,
            done: ecAtt,
            achPct: ecPct,
            needMore: ecNeed,
            perDay: ecDaily,
            todayCalls: ecContacts,
            unit: 'ec',
            status: statusKind(ecPct, 45, ecNeed),
            missing: ec ? null : 'no data',
            meta: ec ? ('Base ' + (ecBase == null ? '—' : ecBase) + ' · Booked ' + (ec.book == null ? '—' : ec.book)) : null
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

  function statusLabel(st) {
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
      var bmAmt = isCash ? (g.bmCash != null ? Math.round(g.bmCash) : null) : null;
      var bmPct = isCash ? g.bmPct : null;
      var monthlyTarget = isCash ? g.target : g.target;
      var done = g.done;
      var ach = g.achPct;
      var need = isCash ? g.gapToBm : g.needMore;
      var perDay = isCash ? g.perDay : g.perDay;
      var monthlyRem = isCash ? g.monthlyGap : null;
      var doneDisp = done == null ? '—' : (isCash || g.unit === 'money' ? Math.round(Number(done)) : (g.unit === 'fix' || g.unit === 'sop' ? Number(done).toFixed(1) : Math.round(Number(done))));
      var targetDisp = monthlyTarget == null ? '—' : (isCash || g.unit === 'money' ? Math.round(Number(monthlyTarget)) : (g.unit === 'fix' ? Number(monthlyTarget).toFixed(0) : Math.round(Number(monthlyTarget))));
      return '<tr>' +
        '<td>' + escapeHtml(g.title) + '</td>' +
        '<td>' + chip(statusLabel(g.status), g.status === 'ok' ? 'ok' : g.status === 'warn' ? 'warn' : g.status === 'bad' ? 'bad' : '') + '</td>' +
        '<td class="dap-num">' + escapeHtml(cellVal(bmAmt)) + '</td>' +
        '<td class="dap-num">' + escapeHtml(cellVal(bmPct == null ? null : Number(bmPct).toFixed(bmPct % 1 ? 1 : 0))) + '</td>' +
        '<td class="dap-num">' + escapeHtml(cellVal(targetDisp === '—' ? null : targetDisp)) + '</td>' +
        '<td class="dap-num">' + escapeHtml(cellVal(doneDisp === '—' ? null : doneDisp)) + '</td>' +
        '<td class="dap-num">' + escapeHtml(cellVal(ach == null ? null : Number(ach).toFixed(1))) + '</td>' +
        '<td class="dap-num">' + escapeHtml(cellVal(need == null ? null : (isCash ? Math.round(Number(need)) : Math.round(Number(need))))) + '</td>' +
        '<td class="dap-num">' + escapeHtml(cellVal(perDay == null ? null : (isCash ? Math.round(Number(perDay)) : Math.round(Number(perDay))))) + '</td>' +
        '<td class="dap-num">' + escapeHtml(cellVal(monthlyRem == null ? null : Math.round(Number(monthlyRem)))) + '</td>' +
        '<td class="dap-num">' + escapeHtml(cellVal(g.todayCalls)) + '</td>' +
        '</tr>';
    }
    return '<div class="dap-card"><div class="dap-toolbar">' +
      '<h3 style="margin:0;font-size:.95rem;color:#f8fafc;flex:1">Goal summary</h3>' +
      '<span class="dap-sub">Day ' + di.day + '/' + di.dim + ' · BM ' + fmtNum(di.bmPct, di.bmPct % 1 ? 1 : 0) + '%</span>' +
      '</div><div class="dap-scroll"><table class="dap-goals-table" id="dapGoalsTable"><thead><tr>' +
      '<th>Goal</th><th>Status</th><th>BM amount</th><th>BM %</th><th>Monthly target</th><th>Done</th><th>Ach %</th><th>Need / gap</th><th>Per day</th><th>Monthly remaining</th><th>Today calls</th>' +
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

  function customersBlock(rows, repName) {
    var normalized = normalizeCallRows(rows, repName);
    exportCache.callsRows = normalized;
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
      '<button type="button" class="dap-btn" id="dapDlCallsCsv">Download CSV</button>' +
      '</div><p class="dap-sub" style="margin-bottom:8px">One value per cell. Customer ID = Lens Student_Detail student id.</p>' +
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
        'Cash status': statusLabel(g.cash.status),
        'Cash today calls': g.cash.todayCalls == null ? '' : g.cash.todayCalls,
        'Cash BM amount': g.cash.bmCash == null ? '' : Math.round(g.cash.bmCash),
        'Cash achieved': g.cash.done == null ? '' : Math.round(g.cash.done),
        'Cash gap to BM': g.cash.gapToBm == null ? '' : Math.round(g.cash.gapToBm),
        'Cash monthly remaining': g.cash.monthlyGap == null ? '' : Math.round(g.cash.monthlyGap),
        'Class status': statusLabel(g.classAttend.status),
        'Class today calls': g.classAttend.todayCalls == null ? '' : g.classAttend.todayCalls,
        'Schedule status': statusLabel(g.schedule.status),
        'Schedule today calls': g.schedule.todayCalls == null ? '' : g.schedule.todayCalls,
        'EC status': statusLabel(g.englishClub.status),
        'EC today calls': g.englishClub.todayCalls == null ? '' : g.englishClub.todayCalls,
        'M2 status': statusLabel(g.m2.status),
        'M2 today calls': g.m2.todayCalls == null ? '' : g.m2.todayCalls
      };
    });
  }

  function overviewHeaders() {
    return '<tr>' +
      '<th>Rep</th><th>Team</th><th>Cash status</th><th>Cash today calls</th><th>Cash gap to BM</th>' +
      '<th>Class status</th><th>Class today calls</th><th>Schedule status</th><th>Schedule today calls</th>' +
      '<th>EC status</th><th>EC today calls</th><th>M2 status</th><th>M2 today calls</th>' +
      '</tr>';
  }

  function overviewRepRow(p) {
    var g = p.goals;
    function st(goal) { return escapeHtml(statusLabel(goal.status)); }
    function n(goal) { return escapeHtml(cellVal(goal.todayCalls)); }
    return '<tr>' +
      '<td><button type="button" class="dap-link" data-rep="' + escapeHtml(p.name) + '">' + escapeHtml(p.name) + '</button></td>' +
      '<td>' + escapeHtml(teamKeyOf(p)) + '</td>' +
      '<td>' + st(g.cash) + '</td>' +
      '<td class="dap-num">' + n(g.cash) + '</td>' +
      '<td class="dap-num">' + escapeHtml(cellVal(g.cash.gapToBm == null ? null : Math.round(g.cash.gapToBm))) + '</td>' +
      '<td>' + st(g.classAttend) + '</td>' +
      '<td class="dap-num">' + n(g.classAttend) + '</td>' +
      '<td>' + st(g.schedule) + '</td>' +
      '<td class="dap-num">' + n(g.schedule) + '</td>' +
      '<td>' + st(g.englishClub) + '</td>' +
      '<td class="dap-num">' + n(g.englishClub) + '</td>' +
      '<td>' + st(g.m2) + '</td>' +
      '<td class="dap-num">' + n(g.m2) + '</td>' +
      '</tr>';
  }

  function sumCalls(plans, key) {
    return plans.reduce(function (s, p) {
      var v = p.goals[key] && p.goals[key].todayCalls;
      return s + (isFinite(Number(v)) ? Number(v) : 0);
    }, 0);
  }

  function overviewSubtotalRow(tk, plans) {
    var gap = plans.reduce(function (s, p) {
      var v = p.goals.cash.gapToBm;
      return s + (isFinite(Number(v)) ? Number(v) : 0);
    }, 0);
    return '<tr style="font-weight:800;background:rgba(56,189,248,.08)">' +
      '<td>Team subtotal</td><td>' + escapeHtml(tk) + '</td>' +
      '<td>—</td>' +
      '<td class="dap-num">' + sumCalls(plans, 'cash') + '</td>' +
      '<td class="dap-num">' + Math.round(gap) + '</td>' +
      '<td>—</td><td class="dap-num">' + sumCalls(plans, 'classAttend') + '</td>' +
      '<td>—</td><td class="dap-num">' + sumCalls(plans, 'schedule') + '</td>' +
      '<td>—</td><td class="dap-num">' + sumCalls(plans, 'englishClub') + '</td>' +
      '<td>—</td><td class="dap-num">' + sumCalls(plans, 'm2') + '</td>' +
      '</tr>';
  }

  function overview(plans) {
    exportCache.overviewRows = overviewExportRows(plans);
    exportCache.teamRows = {};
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
      '<h2>Today\'s checklist — Big Team 01</h2>' +
      '<p class="dap-sub">' + escapeHtml(di.monthLabel) + ' · Official BM today ' + fmtNum(di.bmPct, di.bmPct % 1 ? 1 : 0) + '% (Day ' + di.day + ')</p>' +
      '</div><div class="dap-controls">' +
      '<select id="dapRepSelect">' + opts.join('') + '</select>' +
      '<button type="button" class="dap-btn" id="dapRefresh">Refresh</button>' +
      '</div></div>' +
      advancedBox(di) +
      body +
      '</div>';

    bind();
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
  }

  // Test helpers
  window.__dapExportCache = function () { return exportCache; };
  window.__dapRowsToCsv = rowsToCsv;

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
