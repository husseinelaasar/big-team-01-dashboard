'use strict';

/**
 * Offline unit check for EGSS JSON walker (no Chrome).
 * Run: node src/test_lens_ss_network_capture.js
 */

const assert = require('assert');
const { parseSsRowsFromJson } = require('./lens_ss_network_capture');

const sample = {
  data: {
    values: [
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
    ],
  },
};

const parsed = parseSsRowsFromJson(sample);
assert.strictEqual(parsed.rows.length, 12, 'expected 12 SS rows');
assert.strictEqual(parsed.sumCash, 18240, 'sumCash must match fixture header 18240');
assert.strictEqual(parsed.sumContracts, 19, 'sumContracts must match fixture 19');

const objects = {
  result: sample.data.values.map(([name, revenueCash, contracts]) => ({
    dim: name,
    revenueCash,
    contracts,
  })),
};
const parsedObj = parseSsRowsFromJson(objects);
assert.strictEqual(parsedObj.sumCash, 18240);

console.log('[test] lens_ss_network_capture OK ss=' + parsed.rows.length + ' sum=' + parsed.sumCash);
