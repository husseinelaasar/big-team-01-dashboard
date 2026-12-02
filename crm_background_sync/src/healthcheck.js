'use strict';

/**
 * Unattended CRM API healthcheck (dashboard-website path only).
 * - Logs in via mid-platform account API (or uses CRM_BEARER_TOKEN)
 * - Optionally probes getUserOrderList for CRM_HEALTHCHECK_STUDENT_ID
 * - Probes QuickBI ticket endpoint (auth-gated; proves BI ticket path exists)
 * - Writes local heartbeat.json for scheduler monitoring
 * - Does NOT upload, email, DingTalk, or otherwise distribute any data/files
 *
 * Exit codes:
 *   0 = auth + optional probes OK
 *   2 = missing credentials
 *   3 = login/auth failure
 *   4 = authenticated but a probe failed unexpectedly
 */

const fs = require('fs');
const path = require('path');
const { getConfig, getEnvDiagnostics, requiredEnvNamesForPasswordLogin } = require('./config');
const { resolveAuth } = require('./auth');
const {
  getUserOrderList,
  getStudentBaseInfo,
  getQuickBiTicket,
  gatewayRequest,
  isAuthFailure,
} = require('./igateway');

function writeHeartbeat(filePath, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
}

async function main() {
  const cfg = getConfig();
  const envDiag = getEnvDiagnostics();
  const startedAt = new Date().toISOString();
  const heartbeat = {
    startedAt,
    finishedAt: null,
    ok: false,
    mode: 'crm_background_api_healthcheck',
    authSource: null,
    steps: [],
    missingEnv: [],
    error: null,
    env: envDiag,
  };

  console.log('[crm-bg] Starting unattended CRM API healthcheck...');
  console.log(`[crm-bg] Gateway: ${cfg.igatewayBase}`);
  console.log(
    `[crm-bg] .env loaded=${envDiag.envFileLoaded} path=${envDiag.envFilePath} keys=${(envDiag.envKeysPresent || []).join(',') || '(none)'}`
  );
  console.log(
    `[crm-bg] bearerSet=${envDiag.bearerTokenSet} userIdSet=${envDiag.crmUserIdSet} accountSet=${envDiag.accountSet}`
  );

  try {
    let auth;
    try {
      auth = await resolveAuth(cfg);
    } catch (e) {
      if (e.code === 'MISSING_CREDENTIALS') {
        heartbeat.missingEnv = requiredEnvNamesForPasswordLogin().filter(
          (k) => !process.env[k]
        );
        if (!process.env.CRM_BEARER_TOKEN) heartbeat.missingEnv.push('CRM_BEARER_TOKEN (optional alt)');
        heartbeat.error = e.message;
        writeHeartbeat(cfg.heartbeatFile, { ...heartbeat, finishedAt: new Date().toISOString() });
        console.error('[crm-bg] MISSING credentials:', heartbeat.missingEnv.join(', '));
        console.error(
          '[crm-bg] Hint: ensure file is named exactly .env (not .env.txt) in crm_background_sync, with line CRM_BEARER_TOKEN=... and CRM_USER_ID=4119820'
        );
        process.exit(2);
      }
      // Never echo credential values. Codes/messages only.
      const loginData = e.loginResult && e.loginResult.data;
      const bizCode = loginData && loginData.code;
      const bizMsg = loginData && (loginData.message_en || loginData.message);
      heartbeat.loginCode = bizCode != null ? bizCode : null;
      heartbeat.loginMessage = bizMsg ? String(bizMsg).slice(0, 120) : null;
      heartbeat.error =
        e.code === 'LOGIN_NO_TOKEN'
          ? `LOGIN_NO_TOKEN code=${bizCode} msg=${bizMsg || ''}`.trim()
          : 'AUTH_FAILED';
      if (Number(bizCode) === 71011) {
        heartbeat.hint =
          'Mid-platform account not found. CRM EGSS-* sales usernames often are not AMS login/account/v1 accounts; use the lp/ams mid-platform login account or CRM_BEARER_TOKEN.';
      }
      writeHeartbeat(cfg.heartbeatFile, { ...heartbeat, finishedAt: new Date().toISOString() });
      console.error(
        `[crm-bg] AUTH FAILED code=${bizCode != null ? bizCode : 'n/a'} msg=${bizMsg || e.code || 'error'}`
      );
      process.exit(3);
    }

    heartbeat.authSource = auth.source;
    heartbeat.steps.push({ name: 'resolveAuth', ok: true, source: auth.source });
    console.log(`[crm-bg] Auth OK via ${auth.source}`);

    const cfgAuthed = { ...cfg, crmUserId: auth.crmUserId || cfg.crmUserId };

    if (cfg.healthcheckStudentId) {
      const orders = await getUserOrderList(cfgAuthed, auth.token, cfg.healthcheckStudentId, {
        pageNo: 1,
        pageSize: 1,
      });
      const ok = !isAuthFailure(orders) && orders.status === 200 && Number(orders.data && orders.data.code) === 10000;
      heartbeat.steps.push({
        name: 'getUserOrderList',
        ok,
        status: orders.status,
        code: orders.data && orders.data.code,
        message: orders.data && (orders.data.message_en || orders.data.message),
      });
      console.log(
        `[crm-bg] getUserOrderList => status=${orders.status} code=${orders.data && orders.data.code}`
      );
      if (!ok) {
        heartbeat.error = 'Order probe failed after auth';
        writeHeartbeat(cfg.heartbeatFile, { ...heartbeat, finishedAt: new Date().toISOString() });
        process.exit(isAuthFailure(orders) ? 3 : 4);
      }
    } else {
      heartbeat.steps.push({
        name: 'getUserOrderList',
        ok: null,
        skipped: true,
        reason: 'Set CRM_HEALTHCHECK_STUDENT_ID to enable',
      });
      console.log('[crm-bg] Skipping order probe (CRM_HEALTHCHECK_STUDENT_ID unset)');
    }

    const worksIds = [
      ['primary', cfg.quickbiWorksId || cfg.quickbiWorksIdLens],
      ['secondary', cfg.quickbiWorksIdSecondary],
    ].filter(([, id]) => Boolean(id));

    if (!worksIds.length) {
      const ticket = await getQuickBiTicket(cfgAuthed, auth.token, undefined);
      heartbeat.steps.push({
        name: 'getQuickBiTicket',
        ok: false,
        status: ticket.status,
        code: ticket.data && ticket.data.code,
        message: ticket.data && (ticket.data.message_en || ticket.data.message),
        worksIdSet: false,
        note: 'Set CRM_QUICKBI_WORKS_ID_LENS / CRM_QUICKBI_WORKS_ID_SECONDARY',
      });
    } else {
      for (const [label, worksId] of worksIds) {
        const ticket = await getQuickBiTicket(cfgAuthed, auth.token, worksId);
        const ticketCode = ticket.data && ticket.data.code;
        const ticketOk =
          !isAuthFailure(ticket) &&
          ticket.status === 200 &&
          Number(ticketCode) === 10000;
        const res = ticket.data && ticket.data.res;
        heartbeat.steps.push({
          name: `getQuickBiTicket:${label}`,
          ok: ticketOk,
          status: ticket.status,
          code: ticketCode,
          message: ticket.data && (ticket.data.message_en || ticket.data.message),
          worksId,
          resKeys: res && typeof res === 'object' ? Object.keys(res) : null,
          hasTicket: !!(res && res.ticket),
        });
        console.log(
          `[crm-bg] quickbi/ticket:${label} => status=${ticket.status} code=${ticketCode} hasTicket=${!!(res && res.ticket)}`
        );
      }
    }

    // Read-only CRM probes for future per-student website enrichment (not full BI workbook).
    if (cfg.healthcheckStudentId) {
      const base = await getStudentBaseInfo(cfgAuthed, auth.token, cfg.healthcheckStudentId);
      heartbeat.steps.push({
        name: 'base_info',
        ok: !isAuthFailure(base) && Number(base.data && base.data.code) === 10000,
        status: base.status,
        code: base.data && base.data.code,
        fields:
          base.data && base.data.res && typeof base.data.res === 'object'
            ? Object.keys(base.data.res)
            : [],
      });
      const assets = await gatewayRequest(cfgAuthed, {
        method: 'GET',
        path: '/crm/UserPlatformApi/getUserAssetList',
        token: auth.token,
        query: { stu_id: cfg.healthcheckStudentId, user_id: cfg.healthcheckStudentId },
      });
      heartbeat.steps.push({
        name: 'getUserAssetList',
        ok: !isAuthFailure(assets) && Number(assets.data && assets.data.code) === 10000,
        status: assets.status,
        code: assets.data && assets.data.code,
        resKeys:
          assets.data && assets.data.res && typeof assets.data.res === 'object'
            ? Object.keys(assets.data.res)
            : [],
      });
    }

    heartbeat.ok = true;
    heartbeat.finishedAt = new Date().toISOString();
    writeHeartbeat(cfg.heartbeatFile, heartbeat);
    console.log(`[crm-bg] Heartbeat written: ${cfg.heartbeatFile}`);
    console.log('[crm-bg] DONE OK');
    process.exit(0);
  } catch (err) {
    heartbeat.error = String(err && err.message ? err.message : err);
    heartbeat.finishedAt = new Date().toISOString();
    writeHeartbeat(cfg.heartbeatFile, heartbeat);
    console.error('[crm-bg] FATAL', err);
    process.exit(4);
  }
}

main();
