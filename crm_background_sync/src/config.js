'use strict';

const fs = require('fs');
const path = require('path');

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const text = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

const rootDir = path.join(__dirname, '..');
loadDotEnv(path.join(rootDir, '.env'));

function requiredEnvNamesForPasswordLogin() {
  return ['CRM_ACCOUNT', 'CRM_PASSWORD'];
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
  };
}

module.exports = {
  getConfig,
  requiredEnvNamesForPasswordLogin,
  rootDir,
};
