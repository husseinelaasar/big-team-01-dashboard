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

// QuickBI cell wrappers {v:...}
const cells = {
  data: {
    values: sampleRows.map(([name, cash, contracts]) => [{ v: name }, { v: cash }, { v: contracts }]),
  },
};
assert.strictEqual(parseSsRowsFromJson(cells, 18240).sumCash, 18240, 'cell wrappers');

// Parallel headers/values (v1q miss pattern: dims separate from measures)
const parallel = {
  data: {
    headers: sampleRows.map(([name]) => [name]),
    values: sampleRows.map(([, cash, contracts]) => [cash, contracts]),
  },
};
const parallelParsed = parseSsRowsFromJson(parallel, 18240);
assert.strictEqual(parallelParsed.sumCash, 18240, 'parallel headers/values');
assert.strictEqual(parallelParsed.rows.length, 12);

// Fragmented bodies: each XHR has 1-2 rows (live best=null with bodiesWithEgss=5)
const fragments = [];
for (let i = 0; i < sampleRows.length; i += 2) {
  const chunk = sampleRows.slice(i, i + 2);
  const p = parseSsRowsFromJson({ data: { values: chunk } }, 18240);
  fragments.push({ rows: p.rows, ssCount: p.rows.length, sumCash: p.sumCash, sumContracts: p.sumContracts });
}
assert.ok(fragments.every((f) => f.ssCount > 0 && f.ssCount < 3), 'fragments are small');
const merged = mergeBodyRows(fragments, 18240);
assert.strictEqual(merged.rows.length, 12, 'merged across bodies');
assert.strictEqual(merged.sumCash, 18240, 'merged sum matches header');

assert.strictEqual(unwrapCell({ v: 'EGSS-foo' }), 'EGSS-foo');
assert.strictEqual(unwrapCell({ v: 1160 }), 1160);

// Prefer leaf over aggregate duplicate of header on same name
const withAgg = parseSsRowsFromJson(
  {
    data: {
      values: [
        ['EGSS-ashraqatal', 18240, 19],
        ['EGSS-ashraqatal', 1160, 2],
        ...sampleRows.slice(1),
      ],
    },
  },
  18240
);
const ash = withAgg.rows.find((r) => /ashraqatal/i.test(r.name));
assert.ok(ash && ash.revenueCash === 1160, 'prefer leaf cash over header aggregate');

console.log(
  '[test] lens_ss_network_capture OK row/parallel/cells/merge/leaf ss=' +
    parsed.rows.length +
    ' sum=' +
    parsed.sumCash
);
