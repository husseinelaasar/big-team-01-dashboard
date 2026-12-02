'use strict';

/**
 * Thin client for proven 51Talk mid-platform gateway endpoints.
 * Endpoints were verified from Hot_Top_Deposits/scan_deposits.js and the
 * public LP/AMS SPA bundles (account login + CRM order/base-info APIs).
 */

function buildQuery(params) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    qs.set(k, String(v));
  }
  return qs.toString();
}

function commonQuery(cfg, extra = {}) {
  return {
    appkey: cfg.appkey,
    timestamp: String(Date.now()),
    langcode: 'zh-CN',
    tenant_id: cfg.tenantId,
    product_id: cfg.productId,
    position: cfg.position,
    ...(cfg.crmUserId ? { crm_user_id: cfg.crmUserId } : {}),
    ...extra,
  };
}

async function gatewayRequest(cfg, { method = 'GET', path, query = {}, body, token }) {
  const qs = buildQuery({ ...commonQuery(cfg), ...query });
  const url = `${cfg.igatewayBase}${path}${qs ? `?${qs}` : ''}`;
  const headers = {
    accept: 'application/json, text/plain, */*',
    langcode: 'zh-CN',
  };
  if (token) headers.authorization = token;
  let payload;
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(url, { method, headers, body: payload });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { ok: res.ok, status: res.status, data, url };
}

async function loginAccount(cfg, { account, password }) {
  return gatewayRequest(cfg, {
    method: 'POST',
    path: '/talk_midplatform_auth_center/user/login/account/v1',
    body: {
      account: String(account || '').trim(),
      password: String(password || '').trim(),
    },
  });
}

async function getQuickBiTicket(cfg, token, worksId) {
  const query = {};
  if (worksId) query.works_id = worksId;
  else if (cfg.quickbiWorksId) query.works_id = cfg.quickbiWorksId;
  return gatewayRequest(cfg, {
    method: 'GET',
    path: '/talk_midplatform_auth_center/backend/quickbi/ticket',
    token,
    query,
  });
}

async function getUserOrderList(cfg, token, studentId, { pageNo = 1, pageSize = 1 } = {}) {
  return gatewayRequest(cfg, {
    method: 'GET',
    path: '/crm/UserOrderPlatformApi/getUserOrderList',
    token,
    query: {
      stu_id: studentId,
      user_id: studentId,
      status: 'on,waiting',
      sortby: 'add_time',
      page_no: pageNo,
      page_size: pageSize,
    },
  });
}

async function getStudentBaseInfo(cfg, token, studentId) {
  return gatewayRequest(cfg, {
    method: 'GET',
    path: '/talk_midplatform_workbench/backend/user/base_info',
    token,
    query: { user_id: studentId },
  });
}

async function getUserAssetList(cfg, token, studentId) {
  return gatewayRequest(cfg, {
    method: 'GET',
    path: '/crm/UserPlatformApi/getUserAssetList',
    token,
    query: {
      stu_id: studentId,
      user_id: studentId,
    },
  });
}

function isAuthFailure(result) {
  if (!result) return true;
  const code = result.data && (result.data.code ?? result.data.Code);
  if (code === 920124 || code === '920124') return true;
  if (result.status === 401) return true;
  const msg = String(
    (result.data && (result.data.message_en || result.data.message || result.data.res)) || ''
  ).toLowerCase();
  return msg.includes('please login') || msg.includes('authentication failed') || msg.includes('鉴权');
}

module.exports = {
  gatewayRequest,
  loginAccount,
  getQuickBiTicket,
  getUserOrderList,
  getStudentBaseInfo,
  getUserAssetList,
  isAuthFailure,
};
