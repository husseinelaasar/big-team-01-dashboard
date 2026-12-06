'use strict';
const https = require('https');

function get(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'Cache-Control': 'no-cache' } }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') })
        );
      })
      .on('error', reject);
  });
}

(async () => {
  const bust = Date.now();
  const js = await get(
    'https://husseinelaasar.github.io/big-team-01-dashboard/dashboard.js?nocache=' + bust
  );
  const live = await get(
    'https://husseinelaasar.github.io/big-team-01-dashboard/live_crm_data.js?nocache=' + bust
  );
  const html = await get(
    'https://husseinelaasar.github.io/big-team-01-dashboard/?nocache=' + bust
  );

  const m = live.body.match(/window\.__LIVE_CRM_DATA__\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
  let liveMeta = null;
  if (m) {
    const d = JSON.parse(m[1]);
    liveMeta = {
      month: d.meta && d.meta.monthLabel,
      cash: d.kpis && d.kpis.totalCash,
      target: d.kpis && d.kpis.totalTarget,
      ach: d.kpis && d.kpis.sectorAchPct,
      contracts: d.kpis && d.kpis.totalContracts,
    };
  }

  const result = {
    htmlStatus: html.status,
    htmlDecember: (html.body.match(/December/g) || []).length,
    htmlOctober: (html.body.match(/October/g) || []).length,
    htmlKickoff: (html.body.match(/Kickoff/g) || []).length,
    htmlCache: (html.body.match(/dashboard\.js\?v=([^"']+)/) || [])[1] || null,
    jsStatus: js.status,
    jsOctober: (js.body.match(/October/g) || []).length,
    jsKickoff: (js.body.match(/Kickoff/g) || []).length,
    jsDecember: (js.body.match(/December/g) || []).length,
    liveMeta,
  };
  console.log(JSON.stringify(result, null, 2));
  const ok =
    result.jsKickoff === 0 &&
    result.jsOctober === 0 &&
    liveMeta &&
    liveMeta.month &&
    String(liveMeta.month).includes('December') &&
    Number(liveMeta.target) >= 100000 &&
    Number(liveMeta.cash) > 0;
  if (!ok) {
    console.error('LIVE_NOT_READY');
    process.exit(2);
  }
  console.log('LIVE_OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
