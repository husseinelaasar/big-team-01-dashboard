'use strict';

/**
 * Offline unit check for EGSS JSON walker (no Chrome).
 * Run: node src/test_lens_ss_network_capture.js
 */

const assert = require('assert');
const {
  parseSsRowsFromJson,
  mergeBodyRows,
  unwrapCell,
  scrubMetaStrings,
} = require('./lens_ss_network_capture');

const sampleRows = [
  ['EGSS-ashraqatal', 1160, 2],
  ['EGSS-mahmoud04', 5560, 4],
  ['EGSS-titooooo', 1600, 2],
  ['EGSS-alihesham01', 1020, 1],
  ['EGSS-ehabzaky01', 880, 1],
  ['EGSS-ibrahimismaiel', 1020, 1],
  ['EGSS-mahmoudkhamis', 880, 1],
  ['EGSS-omarmoneb', 1820, 2],
  ['EGSS-amrsafwat', 660, 1],
  ['EGSS-marwaahmed', 1020, 1],
  ['EGSS-mohamedha', 1740, 2],
  ['EGSS-ahmedshoukry', 880, 1],
];

const sample = { data: { values: sampleRows } };
const parsed = parseSsRowsFromJson(sample, 18240);
assert.strictEqual(parsed.rows.length, 12, 'expected 12 SS rows');
assert.strictEqual(parsed.sumCash, 18240, 'sumCash must match fixture header 18240');
assert.strictEqual(parsed.sumContracts, 19, 'sumContracts must match fixture 19');

const objects = {
  result: sampleRows.map(([name, revenueCash, contracts]) => ({
    dim: name,
    revenueCash,
    contracts,
  })),
};
assert.strictEqual(parseSsRowsFromJson(objects, 18240).sumCash, 18240);

const cells = {
  data: {
    values: sampleRows.map(([name, cash, contracts]) => [{ v: name }, { v: cash }, { v: contracts }]),
  },
};
assert.strictEqual(parseSsRowsFromJson(cells, 18240).sumCash, 18240, 'cell wrappers');

const parallel = {
  data: {
    headers: sampleRows.map(([name]) => [name]),
    values: sampleRows.map(([, cash, contracts]) => [cash, contracts]),
  },
};
assert.strictEqual(parseSsRowsFromJson(parallel, 18240).sumCash, 18240, 'parallel headers/values');

const fragments = [];
for (let i = 0; i < sampleRows.length; i += 2) {
  const chunk = sampleRows.slice(i, i + 2);
  const p = parseSsRowsFromJson({ data: { values: chunk } }, 18240);
  fragments.push({ rows: p.rows, ssCount: p.rows.length, sumCash: p.sumCash, sumContracts: p.sumContracts });
}
const merged = mergeBodyRows(fragments, 18240);
assert.strictEqual(merged.sumCash, 18240, 'merged sum matches header');

// Live fail shape: OLAP envelope with EGSS inside SQL + duration nums (must NOT become SS cash)
const olapFalse = {
  queryId: 'q1',
  dsId: 'd1',
  cubeId: 'c1',
  logView: 'x',
  pollKey: 'p1',
  sql: "select * from t where ss='EGSS-hussienmo'",
  success: true,
  resultCount: 1,
  initialSql: "select EGSS-hussienmo",
  totalDuration: 5003,
  connectDBDuration: 83,
  queryDuration: 120,
};
const scrubbed = scrubMetaStrings(olapFalse);
const falseParsed = parseSsRowsFromJson(scrubbed, 29340);
assert.strictEqual(
  falseParsed.rows.filter((r) => /hussienmo/i.test(r.name)).length,
  0,
  'must reject EGSS-from-SQL + duration false positive'
);

// Parallel name list + measure rows under data (pollKey-like)
const pollLike = {
  success: true,
  data: {
    rows: sampleRows.map(([n]) => n),
    values: sampleRows.map(([, c, k]) => [c, k]),
  },
};
assert.strictEqual(parseSsRowsFromJson(pollLike, 18240).sumCash, 18240, 'poll-like rows/values');

assert.strictEqual(unwrapCell({ v: 'EGSS-foo' }), 'EGSS-foo');

console.log('[test] lens_ss_network_capture OK v1s sql-scrub/merge/parallel');
