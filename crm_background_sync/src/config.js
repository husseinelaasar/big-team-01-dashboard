'use strict';

const fs = require('fs');
const path = require('path');

const rootDir = path.join(__dirname, '..');

function decodeEnvBuffer(buf) {
  if (!buf || !buf.length) return '';
  // UTF-16 LE BOM
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.slice(2).toString('utf16le');
  }
  // UTF-16 BE BOM
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.alloc(buf.length - 2);
    for (let i = 2; i + 1 < buf.length; i += 2) {
      swapped[i - 2] = buf[i + 1];
      swapped[i - 1] = buf[i];
    }
    return swapped.toString('utf16le');
  }
  // UTF-8 BOM
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.slice(3).toString('utf8');
  }
  // Heuristic: lots of nulls => likely UTF-16 LE without BOM (Notepad)
  let nulls = 0;
  const sample = Math.min(buf.length, 200);
  for (let i = 0; i < sample; i++) if (buf[i] === 0) nulls++;
  if (nulls > sample / 4) return buf.toString('utf16le');
  return buf.toString('utf8');
}

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return { loaded: false, path: filePath, keys: [] };
  const text = decodeEnvBuffer(fs.readFileSync(filePath));
  const keys = [];
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    // allow "export KEY=VAL"
    if (line.startsWith('export ')) line = line.slice(7).trim();
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim().replace(/^\uFEFF/, '');
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    keys.push(key);
    if (process.env[key] === undefined || process.env[key] === '') {
      process.env[key] = value;
    }
  }
  return { loaded: true, path: filePath, keys };
}

const envCandidates = [
  path.join(rootDir, '.env'),
  path.join(rootDir, '.env.txt'), // Notepad often adds .txt
];

let envLoadInfo = { loaded: false, path: envCandidates[0], keys: [], tried: envCandidates };
for (const candidate of envCandidates) {
  const info = loadDotEnv(candidate);
  if (info.loaded) {
    envLoadInfo = { ...info, tried: envCandidates };
    break;
  }
}

function requiredEnvNamesForPasswordLogin() {
  return ['CRM_ACCOUNT', 'CRM_PASSWORD'];
}

function getEnvDiagnostics() {
  return {
    envFileLoaded: envLoadInfo.loaded,
    envFilePath: envLoadInfo.path,
    envKeysPresent: (envLoadInfo.keys || []).filter((k) => k.startsWith('CRM_')),
    bearerTokenSet: Boolean(process.env.CRM_BEARER_TOKEN && String(process.env.CRM_BEARER_TOKEN).trim()),
    crmUserIdSet: Boolean(process.env.CRM_USER_ID && String(process.env.CRM_USER_ID).trim()),
    accountSet: Boolean(process.env.CRM_ACCOUNT && String(process.env.CRM_ACCOUNT).trim()),
    passwordSet: Boolean(process.env.CRM_PASSWORD && String(process.env.CRM_PASSWORD).trim()),
  };
}

function getConfig() {
  const stateDir = process.env.CRM_SYNC_STATE_DIR || path.join(rootDir, 'state');
  return {
    igatewayBase: (process.env.CRM_IGATEWAY_BASE || 'https://igateway.51talkjr.com').replace(/\/$/, ''),
    appkey: process.env.CRM_APPKEY || 'midp',
    tenantId: process.env.CRM_TENANT_ID || '1',
    productId: process.env.CRM_PRODUCT_ID || '5',
    position: process.env.CRM_POSITION || 'SS',
    account: process.env.CRM_ACCOUNT || '',
    password: process.env.CRM_PASSWORD || '',
    bearerToken: process.env.CRM_BEARER_TOKEN || '',
    crmUserId: process.env.CRM_USER_ID || '',
    healthcheckStudentId: process.env.CRM_HEALTHCHECK_STUDENT_ID || '',
    quickbiWorksId:
      process.env.CRM_QUICKBI_WORKS_ID ||
      process.env.CRM_QUICKBI_WORKS_ID_LENS ||
      '',
    quickbiWorksIdLens: process.env.CRM_QUICKBI_WORKS_ID_LENS || '9255940d-7194-4643-9bd1-f74672d48b84',
    quickbiWorksIdSecondary:
      process.env.CRM_QUICKBI_WORKS_ID_SECONDARY || 'a7e8bc05-cd34-47cf-92ba-cb2278eb8572',
    stateDir,
    heartbeatFile: process.env.CRM_HEARTBEAT_FILE || path.join(stateDir, 'heartbeat.json'),
    tokenCacheFile: path.join(stateDir, 'token_cache.json'),
    // Website root (repo root by default) — overlay files land here for index/calculator.
    siteRoot: process.env.CRM_SITE_ROOT
      ? path.resolve(process.env.CRM_SITE_ROOT)
      : path.join(rootDir, '..'),
    watchlistFile:
      process.env.CRM_WATCHLIST_FILE || path.join(rootDir, 'watchlist.json'),
    refreshStudentLimit: Number(process.env.CRM_REFRESH_STUDENT_LIMIT || 25),
    refreshSampleHotTop: Number(process.env.CRM_REFRESH_SAMPLE_HOT_TOP || 0),
    refreshDelayMs: Number(process.env.CRM_REFRESH_DELAY_MS || 120),
  };
}

module.exports = {
  getConfig,
  getEnvDiagnostics,
  requiredEnvNamesForPasswordLogin,
  rootDir,
};
