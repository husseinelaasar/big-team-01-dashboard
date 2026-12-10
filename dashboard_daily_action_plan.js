/**
 * Daily Action Plan — Big Team 01 (simple checklist UX)
 * Sources: live_crm_data.js (cash / ops), MASTER_OPERATIONS_DATA.englishClub (same as EC Hub),
 * uncovered leads + SOP queues + upgradeBaseStudents. Never invents numbers.
 */
(function () {
  'use strict';

  var STYLE_ID = 'daily-action-plan-styles-v2';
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

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = [
      '#tab-dailyplan{padding:14px 10px 48px;color:var(--text-primary,#e2e8f0)}',
      '.dap-wrap{max-width:1100px;margin:0 auto}',
      '.dap-head{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:flex-end;margin-bottom:14px}',
      '.dap-head h2{margin:0 0 4px;font-size:1.25rem}',
      '.dap-sub{margin:0;color:#94a3b8;font-size:.82rem}',
      '.dap-badge{display:inline-block;font-size:.65rem;font-weight:800;letter-spacing:.05em;color:#7dd3fc;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.3);padding:2px 8px;border-radius:999px;margin-bottom:6px}',
      '.dap-controls{display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
      '.dap-controls select{background:#0f172a;border:1px solid #334155;color:#e2e8f0;border-radius:8px;padding:7px 10px}',
      '.dap-btn{cursor:pointer;border-radius:8px;padding:7px 12px;font-size:.8rem;font-weight:700;border:1px solid #475569;background:#1e293b;color:#e2e8f0}',
      '.dap-btn.link{background:transparent;border:none;color:#38bdf8;text-decoration:underline;padding:4px}',
      '.dap-card{background:#0b1220;border:1px solid #1e293b;border-radius:14px;padding:14px;margin-bottom:12px}',
      '.dap-goals{display:grid;grid-template-columns:1fr;gap:10px}',
      '@media(min-width:720px){.dap-goals{grid-template-columns:1fr 1fr}}',
      '.dap-goal{border:1px solid #243044;border-radius:12px;padding:12px 14px;background:#0f172a}',
      '.dap-goal h4{margin:0 0 8px;font-size:.9rem;display:flex;justify-content:space-between;gap:8px;align-items:center}',
      '.dap-goal .line{font-size:.92rem;line-height:1.45;margin:0 0 4px}',
      '.dap-goal .today{margin-top:8px;font-weight:800;color:#fde68a}',
      '.dap-chip{display:inline-block;font-size:.68rem;font-weight:700;padding:2px 7px;border-radius:999px;background:rgba(148,163,184,.15);color:#cbd5e1}',
      '.dap-chip.ok{background:rgba(16,185,129,.15);color:#34d399}',
      '.dap-chip.warn{background:rgba(251,191,36,.15);color:#fbbf24}',
      '.dap-chip.bad{background:rgba(244,63,94,.15);color:#fb7185}',
      '.dap-table{width:100%;border-collapse:collapse;font-size:.78rem}',
      '.dap-table th,.dap-table td{padding:8px 6px;border-bottom:1px solid #1e293b;text-align:left;vertical-align:top}',
      '.dap-table th{color:#94a3b8;font-size:.68rem;text-transform:uppercase}',
      '.dap-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px}',
      '.dap-dot.ok{background:#34d399}.dap-dot.warn{background:#fbbf24}.dap-dot.bad{background:#fb7185}.dap-dot.muted{background:#64748b}',
      '.dap-adv{margin:8px 0 12px;border:1px dashed #334155;border-radius:10px;padding:8px 10px}',
      '.dap-adv summary{cursor:pointer;color:#94a3b8;font-size:.78rem;font-weight:700}',
      '.dap-adv .body{margin-top:8px;font-size:.75rem;color:#cbd5e1}',
      '.dap-adv input{width:52px;background:#0f172a;border:1px solid #334155;color:#e2e8f0;border-radius:6px;padding:3px 5px;margin:0 6px 0 2px}',
      '.dap-checklist{margin:0;padding-left:18px}',
      '.dap-checklist li{margin:6px 0;line-height:1.35}',
      '.dap-link{background:none;border:none;color:#38bdf8;cursor:pointer;text-decoration:underline;font:inherit;padding:0}'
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
    var expectedPct = Number(k.expectedPctByToday);
    if (!isFinite(expectedPct)) expectedPct = (day / dim) * 100;
    return {
      day: day,
      dim: dim,
      remDays: rem,
      expectedPct: expectedPct,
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
    // Same source the English Club Hub table uses when available
    var hub = window.MASTER_OPERATIONS_DATA && window.MASTER_OPERATIONS_DATA.englishClub;
    var fromHub = findRow(hub, name);
    if (fromHub) return { row: fromHub, source: 'English Club Hub (MASTER_OPERATIONS_DATA)' };
    var L = live();
    var fromLive = findRow(L && L.operations && L.operations.englishClub, name);
    if (fromLive) return { row: fromLive, source: 'live_crm operations.englishClub' };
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

      // --- Cash: Individual Reps Lens cash vs monthly target ---
      var cash = Number(r.cash);
      var target = Number(r.target);
      var hasCashTarget = isFinite(target) && target > 0;
      var hasCash = isFinite(cash);
      var cashGap = (hasCashTarget && hasCash) ? Math.max(0, target - cash) : null;
      var cashAch = (hasCashTarget && hasCash) ? (cash / target) * 100 : null;
      var cashDaily = (cashGap != null && di.remDays > 0) ? (cashGap / di.remDays) : null;
      var cashDeals = (cashDaily != null && di.avgTicket && di.avgTicket > 0)
        ? Math.ceil(cashDaily / di.avgTicket) : null;
      var cashContacts = contactsFor(cashDeals, a.cashCloseRate);

      // --- Class attendance (SOP queues; aggregate consumption for status only) ---
      var cons = findRow(ops.consumption, name);
      var classSop = (sopByRep[rk] || []).filter(function (s) {
        var n = String(s.sopName || '').toLowerCase();
        return n.indexOf('class interruption') >= 0 || n.indexOf('absence') >= 0 || n.indexOf('round 4') >= 0;
      });

      // --- Schedule fixing ---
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

      // --- English Club (same fields as EC Hub table) ---
      var ecPack = ecSourceRow(name);
      var ec = ecPack.row;
      var ecAtt = ec ? Number(ec.att) : null;
      // Exact same fields the English Club Hub table renders: r.goal / r.need / r.att / r.pct
      var ecGoal = ec && isFinite(Number(ec.goal)) ? Number(ec.goal) : null;
      var ecNeed = ec && isFinite(Number(ec.need)) ? Number(ec.need) : null;
      var ecBase = ec ? Number(ec.base) : null;
      var ecPct = ec ? parsePct(ec.pct) : null;
      var ecDaily = (ecNeed != null && di.remDays > 0) ? Math.ceil(ecNeed / di.remDays) : ecNeed;
      var ecContacts = contactsFor(ecDaily, a.ecBookRate);
      var ecSop = (sopByRep[rk] || []).filter(function (s) {
        return String(s.sopName || '').toLowerCase().indexOf('english club') >= 0;
      });

      // --- M2 ---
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

      // Customers — AIO-style daily checklist priorities
      var cashPool = (leadsByRep[rk] || []).map(function (lead) {
        var lastM = Number(lead.LastMonthClasses) || 0;
        var thisM = Number(lead.ThisMonthClasses) || 0;
        var pts = Number(lead.CurrentPoints);
        var uncoveredPri = (!lead.LastConnectionTime || lead.IsCovered === false || lead.IsCovered === 0) ? 1 : 0;
        return {
          studentId: lead.StudentId,
          lastMonth: lastM,
          thisMonth: thisM,
          balance: isFinite(pts) ? pts : null,
          lastContact: lead.LastConnectionTime,
          tag: 'Cash',
          why: uncoveredPri ? 'Uncovered / not reached — high attendance history' : 'High attendance history',
          score: (lastM + thisM) * 10 + uncoveredPri * 1000 - (isFinite(pts) ? Math.min(pts, 500) : 0)
        };
      }).sort(function (x, y) { return y.score - x.score; });

      function mapSop(rows, tag) {
        return rows.map(function (s) {
          return {
            studentId: s.studentId,
            lastMonth: null,
            thisMonth: null,
            balance: null,
            lastContact: s.addTime || s.expireTime,
            tag: tag,
            why: String(s.sopName || tag),
            score: 1
          };
        });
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
            studentId: u.StudentID,
            lastMonth: null,
            thisMonth: null,
            balance: null,
            lastContact: null,
            tag: 'M2',
            why: 'Upgrade base — first package in month−2',
            score: 1
          };
        }), m2Contacts || 0));

      return {
        name: name,
        team: r.team || r.teamFull || '',
        di: di,
        goals: {
          cash: {
            key: 'cash',
            title: 'Cash',
            target: hasCashTarget ? target : null,
            done: hasCash ? cash : null,
            achPct: cashAch,
            needMore: cashGap,
            perDay: cashDaily,
            todayCalls: cashContacts,
            unit: 'money',
            status: statusKind(cashAch, di.expectedPct, cashGap),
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
            missing: classSop.length ? null : (cons ? null : 'no data'),
            note: classSop.length
              ? (classSop.length + ' pending class / absence SOP tasks')
              : (cons ? ('Avg classes ' + fmtNum(cons.avg_classes, 1) + ' — no pending class SOP queue') : null)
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
    if (g.missing === 'no data' && g.done == null && g.target == null) {
      return '<div class="dap-goal"><h4><span>' + escapeHtml(g.title) + '</span>' + statusChip + '</h4>' +
        '<p class="line">' + chip('no data') + '</p></div>';
    }

    var targetTxt, doneTxt, needTxt, dayTxt;
    if (g.unit === 'money') {
      targetTxt = fmtMoney(g.target) || '—';
      doneTxt = fmtMoney(g.done) || '—';
      needTxt = fmtMoney(g.needMore) || '—';
      dayTxt = fmtMoney(g.perDay) || '—';
    } else if (g.unit === 'fix') {
      targetTxt = g.target == null ? '—' : (fmtNum(g.target, 0) + '% fixed');
      doneTxt = g.done == null ? '—' : (fmtNum(g.done, 1) + '%');
      needTxt = g.needMore == null ? '—' : (fmtNum(g.needMore, 0) + ' students');
      dayTxt = g.perDay == null ? '—' : (fmtNum(g.perDay, 0) + ' / day');
    } else if (g.unit === 'ec' || g.unit === 'm2') {
      targetTxt = g.target == null ? '—' : fmtNum(g.target, 0);
      doneTxt = g.done == null ? '—' : fmtNum(g.done, 0);
      needTxt = g.needMore == null ? '—' : fmtNum(g.needMore, 0);
      dayTxt = g.perDay == null ? '—' : fmtNum(g.perDay, 0);
    } else if (g.unit === 'sop') {
      var sop1 = g.done != null
        ? ('Avg classes so far: ' + fmtNum(g.done, 1) + '.')
        : 'No class average in live data.';
      var sop2 = g.needMore
        ? ('You have ' + fmtNum(g.needMore, 0) + ' pending class / absence SOP tasks.')
        : 'No pending class SOP queue.';
      var sopToday = (g.todayCalls != null) ? ('Today\'s calls for this goal: ' + g.todayCalls) : '';
      return '<div class="dap-goal"><h4><span>' + escapeHtml(g.title) + '</span>' + statusChip + '</h4>' +
        '<p class="line">' + sop1 + '</p><p class="line">' + sop2 + '</p>' +
        (sopToday ? ('<div class="today">' + escapeHtml(sopToday) + '</div>') : '') +
        '</div>';
    } else {
      targetTxt = g.target == null ? '—' : escapeHtml(String(g.target));
      doneTxt = g.done == null ? '—' : fmtNum(g.done, 1);
      needTxt = g.needMore == null ? '—' : fmtNum(g.needMore, 0);
      dayTxt = '—';
    }

    var ach = g.achPct == null ? '' : (' (' + fmtNum(g.achPct, 1) + '%)');
    var line1 = 'Target ' + targetTxt + ', done ' + doneTxt + ach + '.';
    var line2 = (g.needMore === 0)
      ? 'You are done for this goal.'
      : ('You need ' + needTxt + ' more' + (g.perDay != null && g.needMore ? (', about ' + dayTxt + ' over ' + di.remDays + ' days left') : '') + '.');
    var today = (g.todayCalls != null)
      ? ('Today\'s calls for this goal: ' + g.todayCalls)
      : '';
    var meta = g.meta ? ('<div class="dap-sub">' + escapeHtml(g.meta) + '</div>') : '';
    var note = g.note ? ('<div class="dap-sub">' + escapeHtml(g.note) + '</div>') : '';

    return '<div class="dap-goal"><h4><span>' + escapeHtml(g.title) + '</span>' + statusChip + '</h4>' +
      '<p class="line">' + line1 + '</p>' +
      '<p class="line">' + line2 + '</p>' +
      (today ? ('<div class="today">' + escapeHtml(today) + '</div>') : '') +
      meta + note +
      '</div>';
  }

  function customersBlock(rows) {
    if (!rows.length) {
      return '<div class="dap-card"><h3 style="margin:0 0 8px;font-size:.95rem">Today\'s calls</h3>' +
        '<p class="dap-sub">No customers queued for today (gap closed or no matching pool).</p></div>';
    }
    var items = rows.map(function (c) {
      var bits = [];
      if (c.why) bits.push(c.why);
      if (c.lastMonth != null || c.thisMonth != null) {
        var att = [];
        if (c.lastMonth != null) att.push('Attended ' + c.lastMonth + ' last month');
        if (c.thisMonth != null) att.push(c.thisMonth + ' this month');
        bits.push(att.join(' / '));
      }
      if (c.balance != null) bits.push('Balance: ' + c.balance + ' points');
      bits.push(friendlyContact(c.lastContact));
      return '<li><strong>' + escapeHtml(c.studentId) + '</strong> · ' + escapeHtml(c.tag) +
        '<br><span class="dap-sub">' + escapeHtml(bits.join(' · ')) + '</span></li>';
    }).join('');
    return '<div class="dap-card"><h3 style="margin:0 0 8px;font-size:.95rem">Today\'s calls (' + rows.length + ')</h3>' +
      '<p class="dap-sub">Daily checklist — highest priority first (same idea as All-in-one Master queues).</p>' +
      '<ol class="dap-checklist">' + items + '</ol></div>';
  }

  function overview(plans) {
    var rows = plans.map(function (p) {
      var g = p.goals;
      function cell(goal) {
        var dot = '<span class="dap-dot ' + goal.status + '"></span>';
        var today = goal.todayCalls != null ? goal.todayCalls : '—';
        return dot + today;
      }
      return '<tr>' +
        '<td><button type="button" class="dap-link" data-rep="' + escapeHtml(p.name) + '">' + escapeHtml(p.name) + '</button>' +
        '<div class="dap-sub">' + escapeHtml(p.team) + '</div></td>' +
        '<td>' + cell(g.cash) + '<div class="dap-sub">' + (fmtMoney(g.cash.perDay) || '—') + '/day</div></td>' +
        '<td>' + cell(g.classAttend) + '</td>' +
        '<td>' + cell(g.schedule) + '</td>' +
        '<td>' + cell(g.englishClub) + '</td>' +
        '<td>' + cell(g.m2) + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="dap-card"><table class="dap-table"><thead><tr>' +
      '<th>Rep</th><th>Cash today</th><th>Class</th><th>Schedule</th><th>English Club</th><th>M2</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="dap-sub" style="margin-top:8px">Dot = on track / close / behind. Number = suggested calls today.</p></div>';
  }

  function advancedBox() {
    var a = state.assumptions;
    return '<details class="dap-adv"' + (state.showAdvanced ? ' open' : '') + '>' +
      '<summary>Advanced — conversion assumptions (not historical rates)</summary>' +
      '<div class="body">' +
      'Cash close <input id="dapACash" type="number" min="0.01" max="1" step="0.01" value="' + a.cashCloseRate + '">' +
      'Schedule <input id="dapASched" type="number" min="0.01" max="1" step="0.01" value="' + a.scheduleFixRate + '">' +
      'English Club <input id="dapAEc" type="number" min="0.01" max="1" step="0.01" value="' + a.ecBookRate + '">' +
      'M2 <input id="dapAM2" type="number" min="0.01" max="1" step="0.01" value="' + a.m2CloseRate + '">' +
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
          '<div><strong>' + escapeHtml(plan.name) + '</strong> <span class="dap-sub">' + escapeHtml(plan.team) +
          ' · Day ' + di.day + '/' + di.dim + ' · ' + di.remDays + ' days left</span></div>' +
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
      '<p class="dap-sub">' + escapeHtml(di.monthLabel) + ' · expected pace ' + fmtNum(di.expectedPct, 0) + '% by today</p>' +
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
      function v(id, def) {
        var el = $(id); var n = el ? Number(el.value) : def;
        return (isFinite(n) && n > 0) ? n : def;
      }
      state.assumptions.cashCloseRate = v('dapACash', DEFAULT_ASSUMPTIONS.cashCloseRate);
      state.assumptions.scheduleFixRate = v('dapASched', DEFAULT_ASSUMPTIONS.scheduleFixRate);
      state.assumptions.ecBookRate = v('dapAEc', DEFAULT_ASSUMPTIONS.ecBookRate);
      state.assumptions.m2CloseRate = v('dapAM2', DEFAULT_ASSUMPTIONS.m2CloseRate);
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
  // Expose cash check helper for verification scripts
  window.__dapBuildPlans = function () {
    var L = live();
    return L ? buildPlans(L) : [];
  };
})();
