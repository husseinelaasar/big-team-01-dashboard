/**
 * Daily Action Plan — Big Team 01
 * Single-surface tab (#tab-dailyplan). Uses existing live_crm / uncovered /
 * upgradeBaseStudents targets & actuals only — never invents numbers.
 */
(function () {
  'use strict';

  var STYLE_ID = 'daily-action-plan-styles';
  var DEFAULT_ASSUMPTIONS = {
    cashCloseRate: 0.15, // contacts → cash deal
    classAttendRate: 0.35, // contacts → class attended
    scheduleFixRate: 0.40, // contacts → schedule fixed
    ecBookRate: 0.45, // contacts → EC booking/attend
    m2CloseRate: 0.20 // upgrade-base contacts → M2 close
  };
  var state = {
    selectedRep: '',
    assumptions: Object.assign({}, DEFAULT_ASSUMPTIONS),
    view: 'overview' // overview | detail
  };

  function $(id) { return document.getElementById(id); }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = [
      '#tab-dailyplan{padding:12px 8px 40px;color:var(--text-primary,#e2e8f0)}',
      '.dap-wrap{max-width:1280px;margin:0 auto}',
      '.dap-head{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:flex-start;margin-bottom:16px}',
      '.dap-head h2{margin:0 0 4px;font-size:1.35rem}',
      '.dap-sub{color:#94a3b8;font-size:.85rem;margin:0}',
      '.dap-badge{display:inline-block;font-size:.68rem;font-weight:800;letter-spacing:.04em;color:#38bdf8;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.35);padding:3px 8px;border-radius:6px;margin-bottom:6px}',
      '.dap-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center}',
      '.dap-controls select,.dap-controls input{background:#0f172a;border:1px solid #334155;color:#e2e8f0;border-radius:8px;padding:6px 10px;font-size:.82rem}',
      '.dap-btn{cursor:pointer;border-radius:8px;padding:7px 12px;font-size:.8rem;font-weight:700;border:1px solid #475569;background:#1e293b;color:#e2e8f0}',
      '.dap-btn.primary{background:linear-gradient(135deg,#0369a1,#0ea5e9);border-color:#38bdf8}',
      '.dap-assumptions{background:rgba(251,191,36,.08);border:1px solid rgba(251,191,36,.35);border-radius:10px;padding:10px 12px;margin-bottom:14px;font-size:.78rem;color:#fde68a}',
      '.dap-assumptions label{margin-right:10px;display:inline-flex;align-items:center;gap:4px}',
      '.dap-assumptions input{width:56px}',
      '.dap-table{width:100%;border-collapse:collapse;font-size:.78rem}',
      '.dap-table th,.dap-table td{border-bottom:1px solid #1e293b;padding:8px 6px;text-align:left;vertical-align:top}',
      '.dap-table th{color:#94a3b8;font-weight:700;font-size:.7rem;text-transform:uppercase}',
      '.dap-table tr:hover td{background:rgba(148,163,184,.06)}',
      '.dap-card{background:#0b1220;border:1px solid #1e293b;border-radius:12px;padding:12px;margin-bottom:12px}',
      '.dap-goals{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin:12px 0}',
      '.dap-goal{background:#0f172a;border:1px solid #243044;border-radius:10px;padding:10px}',
      '.dap-goal h4{margin:0 0 6px;font-size:.82rem;color:#7dd3fc}',
      '.dap-goal .muted{color:#94a3b8;font-size:.72rem}',
      '.dap-goal .big{font-size:1.05rem;font-weight:800;margin:4px 0}',
      '.dap-miss{color:#fbbf24}',
      '.dap-ok{color:#34d399}',
      '.dap-link{color:#38bdf8;cursor:pointer;text-decoration:underline;background:none;border:none;font:inherit;padding:0}',
      '.dap-cust{max-height:320px;overflow:auto}',
      '.dap-tag{display:inline-block;font-size:.65rem;font-weight:700;padding:2px 6px;border-radius:4px;margin-right:4px}',
      '.dap-tag.cash{background:rgba(16,185,129,.15);color:#34d399}',
      '.dap-tag.class{background:rgba(59,130,246,.15);color:#93c5fd}',
      '.dap-tag.sched{background:rgba(168,85,247,.15);color:#d8b4fe}',
      '.dap-tag.ec{background:rgba(244,114,182,.15);color:#f9a8d4}',
      '.dap-tag.m2{background:rgba(251,146,60,.15);color:#fdba74}'
    ].join('');
    document.head.appendChild(s);
  }

  function live() {
    return window.__LIVE_CRM_DATA__ || null;
  }

  function uncovered() {
    var u = window.__UNCOVERED_LEADS_DATA__;
    if (u && u.leads) return u;
    return null;
  }

  function fmtMoney(n) {
    if (n == null || !isFinite(Number(n))) return '—';
    return '$' + Math.round(Number(n)).toLocaleString();
  }

  function fmtNum(n, d) {
    if (n == null || !isFinite(Number(n))) return '—';
    return Number(n).toFixed(d == null ? 1 : d);
  }

  function fmtPct(n) {
    if (n == null || !isFinite(Number(n))) return '—';
    return fmtNum(n, 1) + '%';
  }

  function parsePct(v) {
    if (v == null) return null;
    if (typeof v === 'number' && isFinite(v)) return v;
    var m = String(v).replace('%', '').trim();
    var n = Number(m);
    return isFinite(n) ? n : null;
  }

  function normRep(name) {
    return String(name || '').trim().toLowerCase();
  }

  function metaDay(L) {
    var m = (L && L.meta) || {};
    var k = (L && L.kpis) || {};
    var day = Number(k.dayOfMonth || m.dayOfMonth) || new Date().getDate();
    var dim = Number(k.daysInMonth || m.daysInMonth) || 31;
    var rem = Number(k.daysRemaining);
    if (!isFinite(rem)) rem = Math.max(0, dim - day);
    var expectedPct = Number(k.expectedPctByToday);
    if (!isFinite(expectedPct)) expectedPct = (day / dim) * 100;
    return { day: day, dim: dim, remDays: rem, expectedPct: expectedPct, monthLabel: m.monthLabel || 'MTD' };
  }

  function workingDaysNote() {
    return 'Remaining calendar days (working-day calendar: no data — using calendar days)';
  }

  function findOpRow(list, repName) {
    if (!Array.isArray(list)) return null;
    var n = normRep(repName);
    for (var i = 0; i < list.length; i++) {
      if (normRep(list[i].name) === n) return list[i];
    }
    return null;
  }

  function buildRepPlans(L) {
    var reps = (L && L.reps) || [];
    var ops = (L && L.operations) || {};
    var kpis = (L && L.kpis) || {};
    var dayInfo = metaDay(L);
    var avgTicket = Number(kpis.avgTicket) || null;
    var st = kpis.serviceTargets || {};
    var ecTargetPct = Number(st.englishClub);
    var fixTargetPct = Number(st.fixedRate);
    var upgTargetPct = Number(st.upgrade);
    var ccTarget = Number(st.classConsumptionGCC); // honest: site has GCC/KSA; no per-rep market — show as service target

    var uncov = uncovered();
    var leadsByRep = {};
    if (uncov && Array.isArray(uncov.leads)) {
      uncov.leads.forEach(function (lead) {
        var rk = normRep(lead.Rep);
        if (!leadsByRep[rk]) leadsByRep[rk] = [];
        leadsByRep[rk].push(lead);
      });
    }

    var ubsByRep = {};
    (L.upgradeBaseStudents || []).forEach(function (row) {
      var rk = normRep(row.Representative);
      if (!ubsByRep[rk]) ubsByRep[rk] = [];
      ubsByRep[rk].push(row);
    });

    var sopByRep = {};
    (ops.sopPendingDetails || []).forEach(function (row) {
      var rk = normRep(row.ss);
      if (!sopByRep[rk]) sopByRep[rk] = [];
      sopByRep[rk].push(row);
    });

    return reps.map(function (r) {
      var name = r.name;
      var rk = normRep(name);
      var cash = Number(r.cash) || 0;
      var target = Number(r.target) || 0;
      var ach = target > 0 ? (cash / target) * 100 : null;
      var gap = Math.max(0, target - cash);
      var dailyCash = dayInfo.remDays > 0 ? gap / dayInfo.remDays : null;
      var paceGapPct = ach != null ? ach - dayInfo.expectedPct : null;

      var ec = findOpRow(ops.englishClub, name);
      var cons = findOpRow(ops.consumption, name);
      var unf = findOpRow(ops.unfixed, name);
      var upg = findOpRow(ops.upgrade, name);

      var upgradeBase = Number(r.upgradeBase) || (upg && Number(upg.upgradeBase)) || 0;
      var upgradeM2 = Number(r.upgradeM2) || (upg && Number(upg.upgradeM2)) || 0;
      var upgradeGoal = Number(r.upgradeGoal20);
      if (!isFinite(upgradeGoal) && upgradeBase > 0 && isFinite(upgTargetPct)) {
        upgradeGoal = Math.ceil(upgradeBase * (upgTargetPct / 100));
      }
      var upgradeNeed = (upgradeGoal != null && isFinite(upgradeGoal))
        ? Math.max(0, upgradeGoal - upgradeM2)
        : null;

      var ecGoal = ec && Number(ec.goal);
      var ecNeed = ec && Number(ec.need);
      var ecAtt = ec && Number(ec.att);
      var ecBase = ec && Number(ec.base);
      var ecPct = ec ? parsePct(ec.pct) : null;

      var fixedPct = unf ? parsePct(unf.pct) : null;
      var unfixedCnt = unf ? Number(unf.unfixed) : null;
      var validCnt = unf ? Number(unf.valid) : null;
      var fixedNeed = null;
      if (validCnt != null && isFinite(fixTargetPct) && isFinite(fixedPct)) {
        var wantFixed = Math.ceil(validCnt * (fixTargetPct / 100));
        var haveFixed = unf ? Number(unf.fixed) : null;
        if (haveFixed != null) fixedNeed = Math.max(0, wantFixed - haveFixed);
      }

      // Class attendance: site service target exists; per-rep "current" is aggregate buckets only
      var classActual = cons ? Number(cons.avg_classes) : null;
      var classTarget = isFinite(ccTarget) ? ccTarget : null; // % service target — not a headcount
      var classNeedDaily = null; // no honest headcount daily without per-student attendance target

      var a = state.assumptions;
      function contactsFor(requiredUnits, rate) {
        if (requiredUnits == null || !isFinite(requiredUnits) || requiredUnits <= 0) return 0;
        if (!rate || rate <= 0) return null;
        return Math.ceil(requiredUnits / rate);
      }

      var cashDealsDaily = null;
      if (dailyCash != null && avgTicket && avgTicket > 0) {
        cashDealsDaily = Math.ceil(dailyCash / avgTicket);
      }
      var cashContacts = contactsFor(cashDealsDaily, a.cashCloseRate);
      var schedContacts = contactsFor(fixedNeed != null && dayInfo.remDays > 0 ? Math.ceil(fixedNeed / dayInfo.remDays) : fixedNeed, a.scheduleFixRate);
      var ecDailyNeed = null;
      if (ecNeed != null && dayInfo.remDays > 0) ecDailyNeed = Math.ceil(ecNeed / dayInfo.remDays);
      else if (ecNeed != null) ecDailyNeed = ecNeed;
      var ecContacts = contactsFor(ecDailyNeed, a.ecBookRate);
      var m2Daily = null;
      if (upgradeNeed != null && dayInfo.remDays > 0) m2Daily = Math.ceil(upgradeNeed / dayInfo.remDays);
      else if (upgradeNeed != null) m2Daily = upgradeNeed;
      var m2Contacts = contactsFor(m2Daily, a.m2CloseRate);

      // Customer pools
      var repLeads = (leadsByRep[rk] || []).slice();
      // Cash: high attendance last+this month, LOW CurrentPoints, priority uncovered/not reached
      var cashPool = repLeads
        .map(function (L) {
          var lastM = Number(L.LastMonthClasses) || 0;
          var thisM = Number(L.ThisMonthClasses) || 0;
          var pts = Number(L.CurrentPoints);
          var uncoveredPri = (L.IsCovered === false || L.IsCovered === 0 || !L.LastConnectionTime) ? 1 : 0;
          return {
            studentId: L.StudentId,
            lastMonth: lastM,
            thisMonth: thisM,
            remainingBalance: isFinite(pts) ? pts : null,
            remainingBalanceLabel: 'CurrentPoints (Lens points — RemainingClasses field: no data)',
            lastContact: L.LastConnectionTime || '—',
            score: (lastM + thisM) * 10 + uncoveredPri * 1000 - (isFinite(pts) ? pts : 0),
            goal: 'cash',
            priority: uncoveredPri ? 'Uncovered / not reached' : 'Covered'
          };
        })
        .sort(function (a, b) { return b.score - a.score; });

      var classPool = (sopByRep[rk] || [])
        .filter(function (s) {
          var n = String(s.sopName || '').toLowerCase();
          return n.indexOf('class interruption') >= 0 || n.indexOf('absence') >= 0 || n.indexOf('round 4') >= 0;
        })
        .map(function (s) {
          return {
            studentId: s.studentId,
            lastMonth: null,
            thisMonth: null,
            remainingBalance: null,
            remainingBalanceLabel: 'no data',
            lastContact: s.addTime || '—',
            goal: 'class',
            priority: String(s.sopName || 'Class attendance'),
            score: 1
          };
        });

      var schedPool = (sopByRep[rk] || [])
        .filter(function (s) {
          var n = String(s.sopName || '').toLowerCase();
          return n.indexOf('round 2') >= 0 || n.indexOf('first class') >= 0 || n.indexOf('trust') >= 0;
        })
        .map(function (s) {
          return {
            studentId: s.studentId,
            lastMonth: null,
            thisMonth: null,
            remainingBalance: null,
            remainingBalanceLabel: 'no data',
            lastContact: s.addTime || '—',
            goal: 'sched',
            priority: String(s.sopName || 'Schedule fixing'),
            score: 1
          };
        });

      // Fallback schedule pool from unfixed count message when no SOP rows
      var ecPool = (sopByRep[rk] || [])
        .filter(function (s) {
          return String(s.sopName || '').toLowerCase().indexOf('english club') >= 0;
        })
        .map(function (s) {
          return {
            studentId: s.studentId,
            lastMonth: null,
            thisMonth: null,
            remainingBalance: null,
            remainingBalanceLabel: 'no data',
            lastContact: s.addTime || '—',
            goal: 'ec',
            priority: 'English Club Booking',
            score: 1
          };
        });

      var m2Pool = (ubsByRep[rk] || [])
        .filter(function (u) { return !u.UpgradeM2 || Number(u.UpgradeM2) === 0; })
        .map(function (u) {
          return {
            studentId: u.StudentID,
            lastMonth: null,
            thisMonth: null,
            remainingBalance: null,
            remainingBalanceLabel: 'no data',
            lastContact: u.FirstPurchaseDay != null ? ('First purchase day ' + u.FirstPurchaseDay) : '—',
            goal: 'm2',
            priority: 'M2 base (first package in month−2 rule source)',
            score: 1,
            firstPurchaseDay: u.FirstPurchaseDay
          };
        });

      function take(pool, n) {
        if (n == null || n <= 0) return [];
        return pool.slice(0, Math.min(n, pool.length));
      }

      // Class: no honest daily headcount from live_crm — surface SOP interruption/absence queue (capped) with "no conversion math" note
      var classContactsShow = classPool.length ? Math.min(8, classPool.length) : 0;

      var customers = []
        .concat(take(cashPool, cashContacts || 0).map(function (c) { c.goalTag = 'Cash'; return c; }))
        .concat(take(classPool, classContactsShow).map(function (c) { c.goalTag = 'Class'; return c; }))
        .concat(take(schedPool, schedContacts || 0).map(function (c) { c.goalTag = 'Schedule'; return c; }))
        .concat(take(ecPool, ecContacts || 0).map(function (c) { c.goalTag = 'English Club'; return c; }))
        .concat(take(m2Pool, m2Contacts || 0).map(function (c) { c.goalTag = 'M2 Upgrade'; return c; }));

      return {
        name: name,
        team: r.team || r.teamFull || '',
        dayInfo: dayInfo,
        avgTicket: avgTicket,
        goals: {
          cash: {
            label: 'Cash target',
            target: target > 0 ? target : null,
            current: cash,
            achPct: ach,
            expectedPct: dayInfo.expectedPct,
            paceGapPct: paceGapPct,
            dailyNeeded: dailyCash,
            unit: 'USD',
            contactsToday: cashContacts,
            dealsToday: cashDealsDaily,
            missing: target > 0 ? null : 'no target'
          },
          classAttend: {
            label: 'Class attendance',
            target: classTarget,
            current: classActual,
            achPct: null,
            expectedPct: dayInfo.expectedPct,
            dailyNeeded: classNeedDaily,
            unit: 'avg classes / service %',
            contactsToday: null,
            missing: classTarget == null
              ? 'no target'
              : (classActual == null
                ? 'no data'
                : 'Per-rep class headcount target/gap not in live_crm (aggregate buckets only); serviceTargets.classConsumptionGCC=' + classTarget),
            note: cons
              ? ('Buckets c0=' + cons.c0 + ' c1_3=' + cons.c1_3 + ' c4_7=' + cons.c4_7 + ' (students)')
              : 'operations.consumption: no data for this rep'
          },
          schedule: {
            label: 'Schedule fixing (تثبيت الجدول)',
            target: isFinite(fixTargetPct) ? fixTargetPct : null,
            current: fixedPct,
            achPct: fixedPct,
            expectedPct: dayInfo.expectedPct,
            dailyNeeded: (fixedNeed != null && dayInfo.remDays > 0) ? (fixedNeed / dayInfo.remDays) : fixedNeed,
            unit: '% fixed / students to fix',
            contactsToday: schedContacts,
            gapStudents: fixedNeed,
            unfixed: unfixedCnt,
            missing: unf ? null : 'operations.unfixed: no data'
          },
          englishClub: {
            label: 'English Club',
            target: isFinite(ecTargetPct) ? ecTargetPct : (ecGoal || null),
            current: ecAtt,
            achPct: ecPct,
            expectedPct: dayInfo.expectedPct,
            dailyNeeded: ecDailyNeed,
            unit: 'students / %',
            contactsToday: ecContacts,
            need: ecNeed,
            base: ecBase,
            missing: ec ? null : 'operations.englishClub: no data'
          },
          m2: {
            label: 'M2 Upgrade',
            target: upgradeGoal,
            current: upgradeM2,
            achPct: upgradeBase > 0 ? (upgradeM2 / upgradeBase) * 100 : null,
            expectedPct: dayInfo.expectedPct,
            dailyNeeded: m2Daily,
            unit: 'upgrades',
            contactsToday: m2Contacts,
            base: upgradeBase,
            need: upgradeNeed,
            missing: upgradeBase > 0 ? null : 'upgradeBase: no data'
          }
        },
        customers: customers,
        poolSizes: {
          cash: cashPool.length,
          class: classPool.length,
          sched: schedPool.length,
          ec: ecPool.length,
          m2: m2Pool.length
        },
        assumptions: a
      };
    });
  }

  function goalCard(g) {
    var miss = g.missing
      ? '<div class="dap-miss">⚠ ' + escapeHtml(g.missing) + '</div>'
      : '';
    var note = g.note ? '<div class="muted">' + escapeHtml(g.note) + '</div>' : '';
    var daily = g.dailyNeeded != null && isFinite(g.dailyNeeded)
      ? (g.unit && g.unit.indexOf('USD') >= 0 ? fmtMoney(g.dailyNeeded) : fmtNum(g.dailyNeeded, 1))
      : '—';
    var contacts = g.contactsToday == null ? '—' : String(g.contactsToday);
    return (
      '<div class="dap-goal">' +
        '<h4>' + escapeHtml(g.label) + '</h4>' +
        '<div class="muted">Target</div><div class="big">' +
          (g.target == null ? '<span class="dap-miss">no target</span>' : (g.unit && g.unit.indexOf('USD') >= 0 ? fmtMoney(g.target) : fmtNum(g.target, 1))) +
        '</div>' +
        '<div class="muted">Current → Ach % vs expected today (' + fmtPct(g.expectedPct) + ')</div>' +
        '<div>' + (g.current == null ? '<span class="dap-miss">no data</span>' : (g.unit && g.unit.indexOf('USD') >= 0 ? fmtMoney(g.current) : fmtNum(g.current, 1))) +
        ' · ' + (g.achPct == null ? '—' : fmtPct(g.achPct)) +
        (g.paceGapPct == null ? '' : (' · pace Δ ' + fmtPct(g.paceGapPct))) + '</div>' +
        '<div class="muted" style="margin-top:6px">Daily needed (gap ÷ remaining days)</div>' +
        '<div class="big">' + daily + '</div>' +
        '<div class="muted">Contacts today (from gap × conversion)</div>' +
        '<div>' + contacts + '</div>' +
        miss + note +
      '</div>'
    );
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function customersTable(rows) {
    if (!rows || !rows.length) {
      return '<div class="dap-miss">No targeted customers for today (gap closed or pool empty / no data).</div>';
    }
    var body = rows.map(function (c) {
      var tagClass = c.goal === 'cash' ? 'cash' : c.goal === 'class' ? 'class' : c.goal === 'sched' ? 'sched' : c.goal === 'ec' ? 'ec' : 'm2';
      return '<tr>' +
        '<td>' + escapeHtml(c.studentId) + '</td>' +
        '<td>' + (c.lastMonth == null ? '—' : fmtNum(c.lastMonth, 0)) + '</td>' +
        '<td>' + (c.thisMonth == null ? '—' : fmtNum(c.thisMonth, 0)) + '</td>' +
        '<td>' + (c.remainingBalance == null ? '<span class="dap-miss">no data</span>' : fmtNum(c.remainingBalance, 0)) +
          '<div class="muted">' + escapeHtml(c.remainingBalanceLabel || '') + '</div></td>' +
        '<td>' + escapeHtml(c.lastContact) + '</td>' +
        '<td><span class="dap-tag ' + tagClass + '">' + escapeHtml(c.goalTag || c.goal) + '</span></td>' +
        '<td>' + escapeHtml(c.priority || '') + '</td>' +
      '</tr>';
    }).join('');
    return '<div class="dap-cust"><table class="dap-table"><thead><tr>' +
      '<th>Student ID</th><th>Att. last mo</th><th>Att. this mo</th><th>Remaining balance</th><th>Last contact</th><th>Goal</th><th>Priority</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }

  function renderOverview(plans, dayInfo) {
    var rows = plans.map(function (p) {
      var g = p.goals;
      return '<tr>' +
        '<td><button type="button" class="dap-link" data-rep="' + escapeHtml(p.name) + '">' + escapeHtml(p.name) + '</button><div class="muted">' + escapeHtml(p.team) + '</div></td>' +
        '<td>' + fmtMoney(g.cash.current) + ' / ' + (g.cash.target == null ? 'no target' : fmtMoney(g.cash.target)) +
          '<div class="muted">' + fmtPct(g.cash.achPct) + ' · need/day ' + fmtMoney(g.cash.dailyNeeded) + '</div></td>' +
        '<td>' + (g.classAttend.missing ? '<span class="dap-miss">see detail</span>' : fmtNum(g.classAttend.current, 1)) + '</td>' +
        '<td>' + (g.schedule.current == null ? '<span class="dap-miss">no data</span>' : fmtPct(g.schedule.current)) +
          '<div class="muted">unfixed ' + (g.schedule.unfixed == null ? '—' : g.schedule.unfixed) + '</div></td>' +
        '<td>' + (g.englishClub.current == null ? '<span class="dap-miss">no data</span>' : g.englishClub.current) +
          '<div class="muted">need ' + (g.englishClub.need == null ? '—' : g.englishClub.need) + '</div></td>' +
        '<td>' + g.m2.current + ' / ' + (g.m2.target == null ? '—' : g.m2.target) +
          '<div class="muted">base ' + (g.m2.base || 0) + '</div></td>' +
        '<td>' + p.customers.length + '</td>' +
      '</tr>';
    }).join('');

    return '<div class="dap-card"><table class="dap-table"><thead><tr>' +
      '<th>Rep</th><th>Cash</th><th>Class</th><th>Schedule fix</th><th>English Club</th><th>M2</th><th>Today customers</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="muted" style="margin-top:8px">Day ' + dayInfo.day + '/' + dayInfo.dim +
      ' · Expected pace ' + fmtPct(dayInfo.expectedPct) +
      ' · ' + escapeHtml(workingDaysNote()) + ': ' + dayInfo.remDays +
      '</p></div>';
  }

  function renderDetail(plan) {
    if (!plan) return '<div class="dap-miss">Rep not found.</div>';
    var g = plan.goals;
    return '<div class="dap-card">' +
      '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">' +
        '<div><strong>' + escapeHtml(plan.name) + '</strong> <span class="muted">' + escapeHtml(plan.team) + '</span></div>' +
        '<button type="button" class="dap-btn" id="dapBackOverview">← All reps overview</button>' +
      '</div>' +
      '<div class="dap-goals">' +
        goalCard(g.cash) +
        goalCard(g.classAttend) +
        goalCard(g.schedule) +
        goalCard(g.englishClub) +
        goalCard(g.m2) +
      '</div>' +
      '<h3 style="font-size:.95rem;margin:8px 0">Today targeted customers (' + plan.customers.length + ')</h3>' +
      '<p class="muted">List size = Σ ceil(daily units ÷ conversion). Pools: cash ' + plan.poolSizes.cash +
        ', class-SOP ' + plan.poolSizes.class + ', sched-SOP ' + plan.poolSizes.sched +
        ', EC-SOP ' + plan.poolSizes.ec + ', M2-base ' + plan.poolSizes.m2 + '.</p>' +
      customersTable(plan.customers) +
    '</div>';
  }

  function assumptionsBar() {
    var a = state.assumptions;
    return '<div class="dap-assumptions">' +
      '<strong>Conversion assumptions (configurable — not historical rates; no CRM conversion history in live payload):</strong><br>' +
      '<label>Cash close <input id="dapACash" type="number" min="0.01" max="1" step="0.01" value="' + a.cashCloseRate + '"></label>' +
      '<label>Class attend <input id="dapAClass" type="number" min="0.01" max="1" step="0.01" value="' + a.classAttendRate + '"></label>' +
      '<label>Schedule fix <input id="dapASched" type="number" min="0.01" max="1" step="0.01" value="' + a.scheduleFixRate + '"></label>' +
      '<label>EC book <input id="dapAEc" type="number" min="0.01" max="1" step="0.01" value="' + a.ecBookRate + '"></label>' +
      '<label>M2 close <input id="dapAM2" type="number" min="0.01" max="1" step="0.01" value="' + a.m2CloseRate + '"></label>' +
      '<button type="button" class="dap-btn primary" id="dapApplyAssumptions">Apply</button>' +
      '<div style="margin-top:6px">Avg ticket from kpis.avgTicket used for cash deals/day when present.</div>' +
    '</div>';
  }

  function bind(plans) {
    var sel = $('dapRepSelect');
    if (sel) {
      sel.onchange = function () {
        state.selectedRep = sel.value;
        state.view = sel.value ? 'detail' : 'overview';
        paint();
      };
    }
    document.querySelectorAll('#tab-dailyplan [data-rep]').forEach(function (btn) {
      btn.onclick = function () {
        state.selectedRep = btn.getAttribute('data-rep') || '';
        state.view = 'detail';
        paint();
      };
    });
    var back = $('dapBackOverview');
    if (back) {
      back.onclick = function () {
        state.view = 'overview';
        state.selectedRep = '';
        var s2 = $('dapRepSelect');
        if (s2) s2.value = '';
        paint();
      };
    }
    var apply = $('dapApplyAssumptions');
    if (apply) {
      apply.onclick = function () {
        function v(id, def) {
          var el = $(id);
          var n = el ? Number(el.value) : def;
          return (isFinite(n) && n > 0) ? n : def;
        }
        state.assumptions.cashCloseRate = v('dapACash', DEFAULT_ASSUMPTIONS.cashCloseRate);
        state.assumptions.classAttendRate = v('dapAClass', DEFAULT_ASSUMPTIONS.classAttendRate);
        state.assumptions.scheduleFixRate = v('dapASched', DEFAULT_ASSUMPTIONS.scheduleFixRate);
        state.assumptions.ecBookRate = v('dapAEc', DEFAULT_ASSUMPTIONS.ecBookRate);
        state.assumptions.m2CloseRate = v('dapAM2', DEFAULT_ASSUMPTIONS.m2CloseRate);
        paint();
      };
    }
  }

  function paint() {
    ensureStyles();
    var container = $('tab-dailyplan');
    if (!container) return;

    var L = live();
    if (!L) {
      container.innerHTML = '<div class="dap-wrap"><div class="dap-card dap-miss">' +
        '<strong>Daily Action Plan</strong><p>live_crm_data.js not loaded yet (window.__LIVE_CRM_DATA__ missing). Open this tab again after the dashboard finishes loading.</p></div></div>';
      return;
    }

    var plans = buildRepPlans(L);
    var dayInfo = metaDay(L);
    if (!state.selectedRep && plans.length) {
      /* keep overview default */
    }
    var options = ['<option value="">All reps overview (18)</option>']
      .concat(plans.map(function (p) {
        var sel = p.name === state.selectedRep ? ' selected' : '';
        return '<option value="' + escapeHtml(p.name) + '"' + sel + '>' + escapeHtml(p.name) + '</option>';
      }));

    var body;
    if (state.view === 'detail' && state.selectedRep) {
      var plan = null;
      for (var i = 0; i < plans.length; i++) {
        if (plans[i].name === state.selectedRep) { plan = plans[i]; break; }
      }
      body = renderDetail(plan);
    } else {
      body = renderOverview(plans, dayInfo);
    }

    var uncovMeta = uncovered() && uncovered().meta ? uncovered().meta.generatedAt : 'no data';
    container.innerHTML =
      '<div class="dap-wrap">' +
        '<div class="dap-head">' +
          '<div>' +
            '<div class="dap-badge">DAILY ACTION PLAN</div>' +
            '<h2>Per-rep daily goals — Big Team 01</h2>' +
            '<p class="dap-sub">' + escapeHtml(dayInfo.monthLabel) + ' · Day ' + dayInfo.day + '/' + dayInfo.dim +
              ' · live_crm ' + escapeHtml((L.meta && L.meta.generatedAt) || '—') +
              ' · uncovered ' + escapeHtml(String(uncovMeta)) + '</p>' +
          '</div>' +
          '<div class="dap-controls">' +
            '<label>Rep <select id="dapRepSelect">' + options.join('') + '</select></label>' +
            '<button type="button" class="dap-btn" id="dapRefresh">Refresh</button>' +
          '</div>' +
        '</div>' +
        assumptionsBar() +
        body +
      '</div>';

    var ref = $('dapRefresh');
    if (ref) ref.onclick = function () { paint(); };
    bind(plans);
  }

  function renderDailyActionPlan() {
    try {
      paint();
    } catch (e) {
      var container = $('tab-dailyplan');
      if (container) {
        container.innerHTML = '<div class="dap-wrap"><div class="dap-card dap-miss">Daily Action Plan failed to render: ' +
          escapeHtml(e && e.message ? e.message : e) + '</div></div>';
      }
      console.error('Daily Action Plan render error', e);
    }
  }

  window.renderDailyActionPlan = renderDailyActionPlan;

  // Re-paint when live CRM arrives late
  var _tries = 0;
  function waitLive() {
    if (live() || _tries > 40) return;
    _tries += 1;
    setTimeout(function () {
      if (live() && $('tab-dailyplan') && $('tab-dailyplan').classList.contains('active')) {
        renderDailyActionPlan();
      }
    }, 500);
  }
  waitLive();
})();
