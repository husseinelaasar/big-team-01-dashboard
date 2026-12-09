const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);

const DASH_DIR = __dirname;
const SCRATCH_DIR = path.join(DASH_DIR, 'scratch');
const TOKEN_FILE = path.join(SCRATCH_DIR, 'lp_token.txt');
const COOKIES_FILE = path.join(SCRATCH_DIR, 'all_session_cookies.json');
const CRED_FILE = 'D:\\Lens\\All in one master\\51talk_credentials.json';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PUPPETEER_PATH = 'D:\\Lens\\node_modules\\puppeteer-core';
const PROFILE_DIR = path.join(SCRATCH_DIR, 'study_dc_test_profile');
const EXCEL_SCRIPT = path.join(DASH_DIR, 'extract_latest_bi_excels.py');
const EXCEL_PARSED_FILE = path.join(SCRATCH_DIR, 'latest_excel_parsed.json');
const BI_CACHE_FILE = path.join(SCRATCH_DIR, 'bi_live_cache.json');
const FALLBACK_BI_OLAP = path.join(SCRATCH_DIR, 'all_8_bi_olap.json');
const SNAPSHOT_JSON = path.join(DASH_DIR, 'live_crm_snapshot.json');
const SNAPSHOT_JS = path.join(DASH_DIR, 'live_crm_data.js');

// December 2026 roster (18 reps) — per the official December distribution list. EGSS-khaledgonam is no longer on the roster.
// Cash targets loaded 5 Dec 2026 from the company target sheet (USD). ROSTER.target is authoritative over empty Lens.
const CASH_TARGETS_PENDING = false;
// December 2026 Student Service Targets (from the company target sheet)
const SERVICE_TARGETS = { classConsumptionKSA: 65, classConsumptionGCC: 60, englishClub: 40, fixedRate: 80, sop: 100, upgrade: 20 };
const ROSTER = [
  { name: 'EGSS-ashraqatal', crmKey: 'egss-ashraqatal', opName: 'EGSS-ashraqatal', team: 'EGSS01', teamFull: 'ME-EGSS01', leader: 'Ashraqatal', target: 10455.51, empId: '4120263' },
  { name: 'EGSS-abdelrahmannasef', crmKey: 'egss-abdelrahmannasef', opName: 'EGSS-AbdelrahmanNASEF', team: 'EGSS01', teamFull: 'ME-EGSS01', leader: 'Ashraqatal', target: 9372.16, empId: '4122490' },
  { name: 'EGSS-titooooo', crmKey: 'egss-titooooo', opName: 'EGSS-titooooo', team: 'EGSS01', teamFull: 'ME-EGSS01', leader: 'Ashraqatal', target: 9658.73, empId: '4126472' },

  { name: 'EGSS-juliamonir01', crmKey: 'egss-juliamonir01', opName: 'EGSS-juliamonir01', team: 'EGSS05', teamFull: 'ME-EGSS05', leader: 'Ibrahim Abd El Shakour', target: 11887.32, empId: '4124045' },
  { name: 'EGSS-samira01', crmKey: 'egss-samira01', opName: 'EGSS-samira01', team: 'EGSS05', teamFull: 'ME-EGSS05', leader: 'Ibrahim Abd El Shakour', target: 12170.74, empId: '4121641' },
  { name: 'EGSS-ibrahimismaiel', crmKey: 'egss-ibrahimismaiel', opName: 'EGSS-Ibrahimismaiel', team: 'EGSS05', teamFull: 'ME-EGSS05', leader: 'Ibrahim Abd El Shakour', target: 11900.00, empId: '4123099' },
  { name: 'EGSS-omarmoneb', crmKey: 'egss-omarmoneb', opName: 'EGSS-OmarMoneb', team: 'EGSS05', teamFull: 'ME-EGSS05', leader: 'Ibrahim Abd El Shakour', target: 10337.16, empId: '4124043' },
  { name: 'EGSS-mahmoudkhamis', crmKey: 'egss-mahmoudkhamis', opName: 'EGSS-Mahmoudkhamis', team: 'EGSS05', teamFull: 'ME-EGSS05', leader: 'Ibrahim Abd El Shakour', target: 13413.74, empId: '4122478' },

  { name: 'EGSS-ehabzaky01', crmKey: 'egss-ehabzaky01', opName: 'EGSS-ehabzaky01', team: 'EGSS10', teamFull: 'ME-EGSS10', leader: 'Abdelrhman Shehata', target: 8389.73, empId: '4122764' },
  { name: 'EGSS-abdelrhmanshehata', crmKey: 'egss-abdelrhmanshehata', opName: 'EGSS-abdelrhmanshehata', team: 'EGSS10', teamFull: 'ME-EGSS10', leader: 'Abdelrhman Shehata', target: 6270.63, empId: '4124204' },
  { name: 'EGSS-amrsafwat', crmKey: 'egss-amrsafwat', opName: 'EGSS-Amrsafwat', team: 'EGSS10', teamFull: 'ME-EGSS10', leader: 'Abdelrhman Shehata', target: 9069.36, empId: '4122006' },

  { name: 'EGSS-nohayoussry', crmKey: 'egss-nohayoussry', opName: 'EGSS-nohayoussry', team: 'EGSS13', teamFull: 'ME-EGSS13', leader: 'Mohamedha', target: 9911.65, empId: '4124162' },
  { name: 'EGSS-alihesham01', crmKey: 'egss-alihesham01', opName: 'EGSS-alihesham01', team: 'EGSS13', teamFull: 'ME-EGSS13', leader: 'Mohamedha', target: 8639.96, empId: '4126450' },
  { name: 'EGSS-hayamhassan', crmKey: 'egss-hayamhassan', opName: 'EGSS-hayamhassan', team: 'EGSS13', teamFull: 'ME-EGSS13', leader: 'Mohamedha', target: 8651.22, empId: '4126023' },
  { name: 'EGSS-marwaahmed', crmKey: 'egss-marwaahmed', opName: 'EGSS-marwaahmed', team: 'EGSS13', teamFull: 'ME-EGSS13', leader: 'Mohamedha', target: 8639.96, empId: '4120555' },
  { name: 'EGSS-mohamedha', crmKey: 'egss-mohamedha', opName: 'EGSS-mohamedha', team: 'EGSS13', teamFull: 'ME-EGSS13', leader: 'Mohamedha', target: 12596.24, empId: '4126013' },

  { name: 'EGSS-mahmoud04', crmKey: 'egss-mahmoud04', opName: 'EGSS-mahmoud04', team: 'EGSS30', teamFull: 'ME-EGSS30', leader: "Hussein El A'sar", target: 11996.63, empId: '4122315' },
  { name: 'EGSS-ahmedshoukry', crmKey: 'egss-ahmedshoukry', opName: 'EGSS-AhmedShoukry', team: 'EGSS30', teamFull: 'ME-EGSS30', leader: "Hussein El A'sar", target: 8808.93, empId: '4121742' }
];

const EMP_IDS = ['4119820', ...ROSTER.map(r => r.empId)];
const REP_BY_KEY = Object.fromEntries(ROSTER.map(r => [r.crmKey, r]));

const TEAM_META = {
  EGSS01: { full: 'ME-EGSS01', leader: 'Ashraqatal' },
  EGSS05: { full: 'ME-EGSS05', leader: 'Ibrahim Abd El Shakour' },
  EGSS10: { full: 'ME-EGSS10', leader: 'Abdelrhman Shehata' },
  EGSS13: { full: 'ME-EGSS13', leader: 'Mohamedha' },
  EGSS30: { full: 'ME-EGSS30', leader: "Hussein El A'sar" }
};

const QUICKBI_PAGES = {
  call: 'a7e8bc05-cd34-47cf-92ba-cb2278eb8572',
  hosting: 'fc0d20b8-1856-4bcb-9da3-f7a5dcd6e6fe',
  zhuanjieshao: '39a19b2c-b092-4043-b3c5-24fab6b2f8a1',
  EnglishClub: 'afb30f29-8234-4e50-ad74-ebfdb0f06bc9',
  'SA-SSdata': '9255940d-7194-4643-9bd1-f74672d48b84',
  installment_repay: '90bd6ae7-fead-48e9-a6e8-f1583de96dc4',
  PaymentFailure_winback_SS: 'a29f876e-936b-4297-ba96-4fecb9ca3cc8',
  Deposit: 'e9cecabb-9e18-43a0-befb-30f9550f62af'
};

// Dec 2026 BM schedule (official kickoff photo). OFF days filled with avg of nearest BMs.
const PACING_CURVE = {
  1: 6, 2: 10, 3: 13, 4: 14.5, 5: 16, 6: 19, 7: 22,
  8: 25, 9: 28, 10: 31, 11: 32, 12: 33, 13: 36, 14: 39,
  15: 42, 16: 45, 17: 48, 18: 49, 19: 50, 20: 51, 21: 54,
  22: 56, 23: 59, 24: 62, 25: 63.5, 26: 65, 27: 77, 28: 85,
  29: 92, 30: 99, 31: 107
};

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function pad2(n) { return String(n).padStart(2, '0'); }

function getEgyptDateParts(dateObj = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });
  const parts = Object.fromEntries(fmt.formatToParts(dateObj).map(p => [p.type, p.value]));
  const year = parseInt(parts.year, 10);
  const month = parseInt(parts.month, 10);
  const day = parseInt(parts.day, 10);
  const daysInMonth = new Date(year, month, 0).getDate();
  const ymd = `${parts.year}-${parts.month}-${parts.day}`;
  const monthStart = `${parts.year}-${parts.month}-01`;
  const yestObj = new Date(dateObj.getTime() - 86400000);
  const yParts = Object.fromEntries(fmt.formatToParts(yestObj).map(p => [p.type, p.value]));
  const yesterday = `${yParts.year}-${yParts.month}-${yParts.day}`;
  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return {
    year,
    month,
    day,
    daysInMonth,
    ymd,
    yesterday,
    monthStart,
    monthCode: `${String(year).slice(-2)}${pad2(month)}`,
    monthName: monthNames[month - 1],
    shortMonth: shortMonths[month - 1],
    timestamp: `${ymd} ${parts.hour}:${parts.minute}:${parts.second}`
  };
}

function getM2FirstPackageWindow(dateInfo) {
  let targetMonth = Number(dateInfo.month) - 2;
  let targetYear = Number(dateInfo.year);
  if (targetMonth <= 0) {
    targetMonth += 12;
    targetYear -= 1;
  }
  const daysInTargetMonth = new Date(targetYear, targetMonth, 0).getDate();
  const ymDash = `${targetYear}-${pad2(targetMonth)}`;
  return {
    year: targetYear,
    month: targetMonth,
    ymDash,
    ymCompact: `${targetYear}${pad2(targetMonth)}`,
    start: `${ymDash}-01`,
    end: `${ymDash}-${pad2(daysInTargetMonth)}`
  };
}

function normalizeFirstPurchaseYmd(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s || s === '-' || /^(null|none|undefined|nan)$/i.test(s)) return '';
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\b|T|\s|$)/);
  if (!m) {
    m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  }
  if (!m) return '';
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  if (mo < 1 || mo > 12 || d < 1 || d > new Date(y, mo, 0).getDate()) return '';
  return `${y}-${pad2(mo)}-${pad2(d)}`;
}

function cleanHtmlText(str) {
  return String(str || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumber(val, def = 0) {
  if (val === null || val === undefined) return def;
  const cleaned = String(val).replace(/[,$%\s()USD]/gi, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === 'NaN') return def;
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : def;
}

function extractTableRowsFromHtml(html) {
  const rows = [];
  const trMatches = html.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
  for (const tr of trMatches) {
    const cells = [];
    const tdMatches = tr.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi) || [];
    for (const td of tdMatches) {
      cells.push(cleanHtmlText(td));
    }
    if (cells.length > 0) rows.push(cells);
  }
  return rows;
}

function loadSessionAuth() {
  let token = '';
  let cookies = [];
  if (fs.existsSync(TOKEN_FILE)) {
    token = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
  }
  if (fs.existsSync(COOKIES_FILE)) {
    try { cookies = JSON.parse(fs.readFileSync(COOKIES_FILE, 'utf8')); } catch {}
  }
  const crmCookieHeader = cookies
    .filter(c => c.domain && (c.domain === '.51talkjr.com' || c.domain === 'crm.51talkjr.com' || c.domain === '.crm.51talkjr.com'))
    .map(c => `${c.name}=${c.value}`)
    .join('; ');
  return { token, cookies, crmCookieHeader };
}

/** Parse JSON that may contain Python-style NaN/Infinity literals. */
function safeParseJson(text, fallback = null) {
  if (text == null) return fallback;
  const cleaned = String(text)
    .replace(/\bNaN\b/g, 'null')
    .replace(/\bInfinity\b/g, 'null')
    .replace(/\b-Infinity\b/g, 'null');
  try {
    return JSON.parse(cleaned);
  } catch {
    return fallback;
  }
}

function readJsonFileSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return safeParseJson(fs.readFileSync(filePath, 'utf8'), fallback);
  } catch {
    return fallback;
  }
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(25000) });
  const text = await res.text();
  try { return { ok: res.ok, status: res.status, json: safeParseJson(text, null), text }; }
  catch { return { ok: res.ok, status: res.status, json: null, text }; }
}

async function fetchText(url, options = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(25000) });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

async function testAuthValidity(auth) {
  if (!auth.token || !auth.crmCookieHeader) return { scrmOk: false, crmOk: false };
  let scrmOk = false;
  let crmOk = false;
  const qs = `appkey=midp&timestamp=${Date.now()}&langcode=en-US&tenant_id=1&product_id=5&position=SS&crm_user_id=4119820`;
  try {
    const r = await fetchJson(`https://igateway.51talkjr.com/talk_midplatform_workbench/backend/stu_manager/query_group_list?${qs}`, {
      method: 'POST',
      headers: { token: auth.token, authorization: auth.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenant_id: '1', biz_code: 'STUDENT_MANAGEMENT', job_code: 3, employee_id_list: EMP_IDS })
    });
    scrmOk = r.json && r.json.code === 10000;
  } catch {}
  try {
    const r = await fetchText('https://crm.51talkjr.com/scStatistics/sc_group_follow_order', {
      headers: { Cookie: auth.crmCookieHeader, 'User-Agent': 'Mozilla/5.0' }
    });
    crmOk = r.ok && (r.text.includes('Renewal performance(USD)') || r.text.includes('MEKSA-EGSS01'));
  } catch {}
  if (!scrmOk || !crmOk) console.log('[AuthCheck]', { scrmOk, crmOk });
  return { scrmOk, crmOk };
}

function cleanChromeLockfiles() {
  fs.mkdirSync(PROFILE_DIR, { recursive: true });
  for (const lf of ['DevToolsActivePort', 'LOCK', 'SingletonLock', 'SingletonSocket', 'SingletonCookie', 'lockfile']) {
    const p = path.join(PROFILE_DIR, lf);
    if (fs.existsSync(p)) { try { fs.unlinkSync(p); } catch {} }
  }
}

async function ensureME(browser) {
  let page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080 });
  await page.goto('https://lp.51talkjr.com/#/welcome', { waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});
  await sleep(2500);
  const chk = await page.evaluate(() => ({ url: location.href, tok: localStorage.getItem('token'), t: localStorage.getItem('tenant_id') })).catch(() => ({}));
  if (!chk.tok || chk.t !== '1' || (chk.url || '').includes('ams.51talkjr.com')) {
    await page.goto('https://ams.51talkjr.com/#/login', { waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});
    await sleep(2000);
    const hasProd = await page.evaluate(() => document.body.innerText.includes('51talk中东')).catch(() => false);
    if (!hasProd) {
      const creds = JSON.parse(fs.readFileSync(CRED_FILE, 'utf8'));
      const u = await page.$('input[type="text"]');
      const pw = await page.$('input[type="password"]');
      if (u && pw) {
        await u.click();
        await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control'); await page.keyboard.press('Backspace');
        await u.type(creds.crm_username);
        await pw.click();
        await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control'); await page.keyboard.press('Backspace');
        await pw.type(creds.crm_password);
        await page.evaluate(() => { document.querySelectorAll('input[type="checkbox"]').forEach(cb => { if (!cb.checked) cb.click(); }); });
        await page.click('.login-btn');
        await page.waitForSelector('.product-item', { timeout: 15000 }).catch(() => {});
      }
    }
    const items = await page.$$('.product-item');
    for (const it of items) {
      if ((await it.evaluate(e => e.innerText)).includes('51talk中东')) {
        const npP = new Promise(res => {
          const tm = setTimeout(() => res(null), 10000);
          browser.once('targetcreated', async tg => { clearTimeout(tm); res(await tg.page().catch(() => null)); });
        });
        await it.click();
        const np = await npP;
        if (np) { page = np; await page.setViewport({ width: 1920, height: 1080 }); }
        await sleep(5000);
        break;
      }
    }
  }
  return await setupLpSession(page);
}

async function setupLpSession(page) {
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto('https://lp.51talkjr.com/#/work/order/order_list_new', { waitUntil: 'networkidle2', timeout: 60000 }).catch(() => {});
  await sleep(3500);
  const token = await page.evaluate(() => localStorage.getItem('token') || '').catch(() => '');
  const cdp = await page.target().createCDPSession();
  const { cookies } = await cdp.send('Network.getAllCookies');
  fs.mkdirSync(SCRATCH_DIR, { recursive: true });
  if (token) fs.writeFileSync(TOKEN_FILE, token);
  fs.writeFileSync(COOKIES_FILE, JSON.stringify(cookies, null, 2));
  return page;
}

async function refreshAuthViaHeadlessChrome() {
  const puppeteer = require(PUPPETEER_PATH);
  cleanChromeLockfiles();
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: 'new',
    userDataDir: PROFILE_DIR,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });
  try {
    const page = await ensureME(browser);
    await page.close().catch(() => {});
  } finally {
    await browser.close().catch(() => {});
  }
  return loadSessionAuth();
}

async function fetchCrmGroupFollowOrder(cookieHeader, startDate = null, endDate = null) {
  const url = 'https://crm.51talkjr.com/scStatistics/sc_group_follow_order';
  let res;
  if (startDate && endDate) {
    const body = new URLSearchParams({ start: startDate, end: endDate, occup: '', search: 'Search' }).toString();
    res = await fetchText(url, {
      method: 'POST',
      headers: {
        Cookie: cookieHeader,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body
    });
  } else {
    res = await fetchText(url, { headers: { Cookie: cookieHeader } });
  }
  const rows = extractTableRowsFromHtml(res.text);
  const teamTotals = {};
  const repRows = [];
  for (const cells of rows) {
    if (cells.length < 15) continue;
    const label = cells[1];
    if (!label) continue;
    if (/^ME-EGSS\d+小组/i.test(label) && !label.includes('EGSS-')) {
      const m = label.match(/(EGSS\d+)/i);
      if (m) {
        const teamCode = m[1].toUpperCase();
        teamTotals[teamCode] = {
          buyers: Math.round(parseNumber(cells[2])),
          orders: Math.round(parseNumber(cells[3])),
          refSignups: Math.round(parseNumber(cells[5])),
          refPaid: Math.round(parseNumber(cells[6])),
          refCash: parseNumber(cells[7]),
          renewStudents: Math.round(parseNumber(cells[10])),
          renewalCash: parseNumber(cells[12]),
          scPerf: parseNumber(cells[14]),
          perCapita: parseNumber(cells[15])
        };
      }
    } else if (/^EGSS-/i.test(label)) {
      const key = label.toLowerCase();
      const repMeta = REP_BY_KEY[key];
      if (!repMeta) continue;
      repRows.push({
        name: repMeta.name,
        team: repMeta.team,
        teamFull: repMeta.teamFull,
        buyers: Math.round(parseNumber(cells[2])),
        orders: Math.round(parseNumber(cells[3])),
        signupAmt: parseNumber(cells[4]),
        refSignups: Math.round(parseNumber(cells[5])),
        refPaid: Math.round(parseNumber(cells[6])),
        refCash: parseNumber(cells[7]),
        renewStudents: Math.round(parseNumber(cells[10])),
        renewalCash: parseNumber(cells[12]),
        scPerf: parseNumber(cells[14]),
        perCapita: parseNumber(cells[15])
      });
    }
  }
  return { teamTotals, repRows };
}

function matchRosterRep(ssRaw) {
  const ssLower = String(ssRaw || '').trim().toLowerCase();
  if (!ssLower) return null;
  if (REP_BY_KEY[ssLower]) return REP_BY_KEY[ssLower];
  let hit = null;
  for (const rep of ROSTER) {
    if (!ssLower.includes(rep.crmKey)) continue;
    if (hit) return null;
    hit = rep;
  }
  return hit;
}

function formatOrderDayLabel(orderDay) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(orderDay || '');
  if (!m) return null;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = parseInt(m[2], 10) - 1;
  if (monthIdx < 0 || monthIdx > 11) return null;
  return `${months[monthIdx]} ${parseInt(m[3], 10)}, ${m[1]}`;
}

function daysSinceYmd(todayYmd, orderDay) {
  const parse = (ymd) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
    if (!m) return null;
    return Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
  };
  const todayUtc = parse(todayYmd);
  const orderUtc = parse(orderDay);
  if (todayUtc == null || orderUtc == null) return null;
  return Math.max(0, Math.round((todayUtc - orderUtc) / 86400000));
}

async function fetchCrmPendingAndOrders(cookieHeader, monthStart, todayYmd) {
  // 1. deal_order_new.php (real-time unprocessed deals & split orders)
  const dealRes = await fetchText('https://crm.51talkjr.com/admin/order/deal_order_new.php', {
    headers: { Cookie: cookieHeader }
  });
  const dealRows = extractTableRowsFromHtml(dealRes.text);
  const pendingDeals = [];
  const recentDealOrders = [];
  for (const c of dealRows) {
    if (c.length < 16 || c[0] === 'Order number') continue;
    const item = {
      orderId: c[0],
      studentName: c[1],
      cc: c[2],
      ss: c[3],
      totalUsd: parseNumber(c[6]),
      payUsd: parseNumber(c[7]),
      packageContent: c[8],
      orderTime: c[9],
      payMethod: c[10],
      payCurrencyAmount: c[11],
      status: c[16] || c[15] || ''
    };
    if (/unprocessed|pending|待/i.test(item.status)) {
      pendingDeals.push(item);
    }
    if (recentDealOrders.length < 30) recentDealOrders.push(item);
  }

  // 2. new_order_list_new.php — every page of the month, not the first screen only.
  const listHeaders = { Cookie: cookieHeader, 'User-Agent': 'Mozilla/5.0' };
  const listBase = `https://crm.51talkjr.com/admin/order/new_order_list_new.php?start=${encodeURIComponent(monthStart)}&end=${encodeURIComponent(todayYmd)}&filterCustomer=all&status=all&submit=Query`;
  let listRes = await fetchText(`${listBase}&PageID=1`, { headers: listHeaders });
  let listRows = extractTableRowsFromHtml(listRes.text);
  if (listRows.filter(c => c.length >= 11 && /^\d+$/.test(c[0])).length === 0) {
    const body = new URLSearchParams({
      start: monthStart,
      end: todayYmd,
      filterCustomer: 'all',
      status: 'all',
      submit: 'Query'
    }).toString();
    listRes = await fetchText('https://crm.51talkjr.com/admin/order/new_order_list_new.php', {
      method: 'POST',
      headers: { ...listHeaders, 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });
    listRows = extractTableRowsFromHtml(listRes.text);
  }
  const pageBanner = cleanHtmlText(listRes.text);
  const pageMatch = pageBanner.match(/Total Pages\s*:\s*(\d+)/i) || pageBanner.match(/共\s*(\d+)\s*页/);
  const totalPages = Math.min(40, Math.max(1, pageMatch ? parseInt(pageMatch[1], 10) : 1));
  const seenOrderKeys = new Set();
  for (const row of listRows) {
    if (/^\d+$/.test(row[0] || '')) seenOrderKeys.add(`${row[0]}|${row[2]}`);
  }
  for (let pageNum = 2; pageNum <= totalPages; pageNum++) {
    const pageRes = await fetchText(`${listBase}&PageID=${pageNum}`, { headers: listHeaders });
    const pageRows = extractTableRowsFromHtml(pageRes.text);
    let added = 0;
    for (const row of pageRows) {
      const key = `${row[0]}|${row[2]}`;
      if (!/^\d+$/.test(row[0] || '') || seenOrderKeys.has(key)) continue;
      seenOrderKeys.add(key);
      listRows.push(row);
      added++;
    }
    if (added === 0) break;
  }
  const cleanBanner = cleanHtmlText(listRes.text);
  const mtdMatch = cleanBanner.match(/Revenue of the month[：:]\s*([\d.,]+)\(USD\)\s*\|\s*Number of payments[：:]\s*(\d+)/i);
  const dayMatch = cleanBanner.match(/Revenue of the day[：:]\s*([\d.,]+)\(USD\)\s*\|\s*Number of payments[：:]\s*(\d+)/i);

  const mtdOrders = [];
  const parsedOrderKeys = new Set();
  for (const c of listRows) {
    if (c.length < 11 || !/^\d+$/.test(c[0])) continue;
    const parsedKey = `${c[0]}|${c[2]}`;
    if (parsedOrderKeys.has(parsedKey)) continue;
    parsedOrderKeys.add(parsedKey);
    const repMeta = matchRosterRep(c[3]);
    if (!repMeta) continue;
    const pkg = c[7] || '';
    const orderTime = c[8] || '';
    const mDate = orderTime.match(/(\d{4}-\d{2}-\d{2})/);
    // CRM list pages can still return out-of-range rows; keep only the requested month window.
    const orderDay = mDate ? mDate[1] : '';
    if (!orderDay || orderDay < monthStart || orderDay > todayYmd) continue;
    mtdOrders.push({
      orderId: c[0],
      user: c[1],
      studentId: c[2],
      ss: repMeta.name,
      team: repMeta.team,
      salesGroup: c[4],
      totalUsd: parseNumber(c[5]),
      payUsd: parseNumber(c[6]),
      packageContent: pkg,
      isUpgrade: /upgrade/i.test(pkg),
      orderTime,
      orderDay,
      payMethod: c[9],
      currency: c[10]
    });
  }

  return {
    bannerMtdUsd: mtdMatch ? parseNumber(mtdMatch[1]) : null,
    bannerMtdCount: mtdMatch ? parseInt(mtdMatch[2], 10) : null,
    bannerDayUsd: dayMatch ? parseNumber(dayMatch[1]) : null,
    bannerDayCount: dayMatch ? parseInt(dayMatch[2], 10) : null,
    pendingDeals,
    recentDealOrders,
    mtdOrders
  };
}

async function fetchCrmDutyRoster(cookieHeader, todayYmd) {
  const res = await fetchText('https://crm.51talkjr.com/Scheduled/schedule?userType=is', {
    headers: { Cookie: cookieHeader }
  });
  const todayCompact = todayYmd.replace(/-/g, '');
  const byRep = {};
  for (const r of ROSTER) {
    byRep[r.name] = { onDutyToday: false, amToday: false, pmToday: false, daysOnDuty: {} };
  }
  const re = /<input[^>]*type=["']?checkbox["']?[^>]*>/gi;
  let m;
  while ((m = re.exec(res.text)) !== null) {
    const tag = m[0];
    const nameM = tag.match(/name=["']?(\d{8}),(am|pm),(\d+),(\d+)["']?/i);
    const clsM = tag.match(/class=["']?([a-z0-9_-]+?)(\d{8})["']?/i);
    if (!nameM || !clsM) continue;
    const dateKey = nameM[1];
    const shift = nameM[2].toLowerCase();
    const repKey = clsM[1].toLowerCase();
    const checked = /\bchecked\b/i.test(tag);
    const rep = REP_BY_KEY[repKey];
    if (!rep) continue;
    if (!byRep[rep.name].daysOnDuty[dateKey]) {
      byRep[rep.name].daysOnDuty[dateKey] = { am: false, pm: false };
    }
    if (checked) {
      byRep[rep.name].daysOnDuty[dateKey][shift] = true;
      if (dateKey === todayCompact) {
        if (shift === 'am') byRep[rep.name].amToday = true;
        if (shift === 'pm') byRep[rep.name].pmToday = true;
        byRep[rep.name].onDutyToday = true;
      }
    }
  }
  const onDutyTodayCount = Object.values(byRep).filter(x => x.onDutyToday).length;
  return { todayCompact, onDutyTodayCount, byRep };
}

async function fetchCrmGlobalRanking(cookieHeader) {
  const res = await fetchText('https://crm.51talkjr.com/scStatistics/follow_order', {
    headers: { Cookie: cookieHeader }
  });
  const rows = extractTableRowsFromHtml(res.text);
  const top20 = [];
  for (const c of rows) {
    if (c.length < 8 || !/^\d+$/.test(c[0])) continue;
    top20.push({
      rank: parseInt(c[0], 10),
      ss: c[1],
      team: c[2],
      buyers: parseNumber(c[3]),
      orders: parseNumber(c[4]),
      cashUsd: parseNumber(c[12] || c[7] || c[5])
    });
    if (top20.length >= 25) break;
  }
  return top20;
}

async function fetchScrmPoolsAndLeads(token) {
  const qs = `appkey=midp&timestamp=${Date.now()}&langcode=en-US&tenant_id=1&product_id=5&position=SS&crm_user_id=4119820`;
  const headers = {
    token,
    authorization: token,
    'Content-Type': 'application/json'
  };

  // 1. Query group list
  const gl = await fetchJson(`https://igateway.51talkjr.com/talk_midplatform_workbench/backend/stu_manager/query_group_list?${qs}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      tenant_id: '1',
      biz_code: 'STUDENT_MANAGEMENT',
      job_code: 3,
      employee_id_list: EMP_IDS
    })
  });
  const groups = (gl.json && Array.isArray(gl.json.res)) ? gl.json.res : [];

  // 2. Query count for all pools in parallel
  const poolCounts = await Promise.all(groups.map(async g => {
    const gName = g.group_name || g.name || '';
    try {
      const cr = await fetchJson(`https://scrm-workbench.51talkjr.com/talk_midplatform_workbench/backend/stu_manager/query_group_count?${qs}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tenant_id: '1',
          job_code: 3,
          group_id: String(g.group_id),
          employee_id_list: EMP_IDS,
          group_name: gName
        })
      });
      return {
        groupId: String(g.group_id),
        name: gName,
        count: (cr.json && typeof cr.json.res === 'number') ? cr.json.res : parseNumber(cr.json && cr.json.res, 0)
      };
    } catch {
      return { groupId: String(g.group_id), name: gName, count: 0 };
    }
  }));

  const findGroupId = (namePart) => {
    const found = groups.find(g => ((g.group_name || g.name || '')).toLowerCase().includes(namePart.toLowerCase()));
    return found ? String(found.group_id) : null;
  };

  // 3. Query Upgrade-insidepool + NO fixed schedule priority lists + SOP Todo queue
  const STU_COLS = [
    'app.app_scrm_user_base_ovs.real_name',
    'app.app_scrm_user_base_ovs.user_id',
    'app.app_scrm_user_base_ovs.current_ss_account',
    'app.app_scrm_user_base_ovs.current_cc_account',
    'app.app_scrm_user_ext_ovs.last_ss_call_time',
    'app.app_scrm_user_lifecycle_detail_ovs.last_ss_call_connect_time',
    'app.app_scrm_user_ext_ovs.transaction_status',
    'app.app_scrm_user_ext_ovs.bind_num',
    'app.app_scrm_user_lifecycle_detail_ovs.first_order_deal_time',
    'app.app_scrm_user_ext_ovs.current_month_appoint_end_num',
    'app.app_scrm_user_ext_ovs.last_month_appoint_end_num',
    'app.app_scrm_user_ext_ovs.unused_class_hours',
    'app.app_scrm_user_ext_ovs.expire_time',
    'app.app_scrm_user_ext_ovs.lifecycle',
    'interface.crm_ovs.follow_up_note_content',
    'interface.crm_ovs.follow_up_note_time'
  ].join(',');

  async function fetchStuPage(groupId, current = 1, size = 50) {
    if (!groupId) return [];
    try {
      const r = await fetchJson(`https://scrm-workbench.51talkjr.com/talk_midplatform_workbench/backend/stu_manager/query_stu_list?${qs}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tenant_id: '1',
          job_code: 3,
          group_id: groupId,
          employee_id_list: EMP_IDS,
          current,
          size,
          result_column_str: STU_COLS
        })
      });
      return (r.json && r.json.res && Array.isArray(r.json.res.records)) ? r.json.res.records : [];
    } catch { return []; }
  }

  const upgGroupId = findGroupId('Upgrade-insidepool');
  const noFixedGroupId = findGroupId('NO fixed schedule');
  const expGroupId = findGroupId('Expiring-insidepool');

  const upgStu1 = await fetchStuPage(upgGroupId, 1, 50);
  const [noFixStu1, expStu1, sopTodosRes] = await Promise.all([
    fetchStuPage(noFixedGroupId, 1, 50),
    fetchStuPage(expGroupId, 1, 50),
    fetchJson(`https://igateway.51talkjr.com/talk_midplatform_workbench/backend/sop/query_toto_list?${qs}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        tenant_id: '1',
        employee_id_list: EMP_IDS,
        current: 1,
        size: 50
      })
    }).catch(() => ({ json: null }))
  ]);

  const mapStu = (s) => ({
    userId: String(s['app.app_scrm_user_base_ovs.user_id'] || s.user_id || s.stu_id || ''),
    realName: s['app.app_scrm_user_base_ovs.real_name'] || s.real_name || '',
    ss: s['app.app_scrm_user_base_ovs.current_ss_account'] || s.current_ss_account || '',
    unusedHours: parseNumber(s['app.app_scrm_user_ext_ovs.unused_class_hours'] ?? s.unused_class_hours, 0),
    bindNum: parseNumber(s['app.app_scrm_user_ext_ovs.bind_num'] ?? s.bind_num, 0),
    thisMonthClasses: parseNumber(s['app.app_scrm_user_ext_ovs.current_month_appoint_end_num'] ?? s.current_month_appoint_end_num, 0),
    lastMonthClasses: parseNumber(s['app.app_scrm_user_ext_ovs.last_month_appoint_end_num'] ?? s.last_month_appoint_end_num, 0),
    lastCallTime: s['app.app_scrm_user_ext_ovs.last_ss_call_time'] || s.last_ss_call_time || '-',
    lastConnectTime: s['app.app_scrm_user_lifecycle_detail_ovs.last_ss_call_connect_time'] || s.last_ss_call_connect_time || '-',
    expireTime: s['app.app_scrm_user_ext_ovs.expire_time'] || s.expire_time || '-',
    lifecycle: s['app.app_scrm_user_ext_ovs.lifecycle'] || '',
    note: s['interface.crm_ovs.follow_up_note_content'] || s.follow_up_note_content || ''
  });

  const sopTodoList = (sopTodosRes.json && sopTodosRes.json.res && (sopTodosRes.json.res.records || sopTodosRes.json.res.list)) || [];

  return {
    poolCounts,
    priorityLeads: {
      upgradeInsidePool: upgStu1.map(mapStu),
      noFixedSchedule: noFixStu1.map(mapStu),
      expiringInsidePool: expStu1.map(mapStu)
    },
    sopTodoCount: (sopTodosRes.json && sopTodosRes.json.res && (sopTodosRes.json.res.total || sopTodoList.length)) || 0,
    sopTodoSample: sopTodoList.slice(0, 50)
  };
}

function getOlapColNames(comp) {
  return (comp && Array.isArray(comp.columns))
    ? comp.columns.map(c => (c.cells && c.cells[0] && c.cells[0].value) ? String(c.cells[0].value) : '')
    : [];
}

function parseBiOlapPayload(rawOlapByBoard) {
  const out = {
    calls: { reps: [], details: [], summary: { totalCalls: 0, effectiveCalls: 0, effectiveRatePct: 0, totalMinutes: 0, activeRepsToday: 0 } },
    hosting: { globalKpis: {}, egssTeams: [], egssReps: [], egssSummary: { onDuty: 0, bound: 0, hosted: 0, contactAdd: 0, boundPct: 0, hostingPct: 0 } },
    zhuanjieshao: { totalSampled: 0, cohorts: [], topReferrers: [], pendingRewardsCount: 0 },
    paymentFailures: { pendingUsers: 0, reasonCount: 0, unmappedUsers: 0, reasons: [] },
    deposits: { orders: 0, packageUsd: 0, paidUsd: 0, balanceDueUsd: 0, balancePayCount: 0, ratioPct: 0, cohorts: [], dailyCurve: [] },
    installments: { summary: {}, currentMonth: {}, cohorts: [] },
    lensBi: { fixedTeacherLifecycle: [], m0m1Summary: {}, summary: {} }
  };

  // Flatten all OLAP components so caption-based matching never suffers from cross-board async timing
  const allComps = [];
  for (const [bKey, bVal] of Object.entries(rawOlapByBoard || {})) {
    for (const comp of (bVal && Array.isArray(bVal.olap) ? bVal.olap : [])) {
      allComps.push({ boardKey: bKey, comp, cols: getOlapColNames(comp) });
    }
  }

  // 1. Call Report (Summary + Details)
  const callSum = allComps.find(x => x.cols.includes('total_calls') && x.cols.includes('effective_calls'))?.comp;
  const callDet = allComps.find(x => x.cols.includes('unique_id') && x.cols.includes('bridge_duration'))?.comp;
  if (callSum && Array.isArray(callSum.values)) {
    let totC = 0, effC = 0, totM = 0;
    for (const row of callSum.values) {
      const vals = row.map(c => c.v);
      const repRaw = String(vals[1] || '').toLowerCase();
      const repMeta = REP_BY_KEY[repRaw];
      const calls = parseNumber(vals[6]);
      const eff = parseNumber(vals[7]);
      const effRate = parseNumber(vals[8]) * 100;
      const mins = parseNumber(vals[9]);
      const avgMin = parseNumber(vals[10]);
      totC += calls; effC += eff; totM += mins;
      out.calls.reps.push({
        team: repMeta ? repMeta.teamFull : String(vals[0] || '').replace('小组', ''),
        name: repMeta ? repMeta.name : vals[1],
        firstCall: vals[4] || vals[2] || '',
        lastCall: vals[5] || vals[3] || '',
        totalCalls: calls,
        effectiveCalls: eff,
        effectiveRatePct: Number(effRate.toFixed(1)),
        totalMinutes: mins,
        avgMinutes: Number(avgMin.toFixed(2))
      });
    }
    out.calls.summary = {
      totalCalls: totC,
      effectiveCalls: effC,
      effectiveRatePct: totC > 0 ? Number(((effC / totC) * 100).toFixed(1)) : 0,
      totalMinutes: totM,
      activeRepsToday: out.calls.reps.length
    };
  }
  if (callDet && Array.isArray(callDet.values)) {
    for (const row of callDet.values.slice(0, 30)) {
      const vals = row.map(c => c.v);
      out.calls.details.push({
        team: String(vals[0] || '').replace('小组', ''),
        ss: vals[1] || '',
        studentId: vals[2] || '',
        transcriptStatus: vals[3] || '',
        status: vals[5] || '',
        channel: vals[6] || '',
        time: vals[7] || '',
        durationSec: parseNumber(vals[9])
      });
    }
  }

  // 2. WA Hosting
  if (rawOlapByBoard.hosting && Array.isArray(rawOlapByBoard.hosting.olap)) {
    const tbl = rawOlapByBoard.hosting.olap.find(x => Array.isArray(x.rows) && x.rows.length > 5);
    const kpiCards = rawOlapByBoard.hosting.olap.filter(x => (!x.rows || x.rows.length === 0) && x.values && x.values[0]);
    if (kpiCards.length >= 2) {
      out.hosting.globalKpis = {
        egssCardPct: Number((parseNumber(kpiCards[4]?.values?.[0]?.[0]?.v) * 100).toFixed(1)),
        jossCardPct: Number((parseNumber(kpiCards[5]?.values?.[0]?.[0]?.v) * 100).toFixed(1))
      };
    }
    if (tbl) {
      const teamAgg = {};
      let duty = 0, bound = 0, hosted = 0, contactAdd = 0;
      for (let i = 0; i < tbl.rows.length; i++) {
        const rowCells = (tbl.rows[i].cells || []).map(c => c ? c.value : '');
        const vals = (tbl.values[i] || []).map(x => parseNumber(x && x.v));
        const teamStr = String(rowCells[0] || '');
        const repStr = String(rowCells[1] || '').toLowerCase();
        const repMeta = REP_BY_KEY[repStr];
        if (repMeta || /^ME-EGSS(01|05|10|13|30)/i.test(teamStr)) {
          const tCode = repMeta ? repMeta.teamFull : teamStr.replace('小组', '');
          const isSub = /小计|subtotal/i.test(repStr) || !repStr;
          if (!isSub && repMeta) {
            const onD = vals[0] || 0;
            const bnd = vals[1] || 0;
            const hst = vals[3] || 0;
            const cAdd = vals[5] || 0;
            duty += onD; bound += bnd; hosted += hst; contactAdd += cAdd;
            out.hosting.egssReps.push({
              team: tCode,
              name: repMeta.name,
              onDuty: onD,
              bound: bnd,
              hosted: hst,
              contactAdd: cAdd
            });
            if (!teamAgg[tCode]) teamAgg[tCode] = { team: tCode, onDuty: 0, bound: 0, hosted: 0, contactAdd: 0 };
            teamAgg[tCode].onDuty += onD;
            teamAgg[tCode].bound += bnd;
            teamAgg[tCode].hosted += hst;
            teamAgg[tCode].contactAdd += cAdd;
          }
        }
      }
      out.hosting.egssTeams = Object.values(teamAgg).map(t => ({
        ...t,
        boundPct: t.onDuty > 0 ? Number(((t.bound / t.onDuty) * 100).toFixed(1)) : 0,
        hostingPct: t.onDuty > 0 ? Number(((t.hosted / t.onDuty) * 100).toFixed(1)) : 0
      }));
      out.hosting.egssSummary = {
        onDuty: duty,
        bound,
        hosted,
        contactAdd,
        boundPct: duty > 0 ? Number(((bound / duty) * 100).toFixed(1)) : 0,
        hostingPct: duty > 0 ? Number(((hosted / duty) * 100).toFixed(1)) : (out.hosting.globalKpis.egssCardPct || 0)
      };
    }
  }

  // 3. Referral Pool (zhuanjieshao)
  const refComp = allComps.find(x => x.cols.includes('学员ID') && x.cols.includes('生命周期围场'))?.comp;
  if (refComp && Array.isArray(refComp.values)) {
    const cohortMap = {};
    let pendRewards = 0;
    for (const row of refComp.values) {
      const v = row.map(c => c.v);
      const cohort = v[1] || 'Unknown';
      if (!cohortMap[cohort]) cohortMap[cohort] = { cohort, count: 0, refReg: 0, refAttend: 0, refPaid: 0 };
      cohortMap[cohort].count += 1;
      cohortMap[cohort].refReg += parseNumber(v[4]);
      cohortMap[cohort].refAttend += parseNumber(v[5]);
      cohortMap[cohort].refPaid += parseNumber(v[6]);
      if (v[17]) pendRewards += 1;
      if (out.zhuanjieshao.topReferrers.length < 20) {
        out.zhuanjieshao.topReferrers.push({
          studentId: v[0], cohort, firstPayDate: v[2], checkinDays: parseNumber(v[3]),
          monthReg: parseNumber(v[4]), monthAttend: parseNumber(v[5]), monthPaid: parseNumber(v[6]),
          totalPaid: parseNumber(v[15]), ss: v[20], team: String(v[21] || '').replace('小组', '')
        });
      }
    }
    out.zhuanjieshao.totalSampled = refComp.values.length;
    out.zhuanjieshao.cohorts = Object.values(cohortMap);
    out.zhuanjieshao.pendingRewardsCount = pendRewards;
  }

  // 4. Payment Failure Win-back (caption-matched)
  const pfKpi = allComps.find(x => x.cols.includes('待挽回用户数'))?.comp;
  const pfBrk = allComps.find(x => x.cols.includes('reason') && x.cols.includes('stdt_id'))?.comp;
  if (pfKpi && pfKpi.values && pfKpi.values[0]) {
    out.paymentFailures.pendingUsers = parseNumber(pfKpi.values[0][0]?.v);
    out.paymentFailures.reasonCount = parseNumber(pfKpi.values[0][1]?.v);
    out.paymentFailures.unmappedUsers = parseNumber(pfKpi.values[0][2]?.v);
  }
  if (pfBrk && Array.isArray(pfBrk.values)) {
    out.paymentFailures.reasons = pfBrk.values.map(r => ({
      reason: r[0]?.v || 'Unknown',
      users: parseNumber(r[1]?.v),
      sharePct: Number((parseNumber(r[2]?.v) * 100).toFixed(1))
    }));
  }

  // 5. Deposit Balance Due (caption-matched)
  const depKpi = allComps.find(x => x.cols.includes('尾款需付金额') && !x.cols.includes('Student Cohort') && x.values && x.values[0] && parseNumber(x.values[0][0]?.v) > 0)?.comp;
  const depCrv = allComps.find(x => x.cols.includes('总订金_MTD'))?.comp;
  const depCoh = allComps.find(x => x.cols.includes('Student Cohort') && x.cols.includes('尾款需付金额'))?.comp;
  if (depCoh && Array.isArray(depCoh.values)) {
    out.deposits.cohorts = depCoh.values.map(r => ({
      cohort: r[0]?.v || '',
      orders: parseNumber(r[1]?.v),
      packageUsd: Number(parseNumber(r[2]?.v).toFixed(2)),
      paidUsd: Number(parseNumber(r[3]?.v).toFixed(2)),
      balanceDueUsd: Number(parseNumber(r[4]?.v).toFixed(2)),
      balancePayCount: parseNumber(r[5]?.v),
      ratioPct: Number((parseNumber(r[6]?.v) * 100).toFixed(1))
    }));
  }
  if (depKpi && depKpi.values && depKpi.values[0]) {
    const v = depKpi.values[0].map(c => parseNumber(c.v));
    out.deposits.orders = v[0];
    out.deposits.packageUsd = Number(v[1].toFixed(2));
    out.deposits.paidUsd = Number(v[2].toFixed(2));
    out.deposits.balanceDueUsd = Number(v[3].toFixed(2));
    out.deposits.balancePayCount = v[4];
    out.deposits.ratioPct = Number((v[5] * 100).toFixed(1));
  } else if (out.deposits.cohorts.length > 0) {
    out.deposits.orders = out.deposits.cohorts.reduce((s, c) => s + c.orders, 0);
    out.deposits.packageUsd = Number(out.deposits.cohorts.reduce((s, c) => s + c.packageUsd, 0).toFixed(2));
    out.deposits.paidUsd = Number(out.deposits.cohorts.reduce((s, c) => s + c.paidUsd, 0).toFixed(2));
    out.deposits.balanceDueUsd = Number(out.deposits.cohorts.reduce((s, c) => s + c.balanceDueUsd, 0).toFixed(2));
    out.deposits.balancePayCount = out.deposits.cohorts.reduce((s, c) => s + c.balancePayCount, 0);
    out.deposits.ratioPct = out.deposits.packageUsd > 0 ? Number(((out.deposits.paidUsd / out.deposits.packageUsd) * 100).toFixed(1)) : 0;
  }
  if (depCrv && Array.isArray(depCrv.values)) {
    out.deposits.dailyCurve = depCrv.values.map(r => ({
      day: r[0]?.v || '',
      dailyUsd: parseNumber(r[1]?.v),
      mtdUsd: parseNumber(r[2]?.v)
    }));
  }

  // 6. Installment Repayment (Historical S1 + Current Month)
  const instHist = allComps.find(x => x.cols.includes('自有分期S1订单数'))?.comp;
  const instCurr = allComps.find(x => x.cols[0] === '当月计划应还金额USD')?.comp;
  if (instHist && Array.isArray(instHist.values)) {
    const rowLabels = (instHist.rows || []).map(rw => (rw.cells || []).map(c => c ? c.value : '').join(' ').trim());
    instHist.values.forEach((rw, idx) => {
      const lbl = rowLabels[idx] || (idx === 0 ? 'TOTAL' : `Cohort ${idx}`);
      const obj = {
        cohort: lbl || 'TOTAL',
        plans: parseNumber(rw[0]?.v),
        totalUsd: parseNumber(rw[1]?.v),
        collectedUsd: parseNumber(rw[2]?.v),
        totalRecoveryPct: Number((parseNumber(rw[3]?.v) * 100).toFixed(1)),
        dueUsd: parseNumber(rw[4]?.v),
        mtdDuePct: Number((parseNumber(rw[5]?.v) * 100).toFixed(1))
      };
      if (idx === 0 || instHist.rows?.[idx]?.total) out.installments.summary = obj;
      else out.installments.cohorts.push(obj);
    });
  }
  if (instCurr && instCurr.values && instCurr.values[0]) {
    const v = instCurr.values[0].map(c => parseNumber(c.v));
    out.installments.currentMonth = {
      scheduledDueUsd: v[0],
      paidUsd: v[1],
      unpaidUsd: v[2],
      repayRatePct: Number((v[3] * 100).toFixed(1)),
      overdueUnpaidUsd: v[4]
    };
  }

  // 7. SA-SSdata (Lens BI Live)
  const ftLife = allComps.find(x => x.cols.includes('学员生命周期') && x.cols.includes('绑定固定计划学员占比'))?.comp;
  const m0m1 = allComps.find(x => !x.cols.includes('学员生命周期') && x.cols.includes('绑定固定计划学员占比') && x.cols.includes('当前固定计划绑定老师数'))?.comp;
  const lensSum = allComps.find(x => x.cols.includes('basic_cash_target_usd'))?.comp;
  if (ftLife && Array.isArray(ftLife.values)) {
    out.lensBi.fixedTeacherLifecycle = ftLife.values.map(r => ({
      lifecycle: r[0]?.v || '',
      stuNum: parseNumber(r[1]?.v),
      participatingPct: Number((parseNumber(r[2]?.v) * 100).toFixed(1)),
      gt3TeachersPct: Number((parseNumber(r[3]?.v) * 100).toFixed(1)),
      bindingTeacherAmt: parseNumber(r[4]?.v)
    }));
  }
  if (m0m1 && m0m1.values && m0m1.values[0]) {
    const v = m0m1.values[0];
    out.lensBi.m0m1Summary = {
      stuNum: parseNumber(v[0]?.v),
      participatingPct: Number((parseNumber(v[1]?.v) * 100).toFixed(1)),
      gt3Pct: Number((parseNumber(v[2]?.v) * 100).toFixed(1)),
      bindingTeachers: parseNumber(v[3]?.v)
    };
  }
  if (lensSum && lensSum.values && lensSum.values[0]) {
    const v = lensSum.values[0];
    out.lensBi.summary = {
      cash: parseNumber(v[0]?.v, null),
      refund: parseNumber(v[1]?.v, 0),
      netCash: parseNumber(v[2]?.v, null),
      contracts: parseNumber(v[3]?.v, null),
      cashTarget: parseNumber(v[5]?.v, 173541),
      contractsTarget: Math.round(parseNumber(v[6]?.v, 204))
    };
  }

  return out;
}

async function fetchLive8BiBoardsViaChrome(token) {
  const puppeteer = require(PUPPETEER_PATH);
  cleanChromeLockfiles();
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: 'new',
    userDataDir: PROFILE_DIR,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1920,1080']
  });
  const capturedByBoard = {};
  const waitMap = {
    call: 7000,
    hosting: 7000,
    zhuanjieshao: 7000,
    EnglishClub: 7000,
    'SA-SSdata': 12000,
    installment_repay: 7500,
    PaymentFailure_winback_SS: 7500,
    Deposit: 7500
  };
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1920, height: 1080 });
    const cdp = await page.target().createCDPSession();
    await cdp.send('Network.enable');
    const cdpRequests = {};
    let activeBoardKey = null;

    cdp.on('Network.requestWillBeSent', (params) => {
      if (!activeBoardKey) return;
      if (params.request.url.includes('/api/v2/olap/query') && !params.request.url.includes('ForMultiEnum')) {
        cdpRequests[params.requestId] = { url: params.request.url, boardKey: activeBoardKey };
      }
    });
    cdp.on('Network.loadingFinished', async (params) => {
      const reqMeta = cdpRequests[params.requestId];
      if (!reqMeta) return;
      const bKey = reqMeta.boardKey;
      try {
        const bodyRes = await cdp.send('Network.getResponseBody', { requestId: params.requestId });
        const j = JSON.parse(bodyRes.body);
        if (!capturedByBoard[bKey]) capturedByBoard[bKey] = { olap: [] };
        const compId = j.data?.performanceInfo?.componentId;
        const item = {
          componentId: compId || `comp_${capturedByBoard[bKey].olap.length}`,
          cubeId: j.data?.performanceInfo?.cubeId,
          reportId: j.data?.performanceInfo?.reportId,
          columns: j.data?.value?.columns || [],
          rows: j.data?.value?.rows || [],
          values: j.data?.value?.values || []
        };
        const idx = compId ? capturedByBoard[bKey].olap.findIndex(x => x.componentId === compId) : -1;
        if (idx >= 0) capturedByBoard[bKey].olap[idx] = item;
        else capturedByBoard[bKey].olap.push(item);
      } catch {}
    });

    for (const [boardKey, worksId] of Object.entries(QUICKBI_PAGES)) {
      await page.goto('about:blank').catch(() => {});
      await sleep(250);
      activeBoardKey = boardKey;
      if (!capturedByBoard[boardKey]) capturedByBoard[boardKey] = { olap: [], fetchedAt: new Date().toISOString() };
      const tRes = await fetchJson(
        `https://igateway.51talkjr.com/talk_midplatform_auth_center/backend/quickbi/ticket?appkey=midp&timestamp=${Date.now()}&langcode=zh-CN&tenant_id=1&product_id=5&position=SS&crm_user_id=4119820&works_id=${worksId}`,
        { headers: { token, authorization: token } }
      );
      const ticket = tRes.json && tRes.json.res && tRes.json.res.ticket;
      if (!ticket) continue;
      const biUrl = `https://bi.aliyuncs.com/token3rd/dashboard/view/pc.htm?pageId=${worksId}&accessTicket=${ticket}&qbi_version_param=1`;
      await page.goto(biUrl, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(() => {});
      await sleep(Math.max(9000, waitMap[boardKey] || 9000));
      if (boardKey === 'hosting') {
        await page.evaluate(() => {
          const el = Array.from(document.querySelectorAll('.ant-tabs-tab, [class*="tab-item"], [role="tab"]'))
            .find(e => (e.innerText || '').trim() === 'EGSS');
          if (el) el.click();
        }).catch(() => {});
        await sleep(4500);
      } else if (boardKey === 'call') {
        await page.evaluate(() => {
          const el = Array.from(document.querySelectorAll('.ant-tabs-tab, [class*="tab-item"], [role="tab"]'))
            .find(e => (e.innerText || '').trim() === 'Details');
          if (el) el.click();
        }).catch(() => {});
        await sleep(3500);
      }
    }
    activeBoardKey = null;
    await page.close().catch(() => {});
  } finally {
    await browser.close().catch(() => {});
  }

  const totalOlap = Object.values(capturedByBoard).reduce((s, b) => s + (b.olap ? b.olap.length : 0), 0);
  if (totalOlap > 0) {
    let prevBoards = {};
    if (fs.existsSync(BI_CACHE_FILE)) {
      try { prevBoards = JSON.parse(fs.readFileSync(BI_CACHE_FILE, 'utf8')).boards || {}; } catch {}
    } else if (fs.existsSync(FALLBACK_BI_OLAP)) {
      try { prevBoards = JSON.parse(fs.readFileSync(FALLBACK_BI_OLAP, 'utf8')) || {}; } catch {}
    }
    const mergedBoards = { ...prevBoards };
    for (const [k, v] of Object.entries(capturedByBoard)) {
      if (v && Array.isArray(v.olap) && v.olap.length > 0) {
        mergedBoards[k] = v;
      }
    }
    fs.writeFileSync(BI_CACHE_FILE, JSON.stringify({
      fetchedAt: getEgyptDateParts().timestamp,
      boards: mergedBoards
    }, null, 2));
    return mergedBoards;
  }
  return {};
}

async function runExcelExtractorIfNeeded(forceExcel) {
  let needRun = forceExcel || !fs.existsSync(EXCEL_PARSED_FILE);
  if (!needRun) {
    const stat = fs.statSync(EXCEL_PARSED_FILE);
    if ((Date.now() - stat.mtimeMs) > 10 * 60 * 1000) needRun = true;
  }
  if (needRun && fs.existsSync(EXCEL_SCRIPT)) {
    try {
      await execFileAsync('python', [EXCEL_SCRIPT], { timeout: 60000 });
    } catch (e) {
      console.warn('[Sync] Excel extractor warning:', e.message);
    }
  }
  if (fs.existsSync(EXCEL_PARSED_FILE)) {
    return readJsonFileSafe(EXCEL_PARSED_FILE, {}) || {};
  }
  return {};
}

function buildRecommendations({ kpis, reps, upgradeTotal, upgradeBase, daysRemaining, snapshotStamp }) {
  const recs = [];
  const diffRaw = Number(kpis.sectorAchPct) - Number(kpis.expectedPctByToday);
  const diffPp = Number.isFinite(diffRaw) ? Number(diffRaw.toFixed(1)) : 0;
  if (diffPp >= 0) {
    recs.push({
      type: 'success',
      icon: '🟢',
      title: `Sector AHEAD of Pace (+${diffPp}pp)`,
      detail: `MTD Cash $${Math.round(kpis.totalCash).toLocaleString()} (${kpis.sectorAchPct.toFixed(1)}%) beats Day ${kpis.dayOfMonth} benchmark ${kpis.expectedPctByToday.toFixed(1)}%. Keep closing!`,
      time: snapshotStamp
    });
  } else {
    recs.push({
      type: 'danger',
      icon: '🔴',
      title: `Pacing Gap (${diffPp}pp vs Day ${kpis.dayOfMonth})`,
      detail: `MTD Cash $${Math.round(kpis.totalCash).toLocaleString()} (${kpis.sectorAchPct.toFixed(1)}%) vs Day ${kpis.dayOfMonth} expected ${kpis.expectedPctByToday.toFixed(1)}%. Need $${Math.round(kpis.dailyPaceNeeded).toLocaleString()}/day across ${daysRemaining} days left.`,
      time: snapshotStamp
    });
  }

  const sortedByAch = [...reps].sort((a, b) => a.officialAch - b.officialAch);
  const bottomReps = sortedByAch.slice(0, 5).map(r => `${r.name} (${r.officialAch.toFixed(1)}%)`).join(', ');
  recs.push({
    type: 'action',
    icon: '📋',
    title: 'Priority Coaching Focus (Lowest Ach%)',
    detail: `${bottomReps}. Review pending deals, uncovered leads, and daily call efficiency.`,
    time: snapshotStamp
  });

  const topStars = [...reps].sort((a, b) => b.cash - a.cash || b.officialAch - a.officialAch).slice(0, 3).filter(r => r.cash > 0);
  if (topStars.length > 0) {
    recs.push({
      type: 'success',
      icon: '⭐',
      title: `Top ${topStars.length} Revenue Leaders MTD`,
      detail: topStars.map(r => `${r.name} ($${Math.round(r.cash).toLocaleString()} | ${r.officialAch.toFixed(1)}%)`).join(', ') + '.',
      time: snapshotStamp
    });
  }

  const upgGoal20 = Math.ceil(upgradeBase * 0.20);
  const upgGap = Math.max(0, upgGoal20 - upgradeTotal);
  const upgRate = upgradeBase > 0 ? ((upgradeTotal / upgradeBase) * 100).toFixed(1) : '0.0';
  recs.push({
    type: upgGap === 0 ? 'success' : 'action',
    icon: '🎯',
    title: upgGap === 0 ? 'Upgrade M2 20% Goal Achieved!' : `Upgrade M2: Need ${upgGap} more renewals (20% Goal)`,
    detail: `Current M-2 Cumulative: ${upgradeTotal}/${upgradeBase} (${upgRate}%). 20% target = ${upgGoal20} (18% floor = ${Math.ceil(upgradeBase * 0.18)}).`,
    time: snapshotStamp
  });

  if (kpis.unprocessedCount > 0) {
    recs.push({
      type: 'action',
      icon: '⏳',
      title: `${kpis.unprocessedCount} Unprocessed Orders ($${Math.round(kpis.unprocessedUsd).toLocaleString()})`,
      detail: `Active orders in CRM deal_order_new awaiting processing/confirmation. Clear immediately to lock revenue!`,
      time: snapshotStamp
    });
  }

  return recs;
}

async function runLiveSync({ mode = 'fast', forceExcel = false } = {}) {
  const startedAt = Date.now();
  const dateInfo = getEgyptDateParts();
  let auth = loadSessionAuth();
  const validity = await testAuthValidity(auth);
  if (!validity.scrmOk || !validity.crmOk) {
    console.log('[Sync] Refreshing CRM/SCRM auth via headless Chrome...');
    auth = await refreshAuthViaHeadlessChrome();
  }

  // Parallel Core Live CRM & SCRM + Excel + Optional Full QuickBI
  const tasks = [
    fetchCrmGroupFollowOrder(auth.crmCookieHeader, null, null),
    fetchCrmGroupFollowOrder(auth.crmCookieHeader, dateInfo.ymd, dateInfo.ymd),
    fetchCrmGroupFollowOrder(auth.crmCookieHeader, dateInfo.yesterday, dateInfo.yesterday),
    fetchCrmPendingAndOrders(auth.crmCookieHeader, dateInfo.monthStart, dateInfo.ymd),
    fetchCrmDutyRoster(auth.crmCookieHeader, dateInfo.ymd),
    fetchCrmGlobalRanking(auth.crmCookieHeader),
    fetchScrmPoolsAndLeads(auth.token),
    runExcelExtractorIfNeeded(forceExcel)
  ];

  const [crmMtd, crmToday, crmYesterday, ordersInfo, dutyRoster, globalRank, scrmData, excelData] = await Promise.all(tasks);

  let rawBiBoards = {};
  let biFetchedAt = dateInfo.timestamp;
  const cacheExists = fs.existsSync(BI_CACHE_FILE);
  const cacheAgeMin = cacheExists ? (Date.now() - fs.statSync(BI_CACHE_FILE).mtimeMs) / 60000 : Infinity;

  if (mode === 'full' || (!cacheExists && !fs.existsSync(FALLBACK_BI_OLAP))) {
    try {
      rawBiBoards = await fetchLive8BiBoardsViaChrome(auth.token);
      biFetchedAt = getEgyptDateParts().timestamp;
    } catch (e) {
      console.warn('[Sync] QuickBI full fetch warning:', e.message);
    }
  }
  if (Object.keys(rawBiBoards).length === 0) {
    if (cacheExists) {
      const c = JSON.parse(fs.readFileSync(BI_CACHE_FILE, 'utf8'));
      rawBiBoards = c.boards || {};
      biFetchedAt = c.fetchedAt || biFetchedAt;
    } else if (fs.existsSync(FALLBACK_BI_OLAP)) {
      rawBiBoards = JSON.parse(fs.readFileSync(FALLBACK_BI_OLAP, 'utf8'));
      biFetchedAt = dateInfo.timestamp;
      fs.writeFileSync(BI_CACHE_FILE, JSON.stringify({ fetchedAt: biFetchedAt, boards: rawBiBoards }, null, 2));
    }
  }
  // Backfill any empty board from verified baseline all_8_bi_olap.json if a cold QuickBI board didn't return OLAP
  if (fs.existsSync(FALLBACK_BI_OLAP)) {
    try {
      const fb = JSON.parse(fs.readFileSync(FALLBACK_BI_OLAP, 'utf8'));
      for (const [bk, bv] of Object.entries(fb)) {
        if (!rawBiBoards[bk] || !Array.isArray(rawBiBoards[bk].olap) || rawBiBoards[bk].olap.length === 0) {
          if (bv && Array.isArray(bv.olap) && bv.olap.length > 0) rawBiBoards[bk] = bv;
        }
      }
    } catch {}
  }

  const biParsed = parseBiOlapPayload(rawBiBoards);

  // Lookup maps from live data
  const mtdRepMap = Object.fromEntries(crmMtd.repRows.map(r => [r.name, r]));
  const todayRepMap = Object.fromEntries(crmToday.repRows.map(r => [r.name, r]));
  const yestRepMap = Object.fromEntries(crmYesterday.repRows.map(r => [r.name, r]));
  const callRepMap = Object.fromEntries(biParsed.calls.reps.map(r => [r.name, r]));
  const hostingRepMap = Object.fromEntries(biParsed.hosting.egssReps.map(r => [r.name, r]));

  const excelUpgByName = {};
  (excelData.upgrade || []).forEach(u => { excelUpgByName[u.name.toLowerCase()] = u; });
  // Official MENA M2 Base file overrides Lens-derived upgradeBase when present.
  // Source: leads/upgrade_base/official_upgrade_base_map.json (DingTalk MENA M2 Base *.xlsx).
  try {
    const mapPath = path.join(DASH_DIR, 'leads', 'upgrade_base', 'official_upgrade_base_map.json');
    if (fs.existsSync(mapPath)) {
      const rawMap = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
      const counts = rawMap.counts || rawMap;
      for (const [k, v] of Object.entries(counts)) {
        const key = String(k).toLowerCase();
        const base = Number(v);
        if (!Number.isFinite(base) || base < 0) continue;
        if (!excelUpgByName[key]) excelUpgByName[key] = { name: k, upgradeM2: 0, upgradeBase: base };
        else excelUpgByName[key].upgradeBase = base;
      }
    }
  } catch (e) {
    console.warn('[Sync] official upgrade base map overlay skipped:', e.message);
  }
  const excelLensTargets = excelData.repTargetsFromLens || {};
  const m2Window = getM2FirstPackageWindow(dateInfo);
  const existingSnapshotForBase = (!Array.isArray(excelData.upgradeStudents) || excelData.upgradeStudents.length === 0)
    ? readJsonFileSafe(SNAPSHOT_JSON, null)
    : null;
  const upgradeStudentsSource = (Array.isArray(excelData.upgradeStudents) && excelData.upgradeStudents.length > 0)
    ? excelData.upgradeStudents
    : ((existingSnapshotForBase && Array.isArray(existingSnapshotForBase.upgradeBaseStudents)) ? existingSnapshotForBase.upgradeBaseStudents : []);

  const rosterRepByLower = Object.fromEntries(ROSTER.map(r => [r.name.toLowerCase(), r.name]));
  const firstPurchaseByStudentId = new Map();
  const excelUpgStudentsByRep = {};
  const excelQualifiedByRep = {};
  const m2ExclusionsMap = new Map();

  function recordM2Exclusion({ rep, studentId, source, rawFirstPurchase, firstPkgYmd, reason }) {
    const sid = String(studentId || '').trim() || '(missing)';
    const key = `${rep}|${sid}`;
    const existing = m2ExclusionsMap.get(key);
    if (existing) {
      if (!existing.sources.includes(source)) existing.sources.push(source);
      if (!existing.firstPkgDisplay && (firstPkgYmd || rawFirstPurchase)) {
        existing.firstPkgDisplay = firstPkgYmd || rawFirstPurchase;
      }
      return;
    }
    m2ExclusionsMap.set(key, {
      rep,
      studentId: sid,
      sources: [source],
      firstPkgDisplay: firstPkgYmd || rawFirstPurchase || 'MISSING',
      reason
    });
  }

  for (const stu of upgradeStudentsSource) {
    const sid = String(stu.StudentID || '').trim();
    const rawFirst = String(stu.FirstPurchaseDay || '').trim();
    const firstPkgYmd = normalizeFirstPurchaseYmd(rawFirst);
    const repRaw = String(stu.Representative || '').trim();
    const canonicalRep = rosterRepByLower[repRaw.toLowerCase()] || repRaw;
    if (sid) {
      const prev = firstPurchaseByStudentId.get(sid);
      if (!prev || (!prev.firstPkgYmd && firstPkgYmd)) {
        firstPurchaseByStudentId.set(sid, {
          studentId: sid,
          rep: canonicalRep,
          rawFirstPurchase: rawFirst,
          firstPkgYmd
        });
      }
    }
    if (Number(stu.UpgradeM2) === 1 && canonicalRep) {
      const repKey = canonicalRep.toLowerCase();
      if (!excelUpgStudentsByRep[repKey]) excelUpgStudentsByRep[repKey] = [];
      excelUpgStudentsByRep[repKey].push({ sid, rawFirst, firstPkgYmd });
      if (!firstPkgYmd) {
        recordM2Exclusion({
          rep: canonicalRep,
          studentId: sid,
          source: 'Excel',
          rawFirstPurchase: rawFirst,
          firstPkgYmd: '',
          reason: 'missing first-package date'
        });
      } else if (firstPkgYmd >= m2Window.start && firstPkgYmd <= m2Window.end) {
        if (!excelQualifiedByRep[repKey]) excelQualifiedByRep[repKey] = new Set();
        if (sid) excelQualifiedByRep[repKey].add(sid);
        else {
          recordM2Exclusion({
            rep: canonicalRep,
            studentId: sid,
            source: 'Excel',
            rawFirstPurchase: rawFirst,
            firstPkgYmd,
            reason: 'missing studentId for Excel UpgradeM2=1 row'
          });
        }
      } else {
        recordM2Exclusion({
          rep: canonicalRep,
          studentId: sid,
          source: 'Excel',
          rawFirstPurchase: rawFirst,
          firstPkgYmd,
          reason: `first-package date ${firstPkgYmd} outside M-2 window ${m2Window.start}..${m2Window.end}`
        });
      }
    }
  }

  // Build order-based metadata per rep (last deal, MTD upgrades from package names, daily timeline)
  const ordersByRep = {};
  const timelineByDay = {};
  for (const ord of ordersInfo.mtdOrders) {
    if (!ordersByRep[ord.ss]) ordersByRep[ord.ss] = [];
    ordersByRep[ord.ss].push(ord);

    if (!timelineByDay[ord.orderDay]) {
      timelineByDay[ord.orderDay] = { cash: 0, contracts: 0, reps: {} };
    }
    timelineByDay[ord.orderDay].cash += ord.payUsd;
    timelineByDay[ord.orderDay].contracts += 1;
    if (!timelineByDay[ord.orderDay].reps[ord.ss]) {
      timelineByDay[ord.orderDay].reps[ord.ss] = { cash: 0, contracts: 0 };
    }
    timelineByDay[ord.orderDay].reps[ord.ss].cash += ord.payUsd;
    timelineByDay[ord.orderDay].reps[ord.ss].contracts += 1;
  }

  // Build individual reps array (100% live!)
  const reps = ROSTER.map(meta => {
    const mtd = mtdRepMap[meta.name] || { buyers: 0, orders: 0, renewalCash: 0, refSignups: 0, refPaid: 0, refCash: 0, renewStudents: 0, perCapita: 0 };
    const tdy = todayRepMap[meta.name] || { buyers: 0, renewalCash: 0 };
    const yst = yestRepMap[meta.name] || { buyers: 0, renewalCash: 0 };
    const upgEx = excelUpgByName[meta.name.toLowerCase()] || { upgradeM2: 0, upgradeBase: 0, poolUpgRenew: 0 };
    const lensT = excelLensTargets[meta.opName] || excelLensTargets[meta.name] || {};
    // Prefer ROSTER sheet targets; fall back to Lens only when roster target is unset.
    const target = CASH_TARGETS_PENDING
      ? 0
      : (meta.target > 0
        ? meta.target
        : ((lensT.cashTarget && lensT.cashTarget > 0) ? Math.round(lensT.cashTarget * 100) / 100 : 0));
    const contractsTarget = CASH_TARGETS_PENDING
      ? 0
      : ((lensT.contractsTarget && lensT.contractsTarget > 0) ? lensT.contractsTarget : Math.max(1, Math.round(target / 850)));

    const cash = Math.round(mtd.renewalCash);
    const contracts = mtd.buyers;
    const officialAch = target > 0 ? Number(((cash / target) * 100).toFixed(1)) : 0;

    // Upgrade M2 count: cross-check Lens Student_detail + live CRM Upgrade orders in current month,
    // strictly qualified by M-2 calendar month first-package window (e.g. Dec 2026 -> 2026-10-01..2026-10-31).
    const repOrders = (ordersByRep[meta.name] || [])
      .filter(o => o.orderDay && o.orderDay >= dateInfo.monthStart && o.orderDay <= dateInfo.ymd)
      .sort((a, b) => (b.orderDay || '').localeCompare(a.orderDay || '') || (b.orderTime || '').localeCompare(a.orderTime || ''));
    const crmUpgOrders = repOrders.filter(o => o.isUpgrade);
    const crmUpgOrdersRaw = crmUpgOrders.length;
    const crmUpgAllDistinctIds = new Set();
    const crmUpgQualifiedIds = new Set();
    for (const o of crmUpgOrders) {
      const sid = String(o.studentId || '').trim();
      if (!sid) {
        recordM2Exclusion({
          rep: meta.name,
          studentId: '',
          source: 'CRM',
          rawFirstPurchase: '',
          firstPkgYmd: '',
          reason: 'missing studentId and first-package date'
        });
        continue;
      }
      crmUpgAllDistinctIds.add(sid);
      const stuInfo = firstPurchaseByStudentId.get(sid);
      const firstPkgYmd = stuInfo ? stuInfo.firstPkgYmd : '';
      const rawFirst = stuInfo ? stuInfo.rawFirstPurchase : '';
      if (!firstPkgYmd) {
        recordM2Exclusion({
          rep: meta.name,
          studentId: sid,
          source: 'CRM',
          rawFirstPurchase: rawFirst,
          firstPkgYmd: '',
          reason: 'missing first-package date'
        });
      } else if (firstPkgYmd >= m2Window.start && firstPkgYmd <= m2Window.end) {
        crmUpgQualifiedIds.add(sid);
      } else {
        recordM2Exclusion({
          rep: meta.name,
          studentId: sid,
          source: 'CRM',
          rawFirstPurchase: rawFirst,
          firstPkgYmd,
          reason: `first-package date ${firstPkgYmd} outside M-2 window ${m2Window.start}..${m2Window.end}`
        });
      }
    }
    const crmUpgAllDistinctStudents = crmUpgAllDistinctIds.size;
    const crmUpgDistinctStudents = crmUpgQualifiedIds.size;
    const excelRawSheetCount = Math.max(upgEx.upgradeM2 || 0, upgEx.poolUpgRenew || 0);
    const repKeyLower = meta.name.toLowerCase();
    const excelIdentifiableRows = excelUpgStudentsByRep[repKeyLower] || [];
    const excelQualifiedCount = excelQualifiedByRep[repKeyLower] ? excelQualifiedByRep[repKeyLower].size : 0;
    const excelUnverifiableGap = Math.max(0, excelRawSheetCount - excelIdentifiableRows.length);
    const excelUpgradeM2 = excelQualifiedCount;
    // Universal rule: max(Excel/SCRM, CRM distinct paid upgrade students) AFTER both sides are first-package-filtered.
    const upgradeM2 = Math.max(excelUpgradeM2, crmUpgDistinctStudents);
    const normalRenewals = Math.max(0, contracts - upgradeM2);
    const upgradeBase = upgEx.upgradeBase || 0;

    let lastDealDate = '-';
    let lastDealDays = null;
    let lastDealStudent = '';
    if (repOrders.length > 0) {
      const latest = repOrders[0];
      lastDealStudent = latest.studentId;
      lastDealDays = daysSinceYmd(dateInfo.ymd, latest.orderDay);
      lastDealDate = formatOrderDayLabel(latest.orderDay) || latest.orderDay;
    }

    const callStat = callRepMap[meta.name] || null;
    const hostStat = hostingRepMap[meta.name] || null;
    const dutyStat = dutyRoster.byRep[meta.name] || { onDutyToday: false, amToday: false, pmToday: false };

    return {
      name: meta.name,
      opName: meta.opName,
      team: meta.team,
      teamFull: meta.teamFull,
      empId: meta.empId,
      cash,
      refund: 0,
      target: Math.round(target),
      exactTarget: target,
      contracts,
      orders: mtd.orders,
      contractsTarget,
      officialAch,
      todayCash: Math.round(tdy.renewalCash),
      todayContracts: tdy.buyers,
      yesterdayCash: Math.round(yst.renewalCash),
      yesterdayContracts: yst.buyers,
      upgradeM2,
      crmUpgradeOrders: crmUpgDistinctStudents,
      crmUpgradeOrdersRaw: crmUpgOrdersRaw,
      crmUpgradeAllDistinct: crmUpgAllDistinctStudents,
      excelUpgradeM2,
      excelRawSheetCount,
      excelIdentifiableUpgradeCount: excelIdentifiableRows.length,
      excelUnverifiableGap,
      normalRenewals,
      upgradeBase,
      upgradeGoal20: Math.ceil(upgradeBase * 0.20),
      upgradeGoal18: Math.ceil(upgradeBase * 0.18),
      poolRenewals: upgradeM2,
      refSignups: mtd.refSignups || 0,
      refPaid: mtd.refPaid || 0,
      refCash: mtd.refCash || 0,
      perCapita: Math.round(mtd.perCapita || (contracts > 0 ? cash / contracts : 0)),
      lastDealDays: lastDealDays === null ? '—' : lastDealDays,
      lastDealDate: lastDealDate === '-' ? 'No Deal Yet MTD' : lastDealDate,
      lastDealStudent,
      onDutyToday: dutyStat.onDutyToday || (callStat && callStat.totalCalls > 0) || (hostStat && hostStat.onDuty > 0),
      scheduledToday: dutyStat.onDutyToday,
      amToday: dutyStat.amToday,
      pmToday: dutyStat.pmToday,
      callsToday: callStat ? callStat.totalCalls : 0,
      effectiveCallsToday: callStat ? callStat.effectiveCalls : 0,
      effectiveCallRatePct: callStat ? callStat.effectiveRatePct : 0,
      talkMinutesToday: callStat ? callStat.totalMinutes : 0,
      waHosted: hostStat ? hostStat.hosted : 0,
      waBound: hostStat ? hostStat.bound : 0
    };
  });

  // Aggregate Small Teams strictly from active reps + sort descending by Achievement % (AGENTS.md Rule 2)
  const officialTeamsData = {};
  const teamLeaderboard = [];
  for (const [tCode, tMeta] of Object.entries(TEAM_META)) {
    const tReps = reps.filter(r => r.team === tCode);
    const cash = tReps.reduce((s, r) => s + r.cash, 0);
    const target = Math.round(tReps.reduce((s, r) => s + r.exactTarget, 0));
    const contracts = tReps.reduce((s, r) => s + r.contracts, 0);
    const todayCash = tReps.reduce((s, r) => s + r.todayCash, 0);
    const todayContracts = tReps.reduce((s, r) => s + r.todayContracts, 0);
    const yesterdayCash = tReps.reduce((s, r) => s + r.yesterdayCash, 0);
    const yesterdayContracts = tReps.reduce((s, r) => s + r.yesterdayContracts, 0);
    const ach = target > 0 ? Number(((cash / target) * 100).toFixed(1)) : 0;
    // December roster: team totals are the strict sum of the roster reps (CRM's own team grouping may still reflect the old distribution)
    const finalCash = cash;
    const finalContracts = contracts;
    const finalAch = ach;

    officialTeamsData[tCode] = {
      gross: finalCash,
      refund: 0,
      cash: finalCash,
      target,
      contracts: finalContracts,
      officialAch: finalAch,
      todayCash,
      todayContracts,
      yesterdayCash,
      yesterdayContracts
    };
    teamLeaderboard.push({
      team: tCode,
      teamFull: tMeta.full,
      leader: tMeta.leader,
      repCount: tReps.length,
      cash: finalCash,
      target,
      contracts: finalContracts,
      officialAch: finalAch,
      todayCash,
      todayContracts
    });
  }
  teamLeaderboard.sort((a, b) => b.officialAch - a.officialAch || b.cash - a.cash);

  // Sector Totals
  const totalCash = Object.values(officialTeamsData).reduce((s, t) => s + t.cash, 0);
  const totalTarget = Math.round(reps.reduce((s, r) => s + r.exactTarget, 0));
  const totalContracts = Object.values(officialTeamsData).reduce((s, t) => s + t.contracts, 0);
  const contractsTarget = CASH_TARGETS_PENDING ? 0 : ((biParsed.lensBi.summary && biParsed.lensBi.summary.contractsTarget) || (excelData.lensSummary && excelData.lensSummary.basicEnrollmentTarget) || 204);
  const sectorAchPct = totalTarget > 0 ? Number(((totalCash / totalTarget) * 100).toFixed(2)) : 0;
  const contractsAchPct = contractsTarget > 0 ? Number(((totalContracts / contractsTarget) * 100).toFixed(1)) : 0;
  const avgTicket = totalContracts > 0 ? Math.round(totalCash / totalContracts) : 0;
  const cashRemaining = Math.max(0, totalTarget - totalCash);
  const daysRemaining = Math.max(1, dateInfo.daysInMonth - dateInfo.day + 1);
  const dailyPaceNeeded = cashRemaining > 0 ? Math.round(cashRemaining / daysRemaining) : 0;
  const expectedPctByToday = Number(((dateInfo.day / dateInfo.daysInMonth) * 100).toFixed(1));
  const todayCashTotal = reps.reduce((s, r) => s + r.todayCash, 0);
  const todayContractsTotal = reps.reduce((s, r) => s + r.todayContracts, 0);
  const yesterdayCashTotal = reps.reduce((s, r) => s + r.yesterdayCash, 0);
  const yesterdayContractsTotal = reps.reduce((s, r) => s + r.yesterdayContracts, 0);
  const totalPoolStudents = (scrmData.poolCounts.find(p => p.name.toUpperCase() === 'TOTAL') || {}).count || 0;
  const activeOnDutyCount = reps.filter(r => r.onDutyToday).length;
  const unprocessedUsd = Number(ordersInfo.pendingDeals.reduce((s, d) => s + d.payUsd, 0).toFixed(2));

  const upgradeTotal = reps.reduce((s, r) => s + r.upgradeM2, 0);
  const upgradeBaseTotal = reps.reduce((s, r) => s + r.upgradeBase, 0);
  const mtdUpgradeOrdersTotal = reps.reduce((s, r) => s + (r.crmUpgradeOrders || 0), 0);
  const mtdUpgradeOrdersRawTotal = reps.reduce((s, r) => s + (r.crmUpgradeOrdersRaw || 0), 0);
  const mtdUpgradeAllDistinctTotal = reps.reduce((s, r) => s + (r.crmUpgradeAllDistinct || 0), 0);
  const mtdNormalOrdersTotal = Math.max(0, totalContracts - mtdUpgradeOrdersTotal);

  // Permanent consistency check — warn only; never block publish or rewrite numbers.
  const upgradeConsistencyWarnings = [];
  for (const excl of m2ExclusionsMap.values()) {
    upgradeConsistencyWarnings.push(
      `[M2 EXCLUDED] studentId=${excl.studentId} rep=${excl.rep} source=${excl.sources.join('+')} firstPackage=${excl.firstPkgDisplay} reason=${excl.reason}`
    );
  }
  for (const r of reps) {
    const excel = Number(r.excelUpgradeM2) || 0;
    const distinct = Number(r.crmUpgradeOrders) || 0;
    const allDistinct = Number(r.crmUpgradeAllDistinct) || 0;
    const raw = Number(r.crmUpgradeOrdersRaw) || 0;
    const m2 = Number(r.upgradeM2) || 0;
    const unverifiableGap = Number(r.excelUnverifiableGap) || 0;
    if (unverifiableGap > 0) {
      upgradeConsistencyWarnings.push(
        `[M2 CHECK] ${r.name}: unverifiable Excel ahead gap=${unverifiableGap} (sheetCount=${r.excelRawSheetCount} > identifiableUpgradeStudents=${r.excelIdentifiableUpgradeCount}; counted verified=${excel})`
      );
    }
    if (raw > allDistinct) {
      upgradeConsistencyWarnings.push(
        `[M2 CHECK] ${r.name}: duplicate CRM upgrade students — rawOrders=${raw} distinctStudents=${allDistinct}`
      );
    }
    if (m2 < distinct) {
      upgradeConsistencyWarnings.push(
        `[M2 CHECK] ${r.name}: upgradeM2 (${m2}) < CRM qualified distinct students (${distinct})`
      );
    }
    if (excel > distinct) {
      upgradeConsistencyWarnings.push(
        `[M2 CHECK] ${r.name}: Excel/SCRM ahead of CRM (M-2 qualified) — excel=${excel} crmDistinct=${distinct} upgradeM2=${m2}`
      );
    }
  }
  if (mtdUpgradeOrdersRawTotal > mtdUpgradeAllDistinctTotal) {
    upgradeConsistencyWarnings.push(
      `[M2 CHECK] GLOBAL: CRM upgrade rawOrders=${mtdUpgradeOrdersRawTotal} > allDistinctStudents=${mtdUpgradeAllDistinctTotal} (duplicates present)`
    );
  }
  if (upgradeTotal !== mtdUpgradeOrdersTotal) {
    upgradeConsistencyWarnings.push(
      `[M2 CHECK] GLOBAL: upgradeM2Total=${upgradeTotal} vs mtdUpgradeOrders(qualified distinct)=${mtdUpgradeOrdersTotal} (excelAhead or crmAhead gap=${upgradeTotal - mtdUpgradeOrdersTotal})`
    );
  }
  for (const w of upgradeConsistencyWarnings) console.warn(w);
  if (upgradeConsistencyWarnings.length) {
    console.warn(`[M2 CHECK] ${upgradeConsistencyWarnings.length} upgrade consistency warning(s) — publish not blocked`);
  }

  const kpis = {
    totalCash,
    totalTarget,
    sectorAchPct,
    totalContracts,
    contractsTarget,
    contractsAchPct,
    avgTicket,
    cashRemaining,
    dailyPaceNeeded,
    expectedPctByToday,
    paceDeltaPct: Number.isFinite(sectorAchPct - expectedPctByToday)
      ? Number((sectorAchPct - expectedPctByToday).toFixed(1))
      : 0,
    dayOfMonth: dateInfo.day,
    daysInMonth: dateInfo.daysInMonth,
    daysRemaining,
    todayCash: todayCashTotal,
    todayContracts: todayContractsTotal,
    yesterdayCash: yesterdayCashTotal,
    yesterdayContracts: yesterdayContractsTotal,
    unprocessedCount: ordersInfo.pendingDeals.length,
    unprocessedUsd,
    onDutyTodayCount: activeOnDutyCount,
    scheduledOnDutyCount: dutyRoster.onDutyTodayCount,
    totalPoolStudents,
    upgradeM2Total: upgradeTotal,
    upgradeBaseTotal,
    mtdUpgradeOrders: mtdUpgradeOrdersTotal,
    mtdNormalOrders: mtdNormalOrdersTotal,
    cashTargetsPending: CASH_TARGETS_PENDING,
    serviceTargets: SERVICE_TARGETS
  };

  // Build MTD Timeline array cleanly from day 1 .. today
  const mtdTimeline = [];
  let cumCash = 0, cumContracts = 0;
  for (let d = 1; d <= dateInfo.day; d++) {
    const dayStr = `${dateInfo.year}-${pad2(dateInfo.month)}-${pad2(d)}`;
    const dayBucket = timelineByDay[dayStr] || { cash: 0, contracts: 0, reps: {} };
    // On single day (Day 1), align day cash if order list missed split/adjustments vs official sc_group_follow_order
    if (d === dateInfo.day && dateInfo.day === 1 && Math.abs(dayBucket.cash - totalCash) > 0 && totalCash > 0) {
      dayBucket.cash = totalCash;
      dayBucket.contracts = totalContracts;
    }
    cumCash += dayBucket.cash;
    cumContracts += dayBucket.contracts;
    mtdTimeline.push({
      day: dayStr,
      label: `${dateInfo.shortMonth} ${d}`,
      dailyCash: Math.round(dayBucket.cash),
      dailyContracts: dayBucket.contracts,
      cumCash: Math.round(cumCash),
      cumContracts,
      reps: reps.map(r => {
        const repCC = (excelData.consumption || []).find(c => c.name.toLowerCase() === r.name.toLowerCase()) || {};
        const repFT = (excelData.unfixed || []).find(f => f.name.toLowerCase() === r.name.toLowerCase()) || {};
        const repEC = (excelData.englishClub || []).find(e => e.name.toLowerCase() === r.name.toLowerCase()) || {};
        const ccTot = repCC.total || 0;
        const ccAct = ccTot - (repCC.c0 || 0);
        const ftTot = repFT.valid || repFT.m0Tot || 0;
        const ftUnf = repFT.unfixed || 0;
        return {
          name: r.opName,
          team: r.teamFull,
          ccRate: ccTot > 0 ? Number(((ccAct / ccTot) * 100).toFixed(1)) : 0,
          ccAct,
          ccTot,
          ecRate: parseNumber(repEC.pct),
          ftRate: ftTot > 0 ? Number((((ftTot - ftUnf) / ftTot) * 100).toFixed(1)) : 0,
          ftUnf,
          ftTot,
          upgRate: r.upgradeBase > 0 ? Number(((r.upgradeM2 / r.upgradeBase) * 100).toFixed(1)) : 0,
          upgM2: r.upgradeM2,
          upgBase: r.upgradeBase,
          cash: r.cash,
          contracts: r.contracts
        };
      })
    });
  }

  // Yesterday snapshot for Comparison Tab
  const yesterdayData = {
    date: dateInfo.yesterday,
    label: dateInfo.yesterday,
    totalCash: yesterdayCashTotal,
    totalContracts: yesterdayContractsTotal,
    reps: reps.map(r => ({
      name: r.opName,
      team: r.teamFull,
      cash: r.yesterdayCash,
      contracts: r.yesterdayContracts
    })),
    consumption: (excelData.consumption || []).map(c => ({ name: c.name, team: c.team, total: c.total, c0: c.c0, end_classes: c.end_classes })),
    englishClub: (excelData.englishClub || []).map(e => ({ name: e.name, team: e.team, base: e.base, att: e.att, pct: parseNumber(e.pct) })),
    upgrade: (excelData.upgrade || []).map(u => ({ name: u.name, team: u.team, upgradeM2: u.upgradeM2, upgradeBase: u.upgradeBase }))
  };

  // Ensure SOP Data includes all 5 teams
  const sopTeamMatrix = excelData.sopTeamMatrix || {};
  for (const tmFull of ['ME-EGSS01', 'ME-EGSS05', 'ME-EGSS10', 'ME-EGSS13', 'ME-EGSS30']) {
    if (!sopTeamMatrix[tmFull]) sopTeamMatrix[tmFull] = { R1: 0, R2: 0, R3: 0, R4: 0, R5: 0, R6: 0, EC: 0, U1: 0, U2: 0 };
  }

  const snapshotStamp = dateInfo.timestamp.replace(/[-: ]/g, '').slice(0, 14);
  const recommendations = buildRecommendations({
    kpis,
    reps,
    upgradeTotal,
    upgradeBase: upgradeBaseTotal,
    daysRemaining,
    snapshotStamp
  });

  const snapshot = {
    meta: {
      generatedAt: dateInfo.timestamp,
      syncMode: mode,
      syncDurationMs: Date.now() - startedAt,
      monthLabel: `${dateInfo.monthName} ${dateInfo.year}`,
      monthShort: dateInfo.shortMonth,
      year: dateInfo.year,
      monthNum: dateInfo.month,
      dayOfMonth: dateInfo.day,
      daysInMonth: dateInfo.daysInMonth,
      ymd: dateInfo.ymd,
      yesterdayYmd: dateInfo.yesterday,
      monthStart: dateInfo.monthStart,
      sourceTimestamps: {
        crmSales: dateInfo.timestamp,
        scrmPools: dateInfo.timestamp,
        quickBi8Boards: biFetchedAt,
        lensExcel: excelData.files?.lens?.mtime || 'N/A',
        englishClubExcel: excelData.files?.englishClub?.mtime || 'N/A',
        sopExcel: excelData.files?.sop?.mtime || 'N/A'
      },
      sourceFiles: excelData.files || {},
      upgradeConsistencyWarnings,
      mtdUpgradeOrdersRaw: mtdUpgradeOrdersRawTotal
    },
    kpis,
    pacingCurve: PACING_CURVE,
    officialTeamsData,
    teamLeaderboard,
    reps,
    operations: {
      consumption: excelData.consumption || [],
      unfixed: excelData.unfixed || [],
      upgrade: excelData.upgrade || [],
      sop: excelData.sop || [],
      sopOverview: excelData.sopOverview || {},
      sopTeamMatrix,
      sopPendingDetails: excelData.sopPendingDetails || [],
      englishClub: excelData.englishClub || [],
      englishClubOverview: excelData.englishClubOverview || {},
      pool22Coverage: excelData.pool22Coverage || {},
      uncoveredStats: excelData.uncoveredStats || { total: 0, byTeam: {}, byRep: {} },
      fixedTeacherLifecycle: biParsed.lensBi.fixedTeacherLifecycle.length ? biParsed.lensBi.fixedTeacherLifecycle : (excelData.fixedTeacherLifecycle || []),
      m0m1Summary: biParsed.lensBi.m0m1Summary || {},
      poolConversionOverview: excelData.poolConversionOverview || []
    },
    upgradeBaseStudents: excelData.upgradeStudents || [],
    yesterdayData,
    mtdTimeline,
    recommendations,
    crm360: {
      calls: biParsed.calls,
      hosting: biParsed.hosting,
      zhuanjieshao: biParsed.zhuanjieshao,
      paymentFailures: biParsed.paymentFailures,
      deposits: biParsed.deposits,
      installments: biParsed.installments,
      pendingDeals: ordersInfo.pendingDeals,
      recentOrders: ordersInfo.mtdOrders.slice(0, 40),
      orderBanner: {
        mtdUsd: ordersInfo.bannerMtdUsd,
        mtdCount: ordersInfo.bannerMtdCount,
        dayUsd: ordersInfo.bannerDayUsd,
        dayCount: ordersInfo.bannerDayCount
      },
      dutyRoster,
      scrmPools: scrmData.poolCounts,
      scrmSopTodoCount: scrmData.sopTodoCount,
      scrmSopTodoSample: scrmData.sopTodoSample,
      scrmPriorityLeads: scrmData.priorityLeads,
      globalRank: globalRank.slice(0, 20)
    }
  };

  // HARD GUARD: never publish a destructive cash wipe over a known-good snapshot.
  // Do not invent cash — only refuse overwrite when the next scrape collapses MTD cash.
  // History: 5% floor allowed 42222 → 3860 (~9%) through; require staying ≥50% of prior
  // once prior MTD cash is real (>= $5k), or refuse near-zero scrapes always.
  const prevSnap = readJsonFileSafe(SNAPSHOT_JSON, null);
  const prevCash = Number(prevSnap && prevSnap.kpis && prevSnap.kpis.totalCash) || 0;
  const nextCash = Number(snapshot.kpis && snapshot.kpis.totalCash) || 0;
  const wipeFloor = prevCash >= 5000
    ? Math.max(1000, prevCash * 0.50)
    : Math.max(100, prevCash * 0.05);
  if (prevCash >= 1000 && nextCash < wipeFloor) {
    const msg = `[CRM SYNC GUARD] Refusing cash publish: nextCash=$${nextCash} would wipe priorCash=$${prevCash} (floor=$${Math.round(wipeFloor)}).`;
    console.error(msg);
    if (prevSnap && Array.isArray(prevSnap.reps) && Array.isArray(snapshot.reps)) {
      const nextByName = Object.fromEntries(snapshot.reps.map(r => [r.name, r]));
      let patchedDeals = 0;
      let patchedUpgrades = 0;
      for (const rep of prevSnap.reps) {
        const nxt = nextByName[rep.name];
        if (!nxt) continue;
        // Keep cash/targets from prev; still apply upgrade classification from the fresh compute.
        if (nxt.lastDealDate && !/no deal yet/i.test(String(nxt.lastDealDate))) {
          rep.lastDealDate = nxt.lastDealDate;
          rep.lastDealDays = nxt.lastDealDays;
          rep.lastDealStudent = nxt.lastDealStudent;
          patchedDeals++;
        }
        rep.upgradeM2 = nxt.upgradeM2;
        rep.crmUpgradeOrders = nxt.crmUpgradeOrders;
        rep.crmUpgradeOrdersRaw = nxt.crmUpgradeOrdersRaw;
        rep.excelUpgradeM2 = nxt.excelUpgradeM2;
        rep.normalRenewals = Math.max(0, (Number(rep.contracts) || 0) - (Number(nxt.upgradeM2) || 0));
        rep.poolRenewals = nxt.poolRenewals;
        patchedUpgrades++;
      }
      if (Array.isArray(prevSnap.mtdTimeline)) {
        for (const dayRow of prevSnap.mtdTimeline) {
          if (!Array.isArray(dayRow.reps)) continue;
          for (const tRep of dayRow.reps) {
            const nxt = snapshot.reps.find(r => r.opName === tRep.name || r.name.toLowerCase() === String(tRep.name || '').toLowerCase());
            if (!nxt) continue;
            tRep.upgM2 = nxt.upgradeM2;
            tRep.upgBase = nxt.upgradeBase;
            tRep.upgRate = nxt.upgradeBase > 0 ? Number(((nxt.upgradeM2 / nxt.upgradeBase) * 100).toFixed(1)) : 0;
          }
        }
      }
      if (snapshot.crm360 && Array.isArray(snapshot.crm360.recentOrders) && snapshot.crm360.recentOrders.length) {
        prevSnap.crm360 = prevSnap.crm360 || {};
        prevSnap.crm360.recentOrders = snapshot.crm360.recentOrders;
      }
      prevSnap.kpis = prevSnap.kpis || {};
      if (snapshot.kpis) {
        prevSnap.kpis.upgradeM2Total = snapshot.kpis.upgradeM2Total;
        prevSnap.kpis.upgradeBaseTotal = snapshot.kpis.upgradeBaseTotal;
        prevSnap.kpis.mtdUpgradeOrders = snapshot.kpis.mtdUpgradeOrders;
        prevSnap.kpis.mtdNormalOrders = Math.max(0, (Number(prevSnap.kpis.totalContracts) || 0) - (Number(snapshot.kpis.mtdUpgradeOrders) || 0));
      }
      if (Array.isArray(prevSnap.recommendations) && Array.isArray(snapshot.recommendations)) {
        const nxtUpgRec = snapshot.recommendations.find(r => /Upgrade M2/i.test(String(r.title || '')));
        const prevIdx = prevSnap.recommendations.findIndex(r => /Upgrade M2/i.test(String(r.title || '')));
        if (nxtUpgRec && prevIdx >= 0) prevSnap.recommendations[prevIdx] = nxtUpgRec;
      }
      prevSnap.meta = prevSnap.meta || {};
      prevSnap.meta.generatedAt = (snapshot.meta && snapshot.meta.generatedAt) || prevSnap.meta.generatedAt;
      prevSnap.meta.upgradeConsistencyWarnings = (snapshot.meta && snapshot.meta.upgradeConsistencyWarnings) || [];
      prevSnap.meta.mtdUpgradeOrdersRaw = snapshot.meta && snapshot.meta.mtdUpgradeOrdersRaw;
      const kept = JSON.stringify(prevSnap, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v));
      fs.writeFileSync(SNAPSHOT_JSON, kept);
      fs.writeFileSync(SNAPSHOT_JS, `window.__LIVE_CRM_DATA__ = ${kept};\n`);
      console.warn(`${msg} Kept cash. Updated last-deal dates for ${patchedDeals} reps and upgrade fields for ${patchedUpgrades} reps.`);
      return prevSnap;
    }
    const err = new Error(msg);
    err.code = 'CASH_WIPE_GUARD';
    err.previous = prevSnap;
    throw err;
  }

  const jsonBody = JSON.stringify(snapshot, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v), 2);
  fs.writeFileSync(SNAPSHOT_JSON, jsonBody);
  fs.writeFileSync(SNAPSHOT_JS, `window.__LIVE_CRM_DATA__ = ${JSON.stringify(snapshot, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v))};\n`);
  return snapshot;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const mode = args.includes('--full') ? 'full' : 'fast';
  const forceExcel = args.includes('--excel');
  runLiveSync({ mode, forceExcel })
    .then(snap => {
      console.log(`[CRM SYNC OK] mode=${snap.meta.syncMode} time=${snap.meta.syncDurationMs}ms | ${snap.meta.monthLabel} Day ${snap.kpis.dayOfMonth}/${snap.kpis.daysInMonth}`);
      console.log(`  Cash: $${snap.kpis.totalCash.toLocaleString()} / $${snap.kpis.totalTarget.toLocaleString()} (${snap.kpis.sectorAchPct}%) | Contracts: ${snap.kpis.totalContracts}`);
      console.log(`  Teams (by Ach%): ${snap.teamLeaderboard.map(t => `${t.team}:${t.officialAch}%($${t.cash})`).join(' | ')}`);
      console.log(`  Pending Deals: ${snap.kpis.unprocessedCount} ($${snap.kpis.unprocessedUsd}) | Calls Today: ${snap.crm360.calls.summary.totalCalls} | Pools Total: ${snap.kpis.totalPoolStudents} | On Duty: ${snap.kpis.onDutyTodayCount}/${ROSTER.length}`);
      console.log(`  M2: upgradeM2Total=${snap.kpis.upgradeM2Total} | CRM distinct=${snap.kpis.mtdUpgradeOrders} | CRM raw=${snap.meta.mtdUpgradeOrdersRaw || 'n/a'} | warnings=${(snap.meta.upgradeConsistencyWarnings || []).length}`);
    })
    .catch(err => {
      console.error('[CRM SYNC FAILED]', err);
      process.exit(1);
    });
}

module.exports = { runLiveSync };
