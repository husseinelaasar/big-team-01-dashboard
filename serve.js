const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { URL } = require('url');
const { execFileSync } = require('child_process');
const { runLiveSync } = require('./crm_live_sync');

const LIVE_SNAP_PATH = path.join(__dirname, 'live_crm_snapshot.json');
const FAST_SYNC_INTERVAL_MS = 5 * 60 * 1000;
const FULL_SYNC_INTERVAL_MS = 30 * 60 * 1000;

const liveSyncState = {
  inProgress: false,
  activeMode: null,
  lastFastSyncAt: null,
  lastFullSyncAt: null,
  lastDurationMs: null,
  lastError: null,
  nextFastSyncAt: new Date(Date.now() + FAST_SYNC_INTERVAL_MS).toISOString(),
  nextFullSyncAt: new Date(Date.now() + FULL_SYNC_INTERVAL_MS).toISOString()
};
let activeSyncPromise = null;

async function triggerLiveSync(mode = 'fast', forceExcel = false) {
  if (activeSyncPromise) return activeSyncPromise;
  liveSyncState.inProgress = true;
  liveSyncState.activeMode = mode;
  liveSyncState.lastError = null;
  activeSyncPromise = (async () => {
    try {
      const snap = await runLiveSync({ mode, forceExcel });
      const nowIso = new Date().toISOString();
      liveSyncState.lastFastSyncAt = nowIso;
      if (mode === 'full') liveSyncState.lastFullSyncAt = nowIso;
      liveSyncState.lastDurationMs = snap.meta?.syncDurationMs || null;
      liveSyncState.nextFastSyncAt = new Date(Date.now() + FAST_SYNC_INTERVAL_MS).toISOString();
      if (mode === 'full') {
        liveSyncState.nextFullSyncAt = new Date(Date.now() + FULL_SYNC_INTERVAL_MS).toISOString();
      }
      console.log(`[Auto-Sync OK] mode=${mode} cash=$${snap.kpis.totalCash} orders=${snap.kpis.totalContracts} calls=${snap.crm360?.calls?.summary?.totalCalls || 0} (${snap.meta.syncDurationMs}ms)`);
      return snap;
    } catch (err) {
      liveSyncState.lastError = err.message || String(err);
      console.error(`[Auto-Sync ERROR] mode=${mode}:`, err.message || err);
      throw err;
    } finally {
      liveSyncState.inProgress = false;
      liveSyncState.activeMode = null;
      activeSyncPromise = null;
    }
  })();
  return activeSyncPromise;
}

const PORT = 8080;

/** JSON.stringify converts NaN→null, but some sync payloads were previously
 *  hand-printed with literal NaN and broke fetch().json() on the dashboard. */
function safeJsonStringify(value) {
  return JSON.stringify(value, (_key, v) => {
    if (typeof v === 'number' && !Number.isFinite(v)) return null;
    return v;
  });
}
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

const CHAT_GROUPS = {
  mega: 'cidx9ITXJyqktd2CvhI8op0Ig==',    // Big Team Champs - Mega (26 members)
  updates: 'cidYhX/JCJvNbl0xGGtuL8qdg==', // Big Team 01 updates (5 members)
  leaders: 'cidhasF9F02Sb+TdRuVHmBVRg=='  // Big Team Leaders Only (5 members)
};

const NODE_BIN_CANDIDATES = [
  'C:\\Program Files\\nodejs\\node.exe',
  'C:\\Program Files (x86)\\nodejs\\node.exe',
  'node'
];
const nodeExe = NODE_BIN_CANDIDATES.find(p => fs.existsSync(p)) || 'node';
const dwsJsCandidates = [
  'C:\\Users\\husse\\AppData\\Roaming\\npm\\node_modules\\dingtalk-workspace-cli\\bin\\dws.js',
  path.join(process.env.APPDATA || '', 'npm', 'node_modules', 'dingtalk-workspace-cli', 'bin', 'dws.js')
];
const dwsJs = dwsJsCandidates.find(p => fs.existsSync(p)) || '';

const server = http.createServer((req, res) => {
  // Global CORS headers for cross-origin local access (e.g., file:/// origin)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  let reqPath = req.url.split('?')[0];

  // API 0A: Get Live CRM Snapshot & Auto-Sync Status
  if (req.method === 'GET' && reqPath === '/api/live-crm') {
    let snap = null;
    if (fs.existsSync(LIVE_SNAP_PATH)) {
      try {
        snap = JSON.parse(fs.readFileSync(LIVE_SNAP_PATH, 'utf8'));
      } catch {}
    }
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate'
    });
    res.end(safeJsonStringify({
      success: !!snap,
      syncState: liveSyncState,
      data: snap
    }));
    return;
  }

  // API 0B: Trigger On-Demand Live CRM Sync (Fast 5s APIs or Full 8-BI Chrome)
  if (req.method === 'POST' && reqPath === '/api/sync-live-crm') {
    let chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', async () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        let body = {};
        if (raw) { try { body = JSON.parse(raw); } catch {} }
        const uObj = new URL(req.url, `http://localhost:${PORT}`);
        const mode = (uObj.searchParams.get('mode') || body.mode || 'fast') === 'full' ? 'full' : 'fast';
        const forceExcel = uObj.searchParams.get('excel') === '1' || !!body.forceExcel;
        const snap = await triggerLiveSync(mode, forceExcel);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store'
        });
        res.end(safeJsonStringify({
          success: true,
          syncState: liveSyncState,
          data: snap
        }));
      } catch (err) {
        // If wipe-guard fired, still return prior good snapshot so UI can soft-reload.
        const prior = err && err.previous ? err.previous : null;
        res.writeHead(err && err.code === 'CASH_WIPE_GUARD' ? 409 : 500, {
          'Content-Type': 'application/json; charset=utf-8'
        });
        res.end(safeJsonStringify({
          success: false,
          error: err.message || String(err),
          code: err && err.code ? err.code : undefined,
          syncState: liveSyncState,
          data: prior
        }));
      }
    });
    return;
  }

  // API 1: Direct Table/Card Snapshot Broadcast to DingTalk Mega Group
  if (req.method === 'POST' && (reqPath === '/api/send-table-to-dingtalk' || reqPath === '/api/send-table-to-mega')) {
    let chunks = [];
    req.on('data', chunk => { chunks.push(chunk); });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        const payload = JSON.parse(raw);
        const title = payload.title || 'Executive Performance Snapshot';
        const groupKey = (payload.group || 'mega').toLowerCase();
        const targetChatId = CHAT_GROUPS[groupKey] || CHAT_GROUPS.mega;
        const base64Data = payload.imageData;

        if (!base64Data || !base64Data.includes('base64,')) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, error: 'Missing base64 imageData' }));
          return;
        }

        const snapDir = path.join(__dirname, 'scratch', 'table_snapshots');
        if (!fs.existsSync(snapDir)) {
          fs.mkdirSync(snapDir, { recursive: true });
        }

        const base64Clean = base64Data.split('base64,')[1];
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const safeTitle = (payload.fileName || title).replace(/[^a-zA-Z0-9_\u0600-\u06FF-]/g, '_');
        const filename = `snap_${safeTitle}_${timestamp}.png`;
        const filePath = path.join(snapDir, filename);
        fs.writeFileSync(filePath, Buffer.from(base64Clean, 'base64'));

        const relPath = `./scratch/table_snapshots/${filename}`;
        const dateStr = new Date().toISOString().split('T')[0];

        const markdownText = `### 📊 **${title}**\n> 📅 **التاريخ:** ${dateStr} | 👥 **المجموعة المستهدفة:** Big Team Champs - Mega 🚀\n> 🏢 **51Talk Big Team 01** — Senior Manager: Hussein El A'sar\n\n![${title}](${relPath})`;

        if (!dwsJs || !fs.existsSync(dwsJs)) {
          throw new Error('DingTalk dws.js CLI executable not found at: ' + dwsJs);
        }

        const args = [
          dwsJs,
          'chat', '+messages-send',
          '--as', 'user',
          '--chat-id', targetChatId,
          '--markdown', markdownText
        ];
        if (payload.dryRun) {
          args.push('--dry-run');
        }
        args.push('-y');

        const megaLogPath = path.join(__dirname, 'scratch', 'mega_send.log');
        const logLine = (obj) => {
          try {
            fs.appendFileSync(
              megaLogPath,
              JSON.stringify(Object.assign({ at: new Date().toISOString() }, obj)) + '\n',
              'utf8'
            );
          } catch (_e) {}
        };

        console.log(`[DingTalk Broadcast] Sending "${title}" to group [${groupKey}] (${targetChatId})...`);
        logLine({
          event: 'send_start',
          title,
          group: groupKey,
          filename,
          bytes: Buffer.byteLength(base64Clean, 'base64'),
          dryRun: !!payload.dryRun
        });
        const dwsOutput = execFileSync(nodeExe, args, {
          cwd: __dirname,
          encoding: 'utf8',
          timeout: 45000
        });
        console.log(`[DingTalk Broadcast SUCCESS]:\n`, dwsOutput);
        logLine({ event: 'send_ok', title, group: groupKey, filename });

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          success: true,
          message: 'تم إرسال صورة الجدول إلى Mega Group بنجاح!',
          filename: filename,
          group: groupKey,
          chatId: targetChatId,
          output: dwsOutput
        }));
      } catch (err) {
        console.error('[DingTalk Broadcast ERROR]:', err);
        try {
          fs.appendFileSync(
            path.join(__dirname, 'scratch', 'mega_send.log'),
            JSON.stringify({
              at: new Date().toISOString(),
              event: 'send_error',
              error: err && err.message ? err.message : String(err)
            }) + '\n',
            'utf8'
          );
        } catch (_e) {}
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          success: false,
          error: err.message || 'Error executing dws command',
          output: err.stdout || err.stderr || null
        }));
      }
    });
    return;
  }

  // API 2: Legacy Proxy for DingTalk Webhook
  if (req.method === 'POST' && reqPath === '/api/dingtalk') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const webhookUrl = payload.webhook_url;
        const msgText = payload.message || '';
        const title = payload.title || 'تذكرة استرداد ومتابعة - Big Team 01';

        if (!webhookUrl || !webhookUrl.startsWith('https://oapi.dingtalk.com/')) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ errcode: 400, errmsg: 'Invalid or missing DingTalk Webhook URL' }));
          return;
        }

        const dingData = JSON.stringify({
          msgtype: 'markdown',
          markdown: {
            title: title,
            text: msgText
          }
        });

        const parsedUrl = new URL(webhookUrl);
        const options = {
          hostname: parsedUrl.hostname,
          port: 443,
          path: parsedUrl.pathname + parsedUrl.search,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(dingData)
          }
        };

        const dingReq = https.request(options, (dingRes) => {
          let respBody = '';
          dingRes.on('data', d => { respBody += d; });
          dingRes.on('end', () => {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(respBody);
          });
        });

        dingReq.on('error', (e) => {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ errcode: 500, errmsg: e.message }));
        });

        dingReq.write(dingData);
        dingReq.end();
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ errcode: 400, errmsg: err.message }));
      }
    });
    return;
  }

  // API 3: Direct 1-on-1 DingTalk Message to Individual Representative (via dws.exe)
  if (req.method === 'POST' && reqPath === '/api/send-dingtalk-rep') {
    let chunks = [];
    req.on('data', chunk => { chunks.push(chunk); });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        const payload = JSON.parse(raw);
        const rawRep = (payload.rep || '').toString().trim();
        const studentId = (payload.student_id || '').toString().trim();
        const msgText = (payload.message || '').toString().trim();

        if (!rawRep) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, error: 'missing_rep', message: 'لم يتم تحديد اسم الموظف' }));
          return;
        }

        // Load Rep mapping
        const repMapPath = path.join(__dirname, 'scratch', 'rep_dingtalk_ids.json');
        let repMap = {};
        if (fs.existsSync(repMapPath)) {
          try {
            repMap = JSON.parse(fs.readFileSync(repMapPath, 'utf8'));
          } catch(e) {}
        }

        // Helper to normalize rep key
        const normalize = k => k.toLowerCase().replace(/^(egss-|me-egss|me-)/i, '').replace(/[^a-z0-9]/g, '');
        const targetClean = normalize(rawRep);

        let matchedRepKey = null;
        let repInfo = null;

        // 1. Direct match on normalized keys
        for (const [k, v] of Object.entries(repMap)) {
          if (normalize(k) === targetClean) {
            matchedRepKey = k;
            repInfo = v;
            break;
          }
        }

        // 2. Fallback: match by nick or name
        if (!repInfo) {
          for (const [k, v] of Object.entries(repMap)) {
            const nick = normalize(v.nick || '');
            const name = normalize(v.name || '');
            if (nick.includes(targetClean) || targetClean.includes(nick) || (name && name.includes(targetClean))) {
              matchedRepKey = k;
              repInfo = v;
              break;
            }
          }
        }

        if (!repInfo || !repInfo.openDingtalkId) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            success: false,
            error: 'rep_not_found',
            rep: rawRep,
            message: `الموظف [${rawRep}] ليس مسجلاً ضمن ممثلي Big Team 01 في ملف جهات الاتصال (قد يكون من قطاع خارجي). تم نسخ نص التذكرة للحافظة.`
          }));
          return;
        }

        const openDingtalkId = repInfo.openDingtalkId;
        const repName = repInfo.name || repInfo.nick || matchedRepKey;

        // Clean message text of invalid characters/emojis that could disrupt command args
        const cleanMsg = msgText.replace(/[\u200b-\u200f\u2028-\u202f\ufeff]/g, '');

        // Resolve DWS binary (prefer dws.exe native binary, then dws.cmd)
        const dwsExeCandidates = [
          'C:\\Users\\husse\\AppData\\Roaming\\npm\\node_modules\\dingtalk-workspace-cli\\vendor\\dws.exe',
          'C:\\Users\\husse\\AppData\\Roaming\\npm\\dws.cmd'
        ];
        const dwsBinary = dwsExeCandidates.find(p => fs.existsSync(p));

        if (!dwsBinary) {
          throw new Error('DingTalk CLI (dws.exe) not found');
        }

        console.log(`[DingTalk Rep API] 🚀 Sending direct message to ${repName} (${matchedRepKey}) [${openDingtalkId}]...`);

        let dwsOutput = '';
        if (dwsBinary.endsWith('.exe')) {
          dwsOutput = execFileSync(dwsBinary, [
            'chat', '+messages-send',
            '--as', 'user',
            '--open-dingtalk-id', openDingtalkId,
            '--msg-type', 'text',
            '--text', cleanMsg,
            '--ai-tag=false',
            '-y'
          ], {
            cwd: __dirname,
            encoding: 'utf8',
            timeout: 30000
          });
        } else {
          dwsOutput = execFileSync('cmd.exe', [
            '/c', dwsBinary,
            'chat', '+messages-send',
            '--as', 'user',
            '--open-dingtalk-id', openDingtalkId,
            '--msg-type', 'text',
            '--text', cleanMsg,
            '--ai-tag=false',
            '-y'
          ], {
            cwd: __dirname,
            encoding: 'utf8',
            timeout: 30000
          });
        }

        console.log(`[DingTalk Rep API SUCCESS]: Message delivered to ${repName}!`);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          success: true,
          rep: matchedRepKey,
          repName: repName,
          student_id: studentId,
          openDingtalkId: openDingtalkId,
          output: dwsOutput
        }));
      } catch (err) {
        console.error('[DingTalk Rep API ERROR]:', err);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          success: false,
          error: 'dispatch_failed',
          message: err.message || 'خطأ أثناء تنفيذ أمر الإرسال عبر DingTalk',
          output: err.stdout || err.stderr || null
        }));
      }
    });
    return;
  }

  // API 4: Employee Notes Storage (GET /api/notes, POST /api/notes)
  if (reqPath === '/api/notes') {
    const notesFilePath = path.join(__dirname, 'leads', 'employee_notes.json');
    if (req.method === 'GET') {
      let notes = {};
      if (fs.existsSync(notesFilePath)) {
        try {
          notes = JSON.parse(fs.readFileSync(notesFilePath, 'utf8'));
        } catch (e) {
          notes = {};
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: true, notes: notes }));
      return;
    }

    if (req.method === 'POST') {
      let chunks = [];
      req.on('data', chunk => chunks.push(chunk));
      req.on('end', () => {
        try {
          const raw = Buffer.concat(chunks).toString('utf8');
          const noteObj = JSON.parse(raw);
          const sId = String(noteObj.student_id).trim();

          let notes = {};
          if (fs.existsSync(notesFilePath)) {
            try {
              notes = JSON.parse(fs.readFileSync(notesFilePath, 'utf8'));
            } catch (e) {
              notes = {};
            }
          }

          if (!notes[sId]) notes[sId] = [];
          if (!notes[sId].some(n => n.id === noteObj.id)) {
            notes[sId].push(noteObj);
          }

          const leadsDir = path.dirname(notesFilePath);
          if (!fs.existsSync(leadsDir)) fs.mkdirSync(leadsDir, { recursive: true });
          fs.writeFileSync(notesFilePath, JSON.stringify(notes, null, 2), 'utf8');

          console.log(`[Notes API] 📝 New note saved for student #${sId} by ${noteObj.author_name} (${noteObj.author_id})`);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: true, note: noteObj }));
        } catch (err) {
          console.error('[Notes API ERROR]:', err);
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, error: err.message }));
        }
      });
      return;
    }
  }

  // Static File Serving
  if (reqPath === '/' || reqPath === '') reqPath = '/index.html';

  const filePath = path.join(__dirname, reqPath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
      } else {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Server Error: ' + err.code);
      }
    } else {
      const acceptEncoding = req.headers['accept-encoding'] || '';
      const compressable = ['.html', '.js', '.css', '.json', '.svg', '.csv'].includes(ext);
      if (compressable && acceptEncoding.includes('gzip')) {
        zlib.gzip(content, (zErr, gzipped) => {
          if (zErr) {
            res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': content.length });
            res.end(content);
          } else {
            res.writeHead(200, {
              'Content-Type': contentType,
              'Content-Encoding': 'gzip',
              'Content-Length': gzipped.length,
              'Cache-Control': 'no-cache'
            });
            res.end(gzipped);
          }
        });
      } else {
        res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': content.length });
        res.end(content);
      }
    }
  });
});

server.listen(PORT, () => {
  console.log('Server running at http://localhost:' + PORT + '/');
  // Seed initial sync timestamps from existing snapshot
  if (fs.existsSync(LIVE_SNAP_PATH)) {
    try {
      const st = fs.statSync(LIVE_SNAP_PATH);
      liveSyncState.lastFastSyncAt = new Date(st.mtimeMs).toISOString();
      if ((Date.now() - st.mtimeMs) > FAST_SYNC_INTERVAL_MS) {
        triggerLiveSync('fast').catch(() => {});
      }
    } catch {}
  } else {
    triggerLiveSync('fast').catch(() => {});
  }
  setInterval(() => {
    if (!liveSyncState.inProgress) triggerLiveSync('fast').catch(() => {});
  }, FAST_SYNC_INTERVAL_MS);
  setInterval(() => {
    if (!liveSyncState.inProgress) triggerLiveSync('full').catch(() => {});
  }, FULL_SYNC_INTERVAL_MS);
});

const loopbackServer = http.createServer((req, res) => {
  server.emit('request', req, res);
});
loopbackServer.on('clientError', (_err, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});
loopbackServer.listen(8765, '127.0.0.1', () => {
  console.log('Loopback dashboard at http://127.0.0.1:8765/');
});
