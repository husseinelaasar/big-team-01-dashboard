/**
 * Daily Action Plan — Big Team 01
 * Cash BM uses OFFICIAL_PACING_CURVE (same as dashboard.src.js).
 * EC from MASTER_OPERATIONS_DATA.englishClub. Lens cash from live_crm reps.
 */
(function () {
  'use strict';

  var STYLE_ID = 'daily-action-plan-styles-v4';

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
    cashCloseRate: 0.15,
    scheduleFixRate: 0.40,
    ecBookRate: 0.45,
    m2CloseRate: 0.20
  };

  var state = {
    selectedRep: '',
    view: 'overview',
    assumptions: Object.assign({}, DEFAULT_ASSUMPTIONS),
    showAdvanced: false
  };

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
      '#tab-dailyplan .dap-goals{display:grid;grid-template-columns:1fr;gap:10px}',
      '@media(min-width:720px){#tab-dailyplan .dap-goals{grid-template-columns:1fr 1fr}}',
      '#tab-dailyplan .dap-goal{border:1px solid #475569;border-radius:12px;padding:14px 16px;background:#111827;color:#f1f5f9 !important}',
      '#tab-dailyplan .dap-goal h4{margin:0 0 10px;font-size:.95rem;font-weight:800;display:flex;justify-content:space-between;gap:8px;align-items:center;color:#f8fafc !important}',
      '#tab-dailyplan .dap-goal .line{font-size:.92rem;line-height:1.5;margin:0 0 6px;color:#e2e8f0 !important}',
      '#tab-dailyplan .dap-goal .today{margin-top:10px;font-weight:800;color:#fde68a !important}',
      '#tab-dailyplan .dap-goal .secondary{margin-top:6px;font-size:.78rem;color:#94a3b8 !important}',
      '#tab-dailyplan .dap-chip{display:inline-block;font-size:.68rem;font-weight:700;padding:2px 7px;border-radius:999px;background:rgba(148,163,184,.2);color:#e2e8f0}',
      '#tab-dailyplan .dap-chip.ok{background:rgba(16,185,129,.2);color:#6ee7b7}',
      '#tab-dailyplan .dap-chip.warn{background:rgba(251,191,36,.2);color:#fcd34d}',
      '#tab-dailyplan .dap-chip.bad{background:rgba(244,63,94,.2);color:#fda4af}',
      '#tab-dailyplan .dap-table,#tab-dailyplan .dap-calls{width:100%;border-collapse:collapse;table-layout:fixed;font-size:.78rem;color:#e2e8f0}',
      '#tab-dailyplan .dap-table th,#tab-dailyplan .dap-table td,#tab-dailyplan .dap-calls th,#tab-dailyplan .dap-calls td{padding:9px 8px;border-bottom:1px solid #1e293b;text-align:left;vertical-align:middle;color:#e2e8f0 !important}',
      '#tab-dailyplan .dap-table th,#tab-dailyplan .dap-calls th{color:#cbd5e1 !important;font-size:.68rem;text-transform:uppercase;letter-spacing:.03em;background:#0f172a}',
      '#tab-dailyplan .dap-calls td,#tab-dailyplan .dap-calls th{height:42px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '#tab-dailyplan .dap-calls th:nth-child(1),#tab-dailyplan .dap-calls td:nth-child(1){width:36px}',
      '#tab-dailyplan .dap-calls th:nth-child(2),#tab-dailyplan .dap-calls td:nth-child(2){width:130px;min-width:120px;font-family:ui-monospace,Consolas,monospace;font-weight:800;font-size:.85rem;color:#f8fafc !important;background:rgba(56,189,248,.08)}',
      '#tab-dailyplan .dap-calls th:nth-child(3),#tab-dailyplan .dap-calls td:nth-child(3){width:220px;white-space:normal}',
      '#tab-dailyplan .dap-calls th:nth-child(4),#tab-dailyplan .dap-calls td:nth-child(4){width:140px}',
      '#tab-dailyplan .dap-calls th:nth-child(5),#tab-dailyplan .dap-calls td:nth-child(5){width:130px}',
      '#tab-dailyplan .dap-calls th:nth-child(6),#tab-dailyplan .dap-calls td:nth-child(6){width:90px}',
      '#tab-dailyplan .dap-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px}',
      '#tab-dailyplan .dap-dot.ok{background:#34d399}.dap-dot.warn{background:#fbbf24}.dap-dot.bad{background:#fb7185}.dap-dot.muted{background:#64748b}',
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
        }).filter(function (x) { return !!x.studentId; }), m2Contacts || 0));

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

  function plainGoalCard(g, di) {
    var statusChip = g.status === 'ok' ? chip('On track', 'ok')
      : g.status === 'warn' ? chip('Close', 'warn')
        : g.status === 'bad' ? chip('Behind', 'bad')
          : chip('No data', 'warn');

    if (g.missing === 'no target') {
      return '<div class="dap-goal"><h4><span>' + escapeHtml(g.title) + '</span>' + statusChip + '</h4>' +
        '<p class="line">' + chip('no target') + '</p></div>';
    }
    if (g.missing === 'no data' && g.done == null && g.target == null && g.bmCash == null) {
      return '<div class="dap-goal"><h4><span>' + escapeHtml(g.title) + '</span>' + statusChip + '</h4>' +
        '<p class="line">' + chip('no data') + '</p></div>';
    }

    if (g.unit === 'cash_bm') {
      var bmLine = 'BM today (Day ' + di.day + '): ' + (fmtMoney(g.bmCash) || '—') +
        ' (' + fmtNum(g.bmPct, g.bmPct % 1 ? 1 : 0) + '% of monthly target).';
      var doneLine = 'Cash achieved: ' + (fmtMoney(g.done) || '—') +
        (g.achPct != null ? (' (' + fmtNum(g.achPct, 1) + '%)') : '') + '.';
      var gapLine = (g.gapToBm === 0)
        ? 'Gap to BM: on / above BM.'
        : ('Gap to BM: ' + (fmtMoney(g.gapToBm) || '—') + '. Needed today to hit BM: ' + (fmtMoney(g.neededTodayBm) || '—') + '.');
      var sec = 'Monthly target ' + (fmtMoney(g.target) || '—') +
        ' · remaining ' + (fmtMoney(g.monthlyGap) || '—') +
        (g.perDay != null ? (' · about ' + fmtMoney(g.perDay) + '/day over ' + di.remDays + ' days') : '');
      var today = (g.todayCalls != null) ? ('Today\'s calls for this goal: ' + g.todayCalls) : '';
      return '<div class="dap-goal"><h4><span>' + escapeHtml(g.title) + '</span>' + statusChip + '</h4>' +
        '<p class="line">' + escapeHtml(bmLine) + '</p>' +
        '<p class="line">' + escapeHtml(doneLine) + '</p>' +
        '<p class="line">' + escapeHtml(gapLine) + '</p>' +
        '<div class="secondary">' + escapeHtml(sec) + '</div>' +
        (today ? ('<div class="today">' + escapeHtml(today) + '</div>') : '') +
        '</div>';
    }

    if (g.unit === 'sop') {
      var sop1 = g.done != null
        ? ('Avg classes so far: ' + fmtNum(g.done, 1) + '.')
        : 'No class average in live data.';
      var sop2 = g.needMore
        ? ('You have ' + fmtNum(g.needMore, 0) + ' pending class / absence SOP tasks.')
        : 'No pending class SOP queue.';
      var sopToday = (g.todayCalls != null) ? ('Today\'s calls for this goal: ' + g.todayCalls) : '';
      return '<div class="dap-goal"><h4><span>' + escapeHtml(g.title) + '</span>' + statusChip + '</h4>' +
        '<p class="line">' + escapeHtml(sop1) + '</p><p class="line">' + escapeHtml(sop2) + '</p>' +
        (sopToday ? ('<div class="today">' + escapeHtml(sopToday) + '</div>') : '') +
        '</div>';
    }

    var targetTxt, doneTxt, needTxt, dayTxt;
    if (g.unit === 'fix') {
      targetTxt = g.target == null ? '—' : (fmtNum(g.target, 0) + '% fixed');
      doneTxt = g.done == null ? '—' : (fmtNum(g.done, 1) + '%');
      needTxt = g.needMore == null ? '—' : (fmtNum(g.needMore, 0) + ' students');
      dayTxt = g.perDay == null ? '—' : (fmtNum(g.perDay, 0) + ' / day');
    } else {
      targetTxt = g.target == null ? '—' : fmtNum(g.target, 0);
      doneTxt = g.done == null ? '—' : fmtNum(g.done, 0);
      needTxt = g.needMore == null ? '—' : fmtNum(g.needMore, 0);
      dayTxt = g.perDay == null ? '—' : fmtNum(g.perDay, 0);
    }

    var ach = g.achPct == null ? '' : (' (' + fmtNum(g.achPct, 1) + '%)');
    var line1 = 'Target ' + targetTxt + ', done ' + doneTxt + ach + '.';
    var line2 = (g.needMore === 0)
      ? 'You are done for this goal.'
      : ('You need ' + needTxt + ' more' + (g.perDay != null && g.needMore ? (', about ' + dayTxt + ' over ' + di.remDays + ' days left') : '') + '.');
    var today = (g.todayCalls != null) ? ('Today\'s calls for this goal: ' + g.todayCalls) : '';
    var meta = g.meta ? ('<div class="secondary">' + escapeHtml(g.meta) + '</div>') : '';

    return '<div class="dap-goal"><h4><span>' + escapeHtml(g.title) + '</span>' + statusChip + '</h4>' +
      '<p class="line">' + escapeHtml(line1) + '</p>' +
      '<p class="line">' + escapeHtml(line2) + '</p>' +
      (today ? ('<div class="today">' + escapeHtml(today) + '</div>') : '') +
      meta +
      '</div>';
  }

  function customersBlock(rows) {
    if (!rows.length) {
      return '<div class="dap-card"><h3 style="margin:0 0 8px;font-size:.95rem;color:#f8fafc">Today\'s calls</h3>' +
        '<p class="dap-sub">No customers queued for today (gap closed or no matching pool).</p></div>';
    }
    var withId = rows.filter(function (c) { return !!crmStudentId(c.studentId); });
    var body = withId.map(function (c, idx) {
      var sid = crmStudentId(c.studentId);
      var att = '—';
      if (c.lastMonth != null || c.thisMonth != null) {
        att = (c.lastMonth != null ? c.lastMonth : '—') + ' / ' + (c.thisMonth != null ? c.thisMonth : '—');
      }
      var bal = (c.balance == null) ? '—' : String(c.balance);
      return '<tr>' +
        '<td>' + (idx + 1) + '</td>' +
        '<td title="CRM student id">' + escapeHtml(sid) + '</td>' +
        '<td>' + escapeHtml(c.tag) + ': ' + escapeHtml(c.why || '') + '</td>' +
        '<td>' + escapeHtml(friendlyContact(c.lastContact)) + '</td>' +
        '<td>' + escapeHtml(att) + '</td>' +
        '<td>' + escapeHtml(bal) + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="dap-card"><h3 style="margin:0 0 8px;font-size:.95rem;color:#f8fafc">Today\'s calls (' + withId.length + ')</h3>' +
      '<p class="dap-sub" style="margin-bottom:8px">CRM Customer ID from Lens Student_Detail / SOP 明细表 stu_id (not phone).</p>' +
      '<div class="dap-scroll"><table class="dap-calls"><thead><tr>' +
      '<th>#</th><th>Customer ID</th><th>Goal / reason</th><th>Last contact</th><th>Attended (last / this)</th><th>Balance</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div></div>';
  }

  function overview(plans) {
    var rows = plans.map(function (p) {
      var g = p.goals;
      function cell(goal) {
        var dot = '<span class="dap-dot ' + goal.status + '"></span>';
        var today = goal.todayCalls != null ? goal.todayCalls : '—';
        return dot + today;
      }
      var cashSub = g.cash.gapToBm != null
        ? ((g.cash.gapToBm === 0 ? 'on BM' : ((fmtMoney(g.cash.gapToBm) || '') + ' to BM')))
        : '—';
      return '<tr>' +
        '<td><button type="button" class="dap-link" data-rep="' + escapeHtml(p.name) + '">' + escapeHtml(p.name) + '</button>' +
        '<div class="dap-sub">' + escapeHtml(p.team) + '</div></td>' +
        '<td>' + cell(g.cash) + '<div class="dap-sub">' + escapeHtml(cashSub) + '</div></td>' +
        '<td>' + cell(g.classAttend) + '</td>' +
        '<td>' + cell(g.schedule) + '</td>' +
        '<td>' + cell(g.englishClub) + '</td>' +
        '<td>' + cell(g.m2) + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="dap-card"><div class="dap-scroll"><table class="dap-table"><thead><tr>' +
      '<th>Rep</th><th>Cash (vs BM)</th><th>Class</th><th>Schedule</th><th>English Club</th><th>M2</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="dap-sub" style="margin-top:8px">Dot = on track / close / behind vs BM or goal. Number = suggested calls today.</p></div>';
  }

  function advancedBox() {
    var a = state.assumptions;
    return '<details class="dap-adv"' + (state.showAdvanced ? ' open' : '') + '>' +
      '<summary>Advanced — conversion assumptions (percent, not historical rates)</summary>' +
      '<div class="body">' +
      '<label>Cash close <input id="dapACash" type="number" min="1" max="100" step="1" value="' + pctLabel(a.cashCloseRate) + '"> %</label>' +
      '<label>Schedule <input id="dapASched" type="number" min="1" max="100" step="1" value="' + pctLabel(a.scheduleFixRate) + '"> %</label>' +
      '<label>English Club <input id="dapAEc" type="number" min="1" max="100" step="1" value="' + pctLabel(a.ecBookRate) + '"> %</label>' +
      '<label>M2 <input id="dapAM2" type="number" min="1" max="100" step="1" value="' + pctLabel(a.m2CloseRate) + '"> %</label>' +
      '<button type="button" class="dap-btn" id="dapApplyAssumptions">Apply</button>' +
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
    var plans = buildPlans(L);
    var di = dayInfo(L);
    var opts = ['<option value="">All reps (18)</option>'].concat(plans.map(function (p) {
      return '<option value="' + escapeHtml(p.name) + '"' + (p.name === state.selectedRep ? ' selected' : '') + '>' + escapeHtml(p.name) + '</option>';
    }));

    var body;
    if (state.view === 'detail' && state.selectedRep) {
      var plan = null;
      for (var i = 0; i < plans.length; i++) if (plans[i].name === state.selectedRep) plan = plans[i];
      if (!plan) body = '<div class="dap-card">' + chip('Rep not found', 'warn') + '</div>';
      else {
        var g = plan.goals;
        body = '<div class="dap-card" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
          '<div><strong style="color:#f8fafc">' + escapeHtml(plan.name) + '</strong> <span class="dap-sub">' + escapeHtml(plan.team) +
          ' · Day ' + di.day + '/' + di.dim + ' · BM ' + fmtNum(di.bmPct, di.bmPct % 1 ? 1 : 0) + '% · ' + di.remDays + ' days left</span></div>' +
          '<button type="button" class="dap-btn" id="dapBack">← All reps</button></div>' +
          '<div class="dap-goals">' +
          plainGoalCard(g.cash, di) +
          plainGoalCard(g.classAttend, di) +
          plainGoalCard(g.schedule, di) +
          plainGoalCard(g.englishClub, di) +
          plainGoalCard(g.m2, di) +
          '</div>' +
          customersBlock(plan.customers);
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
      advancedBox() +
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
        // Accept either percent (15) or legacy fraction (0.15)
        if (n > 0 && n <= 1) return n;
        return Math.min(100, n) / 100;
      }
      state.assumptions.cashCloseRate = pctToRate('dapACash', DEFAULT_ASSUMPTIONS.cashCloseRate);
      state.assumptions.scheduleFixRate = pctToRate('dapASched', DEFAULT_ASSUMPTIONS.scheduleFixRate);
      state.assumptions.ecBookRate = pctToRate('dapAEc', DEFAULT_ASSUMPTIONS.ecBookRate);
      state.assumptions.m2CloseRate = pctToRate('dapAM2', DEFAULT_ASSUMPTIONS.m2CloseRate);
      paint();
    };
  }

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
