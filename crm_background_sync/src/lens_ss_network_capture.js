'use strict';

/**
 * Capture QuickBI / Lens XHR JSON after Expand-all and extract EGSS-* SS cash rows.
 * Prefer this over hierarchy Export xlsx when downloads fail.
 *
 * No invented totals: caller must still gate sum(SS) === Lens header REVENUE CASH.
 */

const fs = require('fs');
const path = require('path');

const EGSS_RE = /\bEGSS-([A-Za-z0-9_]+)\b/i;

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

/**
 * Recursively walk JSON; collect EGSS leaf candidates with nearby numbers.
 */
function walkForEgss(node, out, trail = []) {
  if (node == null) return;
  if (typeof node === 'string') {
    const name = normName(node);
    if (name) out.push({ name, trail: trail.slice(-6), nums: [], raw: node });
    return;
  }
  if (typeof node === 'number') return;
  if (Array.isArray(node)) {
    // Row-like: ["EGSS-foo", 1160, 2, ...]
    const strIdx = node.findIndex((x) => typeof x === 'string' && EGSS_RE.test(x));
    if (strIdx >= 0) {
      const name = normName(node[strIdx]);
      const nums = node
        .slice(strIdx + 1)
        .filter((x) => typeof x === 'number' || (typeof x === 'string' && /^\d+(\.\d+)?$/.test(String(x).replace(/,/g, ''))))
        .map((x) => (typeof x === 'number' ? x : Number(String(x).replace(/,/g, ''))));
      if (name && nums.length) {
        out.push({ name, trail: trail.slice(-4), nums, rawRow: node.slice(0, 12) });
      }
    }
    for (let i = 0; i < node.length; i++) {
      walkForEgss(node[i], out, trail.concat(String(i)));
    }
    return;
  }
  if (typeof node === 'object') {
    // Object with name/code + value fields
    const keys = Object.keys(node);
    let name = null;
    for (const k of keys) {
      const v = node[k];
      if (typeof v === 'string' && EGSS_RE.test(v)) {
        name = normName(v);
        break;
      }
    }
    if (name) {
      const nums = [];
      for (const k of keys) {
        const v = node[k];
        if (typeof v === 'number') nums.push(v);
        else if (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.replace(/,/g, ''))) {
          nums.push(Number(v.replace(/,/g, '')));
        }
      }
      if (nums.length) out.push({ name, trail: trail.slice(-4), nums, keys: keys.slice(0, 12) });
    }
    for (const k of keys) {
      // Cap depth explosion on huge payloads
      if (trail.length > 14) continue;
      walkForEgss(node[k], out, trail.concat(k));
    }
  }
}

function candidatesToRows(candidates) {
  const byName = new Map();
  for (const c of candidates) {
    if (!c.name || !c.nums || !c.nums.length) continue;
    let cashIdx = c.nums.findIndex((n) => looksLikeCash(n));
    if (cashIdx < 0) continue;
    const revenueCash = c.nums[cashIdx];
    let contracts = 0;
    for (let i = cashIdx + 1; i < Math.min(cashIdx + 4, c.nums.length); i++) {
      if (looksLikeContracts(c.nums[i])) {
        contracts = c.nums[i];
        break;
      }
    }
    const prev = byName.get(c.name.toLowerCase());
    // Prefer larger cash if duplicates (aggregates vs leaf — leaf usually smaller;
    // keep first leaf-sized; if duplicate names, keep max cash seen for that SS).
    if (!prev || revenueCash >= prev.revenueCash) {
      byName.set(c.name.toLowerCase(), {
        name: c.name,
        revenueCash,
        contracts,
        sample: JSON.stringify(c.rawRow || c.keys || c.trail || '').slice(0, 160),
      });
    }
  }
  return Array.from(byName.values());
}

function parseSsRowsFromJson(payload) {
  const candidates = [];
  walkForEgss(payload, candidates);
  const rows = candidatesToRows(candidates);
  const sumCash = rows.reduce((a, r) => a + r.revenueCash, 0);
  const sumContracts = rows.reduce((a, r) => a + r.contracts, 0);
  return { rows, sumCash, sumContracts, candidateHits: candidates.length };
}

function attachNetworkCapture(page, opts = {}) {
  const maxBodies = opts.maxBodies != null ? opts.maxBodies : 40;
  const maxBodyBytes = opts.maxBodyBytes != null ? opts.maxBodyBytes : 2_500_000;
  const hits = [];
  const bodies = [];

  const onResponse = async (res) => {
    try {
      const url = res.url();
      if (!/quickbi|aliyuncs|bi\.|51talk|igateway|dataset|query|data|measure|cube|dashboard/i.test(url)) {
        return;
      }
      // Skip static assets
      if (/\.(js|css|png|jpg|svg|woff2?)(\?|$)/i.test(url)) return;
      const status = res.status();
      hits.push({ status, url: url.slice(0, 500), at: new Date().toISOString() });
      if (status < 200 || status >= 300) return;
      if (bodies.length >= maxBodies) return;
      const headers = res.headers() || {};
      const ct = String(headers['content-type'] || headers['Content-Type'] || '');
      if (ct && !/json|text|javascript|octet-stream/i.test(ct)) return;
      let text = null;
      try {
        text = await res.text();
      } catch (_) {
        return;
      }
      if (!text || text.length < 20 || text.length > maxBodyBytes) return;
      if (!/EGSS-/i.test(text) && !/"values"\s*:/i.test(text)) return;
      let json = null;
      try {
        json = JSON.parse(text);
      } catch (_) {
        // Sometimes JSONP or double-encoded
        const m = text.match(/\{[\s\S]*\}/);
        if (m) {
          try {
            json = JSON.parse(m[0]);
          } catch (_) {
            return;
          }
        } else return;
      }
      const parsed = parseSsRowsFromJson(json);
      bodies.push({
        url: url.slice(0, 400),
        at: new Date().toISOString(),
        ssCount: parsed.rows.length,
        sumCash: parsed.sumCash,
        sumContracts: parsed.sumContracts,
        candidateHits: parsed.candidateHits,
        rows: parsed.rows,
      });
    } catch (_) {}
  };

  page.on('response', onResponse);

  return {
    hits,
    bodies,
    detach() {
      try {
        page.off('response', onResponse);
      } catch (_) {}
    },
    bestMatchingHeader(headerCash, headerContracts) {
      const scored = bodies
        .filter((b) => b.rows && b.rows.length >= 3)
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
      if (best && best.cashMatch) {
        return {
          ok: true,
          matched: true,
          rows: best.rows,
          sumCash: best.sumCash,
          sumContracts: best.sumContracts,
          sourceUrl: best.url,
          reason: 'network-json-header-match',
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
          : null,
        bodiesWithEgss: bodies.filter((b) => b.ssCount > 0).length,
        reason: 'network-no-header-match',
      };
    },
    writeDebug(outPath) {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(
        outPath,
        JSON.stringify(
          {
            at: new Date().toISOString(),
            hitCount: hits.length,
            bodyCount: bodies.length,
            hits: hits.slice(0, 80),
            bodies: bodies.map((b) => ({
              url: b.url,
              ssCount: b.ssCount,
              sumCash: b.sumCash,
              sumContracts: b.sumContracts,
              candidateHits: b.candidateHits,
              rowsSample: (b.rows || []).slice(0, 8),
            })),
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
};
