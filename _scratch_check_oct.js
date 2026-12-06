const fs = require('fs');
const https = require('https');

function scan(label, s) {
  const oct = [...s.matchAll(/October[^"']{0,60}/g)].slice(0, 12).map((x) => x[0]);
  const kick = [...s.matchAll(/Kickoff[^"']{0,40}/g)].slice(0, 8).map((x) => x[0]);
  const dec = [...s.matchAll(/December[^"']{0,40}/g)].slice(0, 8).map((x) => x[0]);
  console.log(label, { octCount: (s.match(/October/g) || []).length, kickCount: (s.match(/Kickoff/g) || []).length, decCount: (s.match(/December/g) || []).length, oct, kick, dec });
}

scan('LOCAL dashboard.js', fs.readFileSync('dashboard.js', 'utf8'));

function get(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    }).on('error', reject);
  });
}

(async () => {
  const js = await get('https://husseinelaasar.github.io/big-team-01-dashboard/dashboard.js?nocache=' + Date.now());
  scan('LIVE dashboard.js', js);
  const live = await get('https://husseinelaasar.github.io/big-team-01-dashboard/live_crm_data.js?nocache=' + Date.now());
  const m = live.match(/window\.__LIVE_CRM_DATA__\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
  if (!m) {
    console.log('LIVE live_crm_data parse fail', live.slice(0, 200));
    return;
  }
  const d = JSON.parse(m[1]);
  console.log('LIVE live_crm_data', {
    month: d.meta && d.meta.monthLabel,
    cash: d.kpis && d.kpis.totalCash,
    target: d.kpis && d.kpis.totalTarget,
    ach: d.kpis && d.kpis.sectorAchPct,
    pending: d.meta && (d.meta.cashTargetsPending || d.meta.CASH_TARGETS_PENDING),
  });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
