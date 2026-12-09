const fs = require('fs');
const path = require('path');
const DASH = 'D:/Lens/Dashboard';
const COOKIES_FILE = path.join(DASH, 'scratch', 'all_session_cookies.json');
const ROSTER = JSON.parse(fs.readFileSync(path.join(DASH, 'internal', 'm2_snap_154242.json'), 'utf8')).reps.map(r => ({ name: r.name, team: r.team }));
// reuse match from roster names only
const REP_BY_KEY = Object.fromEntries(ROSTER.map(r => [r.name.toLowerCase(), r]));
function matchRosterRep(ssName) {
  const k = String(ssName || '').trim().toLowerCase();
  if (REP_BY_KEY[k]) return REP_BY_KEY[k];
  for (const r of ROSTER) {
    if (k.includes(r.name.toLowerCase()) || r.name.toLowerCase().includes(k)) return r;
  }
  return null;
}
function parseNumber(v) {
  if (v == null) return 0;
  const n = Number(String(v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}
function cleanHtmlText(html) {
  return String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}
function extractTableRowsFromHtml(html) {
  const rows = [];
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = trRe.exec(html))) {
    const cells = [];
    const tdRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let c;
    while ((c = tdRe.exec(m[1]))) {
      cells.push(cleanHtmlText(c[1]).trim());
    }
    if (cells.length) rows.push(cells);
  }
  return rows;
}
async function fetchText(url, opts = {}) {
  const res = await fetch(url, opts);
  const text = await res.text();
  return { text, status: res.status };
}
(async () => {
  const cookies = JSON.parse(fs.readFileSync(COOKIES_FILE, 'utf8'));
  const crmCookieHeader = cookies
    .filter(c => /51talk/i.test(c.domain || ''))
    .map(c => `${c.name}=${c.value}`)
    .join('; ');
  if (!crmCookieHeader) throw new Error('no crm cookies');
  const monthStart = '2026-12-01';
  const todayYmd = '2026-12-09';
  const listHeaders = { Cookie: crmCookieHeader, 'User-Agent': 'Mozilla/5.0' };
  const listBase = `https://crm.51talkjr.com/admin/order/new_order_list_new.php?start=${encodeURIComponent(monthStart)}&end=${encodeURIComponent(todayYmd)}&filterCustomer=all&status=all&submit=Query`;
  let listRes = await fetchText(`${listBase}&PageID=1`, { headers: listHeaders });
  let listRows = extractTableRowsFromHtml(listRes.text);
  const pageBanner = cleanHtmlText(listRes.text);
  const pageMatch = pageBanner.match(/Total Pages\s*:\s*(\d+)/i) || pageBanner.match(/共\s*(\d+)\s*页/);
  const totalPages = Math.min(40, Math.max(1, pageMatch ? parseInt(pageMatch[1], 10) : 1));
  const seen = new Set(listRows.filter(r => /^\d+$/.test(r[0] || '')).map(r => `${r[0]}|${r[2]}`));
  for (let p = 2; p <= totalPages; p++) {
    const pageRes = await fetchText(`${listBase}&PageID=${p}`, { headers: listHeaders });
    for (const row of extractTableRowsFromHtml(pageRes.text)) {
      const key = `${row[0]}|${row[2]}`;
      if (!/^\d+$/.test(row[0] || '') || seen.has(key)) continue;
      seen.add(key); listRows.push(row);
    }
  }
  const ups = [];
  for (const c of listRows) {
    if (c.length < 11 || !/^\d+$/.test(c[0])) continue;
    const pkg = c[7] || '';
    if (!/upgrade/i.test(pkg)) continue;
    const rep = matchRosterRep(c[3]);
    if (!rep) continue;
    const orderTime = c[8] || '';
    ups.push({
      ss: rep.name, studentId: c[2], orderId: c[0], payUsd: parseNumber(c[6]),
      packageContent: pkg, orderTime, salesGroup: c[4]
    });
  }
  const out = path.join(DASH, 'internal', 'm2_mtd_upgrades_dump.json');
  fs.writeFileSync(out, JSON.stringify({ fetchedAt: new Date().toISOString(), count: ups.length, upgrades: ups }, null, 2));
  console.log('wrote', out, 'count', ups.length);
  const by = {};
  for (const u of ups) {
    by[u.ss] = by[u.ss] || [];
    by[u.ss].push(u);
  }
  for (const ss of Object.keys(by).sort()) {
    const rows = by[ss];
    const dist = new Set(rows.map(r => r.studentId));
    console.log(ss, 'raw', rows.length, 'distinct', dist.size);
    for (const r of rows) console.log(' ', r.studentId, r.orderId, r.payUsd, r.orderTime, r.packageContent.slice(0, 50));
  }
})().catch(e => { console.error(e); process.exit(1); });
