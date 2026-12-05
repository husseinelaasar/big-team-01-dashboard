'use strict';

/**
 * Capture QuickBI / Lens XHR JSON after Expand-all and extract EGSS-* SS cash rows.
 * Prefer this over hierarchy Export xlsx when downloads fail.
 *
 * Live fail (v1q ~10:49 Cairo): bodiesWithEgss>0 but best=null because each XHR had
 * <3 SS rows. v1r merges rows across bodies and unwraps QuickBI cell / parallel arrays.
 *
 * No invented totals: caller must still gate sum(SS) === Lens header REVENUE CASH.
 */

const fs = require('fs');
const path = require('path');

const EGSS_RE = /\bEGSS-([A-Za-z0-9_]+)\b/i;
const EGSS_GLOBAL = /\bEGSS-[A-Za-z0-9_]+/gi;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function normName(s) {
  const m = String(s || '').match(EGSS_RE);
  return m ? 'EGSS-' + m[1] : null;
}

function looksLikeCash(n) {
  return Number.isFinite(n) && n >= 50 && n <= 500000;
}

function looksLikeContracts(n) {
  return Number.isFinite(n) && n >= 0 && n <= 200 && Number.isInteger(n);
}

/** QuickBI often wraps cells as { v }, { value }, { n }, { data }. */
function unwrapCell(x) {
  if (x == null) return x;
  if (typeof x !== 'object' || Array.isArray(x)) return x;
  if ('v' in x && Object.keys(x).length <= 6) return unwrapCell(x.v);
  if ('value' in x && (typeof x.value === 'string' || typeof x.value === 'number')) {
    return unwrapCell(x.value);
  }
  if ('n' in x && (typeof x.n === 'string' || typeof x.n === 'number')) return unwrapCell(x.n);
  if ('caption' in x && typeof x.caption === 'string' && EGSS_RE.test(x.caption)) {
    return x.caption;
  }
  if ('name' in x && typeof x.name === 'string' && EGSS_RE.test(x.name)) return x.name;
  if ('label' in x && typeof x.label === 'string' && EGSS_RE.test(x.label)) return x.label;
  return x;
}

function asNumber(x) {
  const u = unwrapCell(x);
  if (typeof u === 'number' && Number.isFinite(u)) return u;
  if (typeof u === 'string') {
    const t = u.replace(/,/g, '').trim();
    if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  }
  return null;
}

function asEgss(x) {
  const u = unwrapCell(x);
  if (typeof u === 'string') return normName(u);
  return null;
}

function flattenNumsFromNode(node, out, depth = 0) {
  if (depth > 6 || node == null) return;
  const n = asNumber(node);
  if (n != null) {
    out.push(n);
    return;
  }
  if (Array.isArray(node)) {
    for (const x of node) flattenNumsFromNode(x, out, depth + 1);
    return;
  }
  if (typeof node === 'object') {
    for (const k of Object.keys(node)) {
      if (/cash|revenue|contract|measure|value|data|amount|订单|现金/i.test(k) || depth < 2) {
        flattenNumsFromNode(node[k], out, depth + 1);
      }
    }
  }
}

/**
 * Zip parallel dim/measure arrays (common QuickBI / pivot shape).
 * headers[i] contains EGSS, values[i] contains measures.
 */
function zipParallelArrays(node, out, trail = []) {
  if (!node || typeof node !== 'object' || trail.length > 10) return;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) zipParallelArrays(node[i], out, trail.concat(String(i)));
    return;
  }
  const keys = Object.keys(node);
  const lower = Object.fromEntries(keys.map((k) => [k.toLowerCase(), k]));
  const dimKeys = ['headers', 'header', 'dimensions', 'dimensionvalues', 'rows', 'rowheaders', 'xaxis', 'categories', 'fields'];
  const measKeys = ['values', 'value', 'measures', 'measurevalues', 'data', 'datas', 'yaxis', 'cells', 'originvalues'];
  let dimArr = null;
  let measArr = null;
  for (const dk of dimKeys) {
    if (lower[dk] && Array.isArray(node[lower[dk]])) {
      dimArr = node[lower[dk]];
      break;
    }
  }
  for (const mk of measKeys) {
    if (lower[mk] && Array.isArray(node[lower[mk]]) && node[lower[mk]] !== dimArr) {
      measArr = node[lower[mk]];
      break;
    }
  }
  if (dimArr && measArr && dimArr.length && measArr.length) {
    const n = Math.min(dimArr.length, measArr.length);
    for (let i = 0; i < n; i++) {
      const name =
        asEgss(dimArr[i]) ||
        (Array.isArray(dimArr[i])
          ? dimArr[i].map(asEgss).find(Boolean)
          : null) ||
        normName(JSON.stringify(dimArr[i]));
      if (!name) continue;
      const nums = [];
      flattenNumsFromNode(measArr[i], nums);
      if (nums.length) out.push({ name, trail: trail.concat('zip', String(i)).slice(-6), nums, rawRow: [name, ...nums.slice(0, 4)] });
    }
  }
  for (const k of keys) {
    zipParallelArrays(node[k], out, trail.concat(k));
  }
}

/**
 * Recursively walk JSON; collect EGSS leaf candidates with nearby numbers.
 */
function walkForEgss(node, out, trail = []) {
  if (node == null) return;
  const unwrapped = unwrapCell(node);
  if (unwrapped !== node && (typeof unwrapped === 'string' || typeof unwrapped === 'number')) {
    if (typeof unwrapped === 'string') {
      const name = normName(unwrapped);
      if (name) out.push({ name, trail: trail.slice(-6), nums: [], raw: unwrapped });
    }
    return;
  }
  if (typeof node === 'string') {
    const name = normName(node);
    if (name) out.push({ name, trail: trail.slice(-6), nums: [], raw: node });
    // Also pull EGSS + trailing numbers from long text blobs
    const re = /EGSS-([A-Za-z0-9_]+)[^\d]{0,24}((\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[^\dEGSS]{1,12}(\d{1,3}(?:,\d{3})+|\d+))?)/gi;
    let m;
    while ((m = re.exec(node)) !== null) {
      const nm = 'EGSS-' + m[1];
      const nums = [...String(m[2]).matchAll(/(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/g)].map((x) =>
        Number(String(x[1]).replace(/,/g, ''))
      );
      if (nums.length) out.push({ name: nm, trail: trail.slice(-4), nums, rawRow: [nm, ...nums] });
    }
    return;
  }
  if (typeof node === 'number') return;
  if (Array.isArray(node)) {
    // Row-like: ["EGSS-foo", 1160, 2, ...] or [{v:"EGSS-foo"},{v:1160},...]
    const flat = node.map(unwrapCell);
    const strIdx = flat.findIndex((x) => typeof x === 'string' && EGSS_RE.test(x));
    if (strIdx >= 0) {
      const name = normName(flat[strIdx]);
      const nums = flat
        .slice(strIdx + 1)
        .map(asNumber)
        .filter((n) => n != null);
      // Also scan nested measure cells in the same row
      if (!nums.length) {
        for (let i = strIdx + 1; i < node.length; i++) flattenNumsFromNode(node[i], nums);
      }
      if (name && nums.length) {
        out.push({ name, trail: trail.slice(-4), nums, rawRow: flat.slice(0, 12) });
      } else if (name) {
        out.push({ name, trail: trail.slice(-4), nums: [], raw: flat[strIdx] });
      }
    }
    // Cell-set row of objects
    if (node.length && node.every((x) => x && typeof x === 'object' && !Array.isArray(x))) {
      const nameCell = node.map(asEgss).find(Boolean);
      if (nameCell) {
        const nums = [];
        for (const cell of node) {
          const n = asNumber(cell);
          if (n != null) nums.push(n);
        }
        if (nums.length) out.push({ name: nameCell, trail: trail.slice(-4), nums, rawRow: node.slice(0, 8) });
      }
    }
    for (let i = 0; i < node.length; i++) {
      walkForEgss(node[i], out, trail.concat(String(i)));
    }
    return;
  }
  if (typeof node === 'object') {
    const keys = Object.keys(node);
    let name = null;
    for (const k of keys) {
      const v = unwrapCell(node[k]);
      if (typeof v === 'string' && EGSS_RE.test(v)) {
        name = normName(v);
        break;
      }
    }
    if (!name) {
      for (const k of keys) {
        if (/name|caption|label|member|dimension|ss/i.test(k)) {
          name = asEgss(node[k]);
          if (name) break;
        }
      }
    }
    if (name) {
      const nums = [];
      for (const k of keys) {
        const n = asNumber(node[k]);
        if (n != null) nums.push(n);
        else if (/cash|revenue|contract|measure|value|amount|订单|现金/i.test(k)) {
          flattenNumsFromNode(node[k], nums);
        }
      }
      if (nums.length) out.push({ name, trail: trail.slice(-4), nums, keys: keys.slice(0, 12) });
      else out.push({ name, trail: trail.slice(-4), nums: [], keys: keys.slice(0, 12) });
    }
    for (const k of keys) {
      if (trail.length > 16) continue;
      walkForEgss(node[k], out, trail.concat(k));
    }
  }
}

function pickCashAndContracts(nums, headerCash) {
  // Prefer leaf cash: not equal to area header; with small contracts nearby.
  const scored = [];
  for (let i = 0; i < nums.length; i++) {
    const n = nums[i];
    if (!looksLikeCash(n)) continue;
    let contracts = 0;
    let contractHit = false;
    for (let j = i + 1; j < Math.min(i + 4, nums.length); j++) {
      if (looksLikeContracts(nums[j])) {
        contracts = nums[j];
        contractHit = true;
        break;
      }
    }
    let score = 0;
    if (headerCash != null && Number(n) === Number(headerCash)) score -= 50; // aggregate
    if (contractHit && contracts > 0 && contracts <= 40) score += 20;
    if (n >= 50 && n <= 20000) score += 10; // typical SS cash band
    if (n > 20000) score -= 5;
    scored.push({ revenueCash: n, contracts, score, idx: i });
  }
  if (!scored.length) return null;
  scored.sort((a, b) => b.score - a.score || a.revenueCash - b.revenueCash);
  return scored[0];
}

function candidatesToRows(candidates, headerCash) {
  const byName = new Map();
  for (const c of candidates) {
    if (!c.name || !c.nums || !c.nums.length) continue;
    const picked = pickCashAndContracts(c.nums, headerCash);
    if (!picked) continue;
    const { revenueCash, contracts } = picked;
    const key = c.name.toLowerCase();
    const prev = byName.get(key);
    // Prefer leaf-sized (smaller) when both look like cash; keep higher score.
    const next = {
      name: c.name,
      revenueCash,
      contracts,
      sample: JSON.stringify(c.rawRow || c.keys || c.trail || '').slice(0, 160),
      _score: picked.score,
    };
    if (
      !prev ||
      next._score > (prev._score || 0) ||
      (next._score === (prev._score || 0) && revenueCash < prev.revenueCash)
    ) {
      byName.set(key, next);
    }
  }
  return Array.from(byName.values()).map(({ _score, ...r }) => r);
}

function parseSsRowsFromJson(payload, headerCash) {
  const candidates = [];
  zipParallelArrays(payload, candidates);
  walkForEgss(payload, candidates);
  const rows = candidatesToRows(candidates, headerCash);
  const sumCash = rows.reduce((a, r) => a + r.revenueCash, 0);
  const sumContracts = rows.reduce((a, r) => a + r.contracts, 0);
  const namesOnly = [
    ...new Set(candidates.map((c) => c.name).filter(Boolean)),
  ];
  return {
    rows,
    sumCash,
    sumContracts,
    candidateHits: candidates.length,
    namesFound: namesOnly.length,
    namesSample: namesOnly.slice(0, 20),
  };
}

function mergeBodyRows(bodies, headerCash) {
  const byName = new Map();
  for (const b of bodies) {
    for (const r of b.rows || []) {
      const k = String(r.name || '').toLowerCase();
      if (!k) continue;
      const prev = byName.get(k);
      // Prefer leaf over aggregate duplicate of same SS
      if (!prev) {
        byName.set(k, { ...r });
        continue;
      }
      const prevAgg = headerCash != null && Number(prev.revenueCash) === Number(headerCash);
      const nextAgg = headerCash != null && Number(r.revenueCash) === Number(headerCash);
      if (prevAgg && !nextAgg) byName.set(k, { ...r });
      else if (!prevAgg && nextAgg) continue;
      else if (r.contracts > 0 && prev.contracts === 0) byName.set(k, { ...r });
      else if (r.revenueCash < prev.revenueCash) byName.set(k, { ...r });
    }
  }
  const rows = Array.from(byName.values());
  return {
    rows,
    sumCash: rows.reduce((a, r) => a + r.revenueCash, 0),
    sumContracts: rows.reduce((a, r) => a + r.contracts, 0),
  };
}

function attachNetworkCapture(page, opts = {}) {
  const maxBodies = opts.maxBodies != null ? opts.maxBodies : 60;
  const maxBodyBytes = opts.maxBodyBytes != null ? opts.maxBodyBytes : 4_000_000;
  const hits = [];
  const bodies = [];
  const rawSnippets = [];

  const onResponse = async (res) => {
    try {
      const url = res.url();
      if (!/quickbi|aliyuncs|bi\.|51talk|igateway|dataset|query|data|measure|cube|dashboard|report|chart|cross/i.test(url)) {
        return;
      }
      if (/\.(js|css|png|jpg|svg|woff2?|map)(\?|$)/i.test(url)) return;
      const status = res.status();
      hits.push({ status, url: url.slice(0, 500), at: new Date().toISOString() });
      if (status < 200 || status >= 300) return;
      if (bodies.length >= maxBodies) return;
      const headers = res.headers() || {};
      const ct = String(headers['content-type'] || headers['Content-Type'] || '');
      if (ct && !/json|text|javascript|octet-stream|xml/i.test(ct)) return;
      let text = null;
      try {
        text = await res.text();
      } catch (_) {
        // Some CDP responses cannot be re-read; try buffer once
        try {
          const buf = await res.buffer();
          text = buf && buf.toString('utf8');
        } catch (_) {
          return;
        }
      }
      if (!text || text.length < 20 || text.length > maxBodyBytes) return;
      const hasEgss = /EGSS-/i.test(text);
      if (!hasEgss && !/"values"\s*:/i.test(text) && !/"measure/i.test(text)) return;

      let json = null;
      try {
        json = JSON.parse(text);
      } catch (_) {
        // JSONP / nested JSON string
        const m = text.match(/\{[\s\S]*\}/);
        if (m) {
          try {
            json = JSON.parse(m[0]);
          } catch (_) {
            // double-encoded string payload
            try {
              const inner = JSON.parse(text);
              if (typeof inner === 'string') json = JSON.parse(inner);
              else return;
            } catch (_) {
              return;
            }
          }
        } else return;
      }
      // Sometimes data is a stringified JSON field
      if (json && typeof json.data === 'string' && /EGSS-|"values"/i.test(json.data)) {
        try {
          json = { ...json, data: JSON.parse(json.data) };
        } catch (_) {}
      }

      const parsed = parseSsRowsFromJson(json);
      if (hasEgss) {
        const egssNames = text.match(EGSS_GLOBAL) || [];
        rawSnippets.push({
          url: url.slice(0, 300),
          egssNameCount: new Set(egssNames.map((s) => s.toLowerCase())).size,
          egssNamesSample: [...new Set(egssNames)].slice(0, 16),
          textHead: text.slice(0, 400).replace(/\s+/g, ' '),
          // Structure hint without dumping full PII-ish payload
          topKeys: json && typeof json === 'object' && !Array.isArray(json) ? Object.keys(json).slice(0, 20) : [],
        });
      }
      bodies.push({
        url: url.slice(0, 400),
        at: new Date().toISOString(),
        ssCount: parsed.rows.length,
        sumCash: parsed.sumCash,
        sumContracts: parsed.sumContracts,
        candidateHits: parsed.candidateHits,
        namesFound: parsed.namesFound,
        namesSample: parsed.namesSample,
        rows: parsed.rows,
      });
    } catch (_) {}
  };

  page.on('response', onResponse);

  return {
    hits,
    bodies,
    rawSnippets,
    detach() {
      try {
        page.off('response', onResponse);
      } catch (_) {}
    },
    bestMatchingHeader(headerCash, headerContracts) {
      // 1) Prefer merged rows across ALL bodies (Expand-all often shards SS across XHRs).
      const merged = mergeBodyRows(bodies, headerCash);
      const mergedCashMatch = Number(merged.sumCash) === Number(headerCash);
      const mergedContractMatch =
        headerContracts == null || Number(merged.sumContracts) === Number(headerContracts);
      if (merged.rows.length >= 3 && mergedCashMatch) {
        return {
          ok: true,
          matched: true,
          rows: merged.rows,
          sumCash: merged.sumCash,
          sumContracts: merged.sumContracts,
          sourceUrl: 'merged-network-bodies',
          reason: 'network-merged-header-match',
          bodiesWithEgss: bodies.filter((b) => b.ssCount > 0 || (b.namesFound || 0) > 0).length,
          mergedSs: merged.rows.length,
        };
      }

      // 2) Per-body match (min 1 row — v1q required >=3 and got best=null).
      const scored = bodies
        .filter((b) => b.rows && b.rows.length >= 1)
        .map((b) => {
          const cashMatch = Number(b.sumCash) === Number(headerCash);
          const contractMatch =
            headerContracts == null || Number(b.sumContracts) === Number(headerContracts);
          return {
            ...b,
            cashMatch,
            contractMatch,
            score:
              (cashMatch ? 1000 : 0) +
              (contractMatch ? 100 : 0) +
              Math.min(b.rows.length, 50) -
              Math.abs(Number(b.sumCash) - Number(headerCash)) / 1000,
          };
        })
        .sort((a, b) => b.score - a.score);
      const best = scored[0] || null;
      if (best && best.cashMatch && best.rows.length >= 3) {
        return {
          ok: true,
          matched: true,
          rows: best.rows,
          sumCash: best.sumCash,
          sumContracts: best.sumContracts,
          sourceUrl: best.url,
          reason: 'network-json-header-match',
          bodiesWithEgss: bodies.filter((b) => b.ssCount > 0).length,
        };
      }

      return {
        ok: false,
        matched: false,
        best: best
          ? {
              ssCount: best.rows.length,
              sumCash: best.sumCash,
              sumContracts: best.sumContracts,
              url: best.url,
            }
          : merged.rows.length
            ? {
                ssCount: merged.rows.length,
                sumCash: merged.sumCash,
                sumContracts: merged.sumContracts,
                url: 'merged-network-bodies',
              }
            : null,
        merged: {
          ssCount: merged.rows.length,
          sumCash: merged.sumCash,
          sumContracts: merged.sumContracts,
          cashMatch: mergedCashMatch,
          contractMatch: mergedContractMatch,
        },
        bodiesWithEgss: bodies.filter((b) => b.ssCount > 0 || (b.namesFound || 0) > 0).length,
        reason: 'network-no-header-match',
      };
    },
    writeDebug(outPath) {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      const merged = mergeBodyRows(bodies, null);
      fs.writeFileSync(
        outPath,
        JSON.stringify(
          {
            at: new Date().toISOString(),
            hitCount: hits.length,
            bodyCount: bodies.length,
            merged: {
              ssCount: merged.rows.length,
              sumCash: merged.sumCash,
              sumContracts: merged.sumContracts,
              rowsSample: merged.rows.slice(0, 16),
            },
            hits: hits.slice(0, 80),
            bodies: bodies.map((b) => ({
              url: b.url,
              ssCount: b.ssCount,
              sumCash: b.sumCash,
              sumContracts: b.sumContracts,
              candidateHits: b.candidateHits,
              namesFound: b.namesFound,
              namesSample: b.namesSample,
              rowsSample: (b.rows || []).slice(0, 8),
            })),
            rawSnippets: rawSnippets.slice(0, 12),
          },
          null,
          2
        ),
        'utf8'
      );
    },
  };
}

/**
 * After Expand-all, wait briefly for BI XHRs that contain EGSS rows matching header.
 */
async function waitForNetworkSsMatch(capture, headerCash, headerContracts, waitSec) {
  const deadline = Date.now() + (waitSec || 45) * 1000;
  let last = capture.bestMatchingHeader(headerCash, headerContracts);
  while (Date.now() < deadline) {
    last = capture.bestMatchingHeader(headerCash, headerContracts);
    if (last.matched) return last;
    await sleep(1500);
  }
  return last;
}

module.exports = {
  attachNetworkCapture,
  waitForNetworkSsMatch,
  parseSsRowsFromJson,
  walkForEgss,
  mergeBodyRows,
  zipParallelArrays,
  unwrapCell,
};
