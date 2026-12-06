'use strict';
const fs = require('fs');
const s = fs.readFileSync('dashboard.js', 'utf8');
const pats = ['LIVE_CRM', 'dayOfMonth', 'December', 'Kickoff', 'October', 'sourceReps'];
for (const p of pats) {
  console.log(p, (s.match(new RegExp(p, 'g')) || []).length);
}
const dec = [...s.matchAll(/December(?:\\x20| )[^"']{0,50}/g)].slice(0, 8).map((x) => x[0]);
console.log('decHits', dec);
