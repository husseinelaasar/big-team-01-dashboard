'use strict';

const fs = require('fs');
const path = require('path');
const { loginAccount, isAuthFailure, getUserOrderList } = require('./igateway');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readTokenCache(cfg) {
  try {
    if (!fs.existsSync(cfg.tokenCacheFile)) return null;
    return JSON.parse(fs.readFileSync(cfg.tokenCacheFile, 'utf8'));
  } catch {
    return null;
  }
}

function writeTokenCache(cfg, payload) {
  ensureDir(path.dirname(cfg.tokenCacheFile));
  const safe = {
    token: payload.token,
    crmUserId: payload.crmUserId || '',
    obtainedAt: new Date().toISOString(),
    source: payload.source || 'unknown',
  };
  fs.writeFileSync(cfg.tokenCacheFile, JSON.stringify(safe, null, 2), 'utf8');
}

function extractTokenFromLogin(data) {
  if (!data || typeof data !== 'object') return null;
  const candidates = [
    data.token,
    data.accessToken,
    data.access_token,
    data.res && data.res.token,
    data.res && data.res.accessToken,
    data.res && data.res.access_token,
    data.data && data.data.token,
    data.data && data.data.accessToken,
    data.data && data.data.access_token,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return null;
}

function extractCrmUserId(data, fallback) {
  if (!data || typeof data !== 'object') return fallback || '';
  const candidates = [
    data.crm_user_id,
    data.crmUserId,
    data.user_id,
    data.res && data.res.crm_user_id,
    data.res && data.res.crmUserId,
    data.res && data.res.user_id,
    data.data && data.data.crm_user_id,
    data.data && data.data.crmUserId,
  ];
  for (const c of candidates) {
    if (c !== undefined && c !== null && String(c).trim()) return String(c).trim();
  }
  return fallback || '';
}

async function probeToken(cfg, token) {
  if (!token) return false;
  if (!cfg.healthcheckStudentId) {
    // No student to probe: treat non-empty token as unresolved; caller decides.
    return null;
  }
  const result = await getUserOrderList(cfg, token, cfg.healthcheckStudentId, {
    pageNo: 1,
    pageSize: 1,
  });
  if (isAuthFailure(result)) return false;
  return result.status === 200 && result.data && Number(result.data.code) === 10000;
}

/**
 * Resolve a usable bearer token without launching Chrome.
 * Priority: CRM_BEARER_TOKEN env → token cache → password login API.
 */
async function resolveAuth(cfg, { forceLogin = false } = {}) {
  ensureDir(cfg.stateDir);

  if (!forceLogin && cfg.bearerToken) {
    const ok = await probeToken(cfg, cfg.bearerToken);
    if (ok !== false) {
      return {
        token: cfg.bearerToken,
        crmUserId: cfg.crmUserId,
        source: 'env:CRM_BEARER_TOKEN',
        probed: ok,
      };
    }
  }

  if (!forceLogin) {
    const cached = readTokenCache(cfg);
    if (cached && cached.token) {
      const probeCfg = { ...cfg, crmUserId: cached.crmUserId || cfg.crmUserId };
      const ok = await probeToken(probeCfg, cached.token);
      if (ok !== false) {
        return {
          token: cached.token,
          crmUserId: cached.crmUserId || cfg.crmUserId,
          source: 'cache',
          probed: ok,
        };
      }
    }
  }

  if (!cfg.account || !cfg.password) {
    const err = new Error(
      'Missing CRM_ACCOUNT / CRM_PASSWORD (and no valid CRM_BEARER_TOKEN). Set env vars for unattended login.'
    );
    err.code = 'MISSING_CREDENTIALS';
    throw err;
  }

  const loginResult = await loginAccount(cfg, {
    account: cfg.account,
    password: cfg.password,
  });

  const token = extractTokenFromLogin(loginResult.data);
  const crmUserId = extractCrmUserId(loginResult.data, cfg.crmUserId);

  if (!token) {
    const code = loginResult.data && loginResult.data.code;
    const msg = loginResult.data && (loginResult.data.message_en || loginResult.data.message);
    const err = new Error(
      `Login API did not return a token. status=${loginResult.status} code=${code} msg=${msg || ''}`
    );
    err.code = 'LOGIN_NO_TOKEN';
    err.loginResult = loginResult;
    throw err;
  }

  writeTokenCache(cfg, { token, crmUserId, source: 'login/account/v1' });
  return {
    token,
    crmUserId,
    source: 'login/account/v1',
    probed: null,
    loginStatus: loginResult.status,
    loginCode: loginResult.data && loginResult.data.code,
  };
}

module.exports = {
  resolveAuth,
  readTokenCache,
  writeTokenCache,
  extractTokenFromLogin,
  extractCrmUserId,
};
