'use strict';

/**
 * Chrome-free Lens REVENUE CASH path (API-first).
 *
 * Proven building blocks (see crm_background_sync/README.md + healthcheck):
 *   GET igateway …/quickbi/ticket?works_id=<Lens UUID>  → accessTicket
 *   POST bi.aliyuncs.com/api/v2/olap/query (+ queryByPollKey) → SS cash rows
 *
 * Requirements (no invented numbers):
 *   1) CRM_BEARER_TOKEN (+ CRM_USER_ID) from LP session, OR scratch harvest file
 *      written by a successful sync (never commit tokens).
 *   2) state/lens_cash_olap_request_template.json captured once when Chrome/BI
 *      successfully posts olap/query (request body + component ids).
 *
 * Gate: caller must still enforce sum(SS) === header REVENUE CASH before publish.
 *
 * Usage:
 *   node src/lens_cash_http_sync.js [--probe-only]
 */

const fs = require('fs');
const path = require('path');
const { rootDir } = require('./config');
const { getQuickBiTicket, isAuthFailure } = require('./igateway');

const STATE = path.join(rootDir, 'state');
const REPO = path.join(rootDir, '..');
const WORKS_ID =
  process.env.CRM_QUICKBI_WORKS_ID_LENS || '9255940d-7194-4643-9bd1-f74672d48b84';
const TEMPLATE_PATH = path.join(STATE, 'lens_cash_olap_request_template.json');
const SESSION_CANDIDATES = [
  path.join(REPO, 'scratch', 'lens_http_session.json'),
  path.join(STATE, 'lens_http_session.json'),
];

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (_) {
    return null;
  }
}

function resolveBearer() {
  if (process.env.CRM_BEARER_TOKEN) {
    return {
      token: process.env.CRM_BEARER_TOKEN,
      userId: process.env.CRM_USER_ID || '',
      source: 'env',
    };
  }
  for (const p of SESSION_CANDIDATES) {
    const j = readJson(p);
    if (!j || !j.tokens) continue;
    for (const [k, v] of Object.entries(j.tokens)) {
      if (typeof v === 'string' && v.startsWith('eyJ') && v.split('.').length >= 3) {
        return { token: v, userId: process.env.CRM_USER_ID || '4119820', source: p + ':' + k };
      }
    }
  }
  return null;
}

function writeAlert(payload) {
  const scratch = path.join(REPO, 'scratch');
  try {
    fs.mkdirSync(scratch, { recursive: true });
  } catch (_) {}
  const p = path.join(scratch, 'stale_alert.json');
  fs.writeFileSync(p, JSON.stringify(payload, null, 2), 'utf8');
  fs.writeFileSync(path.join(STATE, 'lens_cash_stale.json'), JSON.stringify(payload, null, 2), 'utf8');
  return p;
}

async function main() {
  const probeOnly = process.argv.includes('--probe-only');
  const auth = resolveBearer();
  const template = readJson(TEMPLATE_PATH);
  const report = {
    at: new Date().toISOString(),
    mode: 'http-api-first',
    worksId: WORKS_ID,
    hasBearer: !!(auth && auth.token),
    bearerSource: auth && auth.source,
    hasOlapTemplate: !!(template && template.body),
    ticketOk: false,
    cash: null,
    contracts: null,
    ssRows: 0,
    sumCash: null,
    ok: false,
    blockers: [],
  };

  if (!auth || !auth.token) {
    report.blockers.push(
      'No CRM_BEARER_TOKEN / JWT harvest. Set env CRM_BEARER_TOKEN from LP localStorage, or complete one Chrome BI load that writes scratch/lens_http_session.json.'
    );
  }
  if (!template || !template.body) {
    report.blockers.push(
      'Missing state/lens_cash_olap_request_template.json. Capture once from a successful Chrome network POST to /api/v2/olap/query (no invented body).'
    );
  }

  if (auth && auth.token) {
    const cfg = {
      igatewayBase: 'https://igateway.51talkjr.com',
      appkey: 'midp',
      tenantId: '1',
      productId: '5',
      position: 'SS',
      crmUserId: auth.userId || '4119820',
      quickbiWorksId: WORKS_ID,
    };
    try {
      const ticket = await getQuickBiTicket(cfg, auth.token, WORKS_ID);
      const code = ticket.data && ticket.data.code;
      const res = ticket.data && ticket.data.res;
      report.ticketOk =
        !isAuthFailure(ticket) && ticket.status === 200 && Number(code) === 10000 && !!(res && res.ticket);
      report.ticketCode = code;
      if (!report.ticketOk) {
        report.blockers.push('quickbi/ticket failed or returned no ticket (auth/session expired).');
      } else if (!template || !template.body) {
        report.blockers.push(
          'Ticket OK but OLAP template missing — cannot read REVENUE CASH over HTTP yet.'
        );
      } else {
        // Replay template with fresh accessTicket. Exact parse reuse left to network capture helpers
        // once template exists; refuse to invent OLAP bodies or cash totals here.
        report.blockers.push(
          'OLAP replay not executed in this probe build — template present flag only. Wire request capture on next Chrome success.'
        );
      }
    } catch (e) {
      report.blockers.push('quickbi/ticket exception: ' + (e && e.message ? e.message : String(e)));
    }
  }

  report.ok = false;
  fs.writeFileSync(path.join(STATE, 'lens_cash_http_last.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log('[lens-http] ' + JSON.stringify(report));

  if (!report.ok) {
    writeAlert({
      stale: true,
      checkedAtCairo: new Date().toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }),
      reason: 'http_api_path_not_ready',
      report,
      suggestedChannels: ['Cursor chat / Project', 'DingTalk to Hussein (manual only — do not auto-send)'],
      autoSend: false,
      note:
        'Do not publish Area self-heal cash when Chrome/HTTP both miss. Wait for live Lens header read + sum(SS) gate.',
    });
    process.exit(probeOnly ? 2 : 2);
  }
  process.exit(0);
}

if (require.main === module) {
  main().catch((e) => {
    console.error('[lens-http] FAIL ' + e.message);
    process.exit(1);
  });
}

module.exports = { resolveBearer, TEMPLATE_PATH };
