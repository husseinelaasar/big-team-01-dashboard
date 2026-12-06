'use strict';
const https = require('https');
const fs = require('fs');
const path = require('path');

function get(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' } }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8'), headers: res.headers })
        );
      })
      .on('error', reject);
  });
}

function parseLive(body) {
  const m = body.match(/window\.__LIVE_CRM_DATA__\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
  if (!m) return null;
  return JSON.parse(m[1]);
}

(async () => {
  const bust = Date.now();
  const base = 'https://husseinelaasar.github.io/big-team-01-dashboard';
  const [html, live, dash] = await Promise.all([
    get(`${base}/?nocache=${bust}`),
    get(`${base}/live_crm_data.js?nocache=${bust}`),
    get(`${base}/dashboard.js?nocache=${bust}`),
  ]);
  const d = parseLive(live.body);
  const teams = d && (d.teams || d.smallTeams || {});
  const reps = d && (d.reps || d.salesSpecialists || d.ssList || []);
  const repArr = Array.isArray(reps) ? reps : Object.values(reps || {});
  const teamSumCash = Object.values(teams || {}).reduce((s, t) => s + Number((t && (t.cash || t.totalCash)) || 0), 0);
  const repSumCash = repArr.reduce((s, r) => s + Number((r && (r.cash || r.totalCash)) || 0), 0);

  const report = {
    fetchedAt: new Date().toISOString(),
    htmlStatus: html.status,
    liveStatus: live.status,
    dashStatus: dash.status,
    htmlCacheBust: (html.body.match(/dashboard\.js\?v=([^"']+)/) || [])[1] || null,
    monthHits: {
      December: (html.body.match(/December/g) || []).length,
      October: (html.body.match(/October/g) || []).length,
      Kickoff: (html.body.match(/Kickoff/g) || []).length,
      jsDecember: (dash.body.match(/December/g) || []).length,
      jsOctober: (dash.body.match(/October/g) || []).length,
      jsKickoff: (dash.body.match(/Kickoff/g) || []).length,
    },
    liveMeta: d && d.meta,
    liveKpis: d && d.kpis,
    consistency: {
      teamCount: Object.keys(teams || {}).length,
      repCount: repArr.length,
      teamSumCash,
      repSumCash,
      kpiCash: d && d.kpis && d.kpis.totalCash,
      kpiTarget: d && d.kpis && d.kpis.totalTarget,
      achPct:
        d && d.kpis && d.kpis.totalTarget
          ? (Number(d.kpis.totalCash) / Number(d.kpis.totalTarget)) * 100
          : null,
      cashVsTeamsDiff:
        d && d.kpis ? Number(d.kpis.totalCash) - teamSumCash : null,
      cashVsRepsDiff: d && d.kpis ? Number(d.kpis.totalCash) - repSumCash : null,
    },
    topKeys: d ? Object.keys(d) : [],
  };

  const outPath = path.join(__dirname, '_audit_live_parse_report.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  console.log('WROTE', outPath);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
