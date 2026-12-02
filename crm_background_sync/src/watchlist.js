'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Resolve a bounded student watchlist for site refresh.
 * Never scans the full Hot Top list by default (rate-limit safe).
 *
 * Sources (first non-empty wins, then merged unique):
 * 1) CRM_REFRESH_STUDENT_IDS=id1,id2
 * 2) CRM_HEALTHCHECK_STUDENT_ID
 * 3) watchlist.json next to package (array of strings or {student_id})
 * 4) optional sample from Hot_Top_Deposits/students_to_scan.json (cap)
 */
function uniqueIds(ids) {
  const out = [];
  const seen = new Set();
  for (const raw of ids) {
    const id = String(raw || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function loadWatchlistFile(filePath) {
  if (!fs.existsSync(filePath)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (Array.isArray(raw)) {
      return raw.map((row) => (typeof row === 'string' ? row : row && row.student_id)).filter(Boolean);
    }
    if (raw && Array.isArray(raw.student_ids)) return raw.student_ids;
  } catch {
    return [];
  }
  return [];
}

function sampleHotTop(repoRoot, limit) {
  const file = path.join(repoRoot, 'Hot_Top_Deposits', 'students_to_scan.json');
  if (!fs.existsSync(file) || limit <= 0) return [];
  try {
    const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(rows)) return [];
    return rows.slice(0, limit).map((r) => r && r.student_id).filter(Boolean);
  } catch {
    return [];
  }
}

function resolveWatchlist(cfg, { repoRoot } = {}) {
  const max = Math.max(1, Number(cfg.refreshStudentLimit || 25));
  const fromEnv = String(process.env.CRM_REFRESH_STUDENT_IDS || '')
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const fromHealth = cfg.healthcheckStudentId ? [cfg.healthcheckStudentId] : [];
  const fromFile = loadWatchlistFile(
    cfg.watchlistFile || path.join(path.dirname(cfg.stateDir), 'watchlist.json')
  );

  let ids = uniqueIds([...fromEnv, ...fromHealth, ...fromFile]);

  if (!ids.length && cfg.refreshSampleHotTop) {
    ids = uniqueIds(sampleHotTop(repoRoot, Math.min(max, Number(cfg.refreshSampleHotTop) || 5)));
  }

  if (!ids.length && cfg.healthcheckStudentId) {
    ids = [cfg.healthcheckStudentId];
  }

  return {
    studentIds: ids.slice(0, max),
    capped: ids.length > max,
    source:
      fromEnv.length
        ? 'env:CRM_REFRESH_STUDENT_IDS'
        : fromFile.length
          ? 'watchlist.json'
          : fromHealth.length
            ? 'CRM_HEALTHCHECK_STUDENT_ID'
            : ids.length
              ? 'hot_top_sample'
              : 'empty',
  };
}

module.exports = {
  resolveWatchlist,
  uniqueIds,
  loadWatchlistFile,
};
