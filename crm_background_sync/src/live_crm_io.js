'use strict';

/**
 * Read/write live CRM publish payload.
 * Prefer parseable live_crm_data.js; if obfuscator/minify breaks the JS wrapper,
 * fall back to sibling live_crm_snapshot.json (canonical JSON). Gate stays truthful
 * on whichever source actually loads.
 */

const fs = require('fs');
const path = require('path');

function snapshotPathFor(liveJsPath) {
  const abs = path.resolve(liveJsPath);
  const dir = path.dirname(abs);
  const base = path.basename(abs);
  if (base === 'live_crm_data.js' || base === 'live_crm_data') {
    return path.join(dir, 'live_crm_snapshot.json');
  }
  if (base.endsWith('.js')) {
    return path.join(dir, base.replace(/\.js$/i, '') + '_snapshot.json');
  }
  if (base.endsWith('.json')) return abs;
  return path.join(dir, 'live_crm_snapshot.json');
}

function extractJsonObjectAt(text, startIdx) {
  if (startIdx < 0 || startIdx >= text.length || text[startIdx] !== '{') return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = startIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(startIdx, i + 1);
    }
  }
  return null;
}

function parseLiveJsText(text) {
  if (!text || typeof text !== 'string') return null;
  // Clean publish: assignment is the whole file.
  let m = text.match(/window\.__LIVE_CRM_DATA__\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
  if (m) {
    try {
      return JSON.parse(m[1]);
    } catch (_) {
      /* fall through to brace scan */
    }
  }
  // After minify/obfuscator pipelines: find assignment, brace-match the object
  // (greedy regex would swallow trailing `function(){...}` braces and fail JSON.parse).
  const marker = text.match(/window\.__LIVE_CRM_DATA__\s*=\s*/);
  if (!marker) return null;
  const braceAt = text.indexOf('{', marker.index + marker[0].length - 1);
  const raw = extractJsonObjectAt(text, braceAt);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function loadJsonFile(filePath) {
  const live = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!live || typeof live !== 'object') {
    throw new Error('JSON live payload is not an object: ' + filePath);
  }
  return live;
}

/**
 * @param {string} filePath live_crm_data.js or live_crm_snapshot.json
 * @returns {{ live: object, sourcePath: string, sourceKind: 'js'|'json', text?: string, tried: object[] }}
 */
function loadLiveCrm(filePath) {
  const primary = path.resolve(filePath);
  const tried = [];
  const candidates = [];

  const pushUnique = (p) => {
    const abs = path.resolve(p);
    if (!candidates.includes(abs)) candidates.push(abs);
  };

  pushUnique(primary);
  // Always offer sibling snapshot as fallback / alternate.
  if (primary.endsWith('.json')) {
    const jsSibling = path.join(path.dirname(primary), 'live_crm_data.js');
    pushUnique(jsSibling);
  } else {
    pushUnique(snapshotPathFor(primary));
  }

  for (const p of candidates) {
    if (!fs.existsSync(p)) {
      tried.push({ path: p, ok: false, reason: 'missing' });
      continue;
    }
    if (/\.json$/i.test(p)) {
      try {
        const live = loadJsonFile(p);
        return { live, sourcePath: p, sourceKind: 'json', tried };
      } catch (e) {
        tried.push({ path: p, ok: false, reason: 'json:' + e.message });
      }
      continue;
    }
    try {
      const text = fs.readFileSync(p, 'utf8');
      const live = parseLiveJsText(text);
      if (live) {
        return { live, sourcePath: p, sourceKind: 'js', text, tried };
      }
      tried.push({
        path: p,
        ok: false,
        reason: 'unparseable-js-after-obfuscator-or-corrupt',
      });
    } catch (e) {
      tried.push({ path: p, ok: false, reason: 'read:' + e.message });
    }
  }

  throw new Error(
    'Could not parse __LIVE_CRM_DATA__ / live snapshot. Tried: ' + JSON.stringify(tried)
  );
}

/**
 * Write clean JS wrapper + canonical JSON snapshot (same object).
 * @returns {{ livePath: string, snapshotPath: string }}
 */
function writeLiveCrm(liveJsPath, live) {
  const abs = path.resolve(liveJsPath);
  const outJs = abs.endsWith('.json')
    ? path.join(path.dirname(abs), 'live_crm_data.js')
    : abs;
  const snap = snapshotPathFor(outJs);
  fs.writeFileSync(outJs, 'window.__LIVE_CRM_DATA__ = ' + JSON.stringify(live) + ';\n', 'utf8');
  fs.writeFileSync(snap, JSON.stringify(live), 'utf8');
  return { livePath: outJs, snapshotPath: snap };
}

module.exports = {
  loadLiveCrm,
  writeLiveCrm,
  snapshotPathFor,
  parseLiveJsText,
};
