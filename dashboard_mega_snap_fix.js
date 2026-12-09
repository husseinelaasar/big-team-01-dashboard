/**
 * DL-19 — Mega Group snapshot fix
 * Overrides capture/send helpers after obfuscated dashboard.js so html2canvas
 * never feeds a 0x0 canvas into CanvasRenderingContext2D.createPattern.
 */
(function () {
  'use strict';

  var MEGA_ENDPOINTS = [
    '/api/send-table-to-mega',
    '/api/send-table-to-dingtalk'
  ];
  var LOCAL_BRIDGE_ORIGIN = 'http://127.0.0.1:8080';
  var LOCAL_BRIDGE_URL = LOCAL_BRIDGE_ORIGIN + '/mega_send_bridge.html';
  var HOST_ID = 'dashMegaSnapHost';
  var MIN_WIDTH = 640;
  var MIN_HEIGHT = 120;
  var CONTENT_PAD = 14;
  var EXPORT_FONT =
    '"Outfit","Cairo","Inter","Segoe UI",Tahoma,Arial,sans-serif';
  var EXPORT_MONO = '"JetBrains Mono","Consolas","Courier New",monospace';
  var EXPORT_SCALE = 2;

  function showSnapToast(msg, opts) {
    var holdMs = (opts && opts.holdMs) || 5200;
    var isError = !!(opts && opts.error);
    // Always use dedicated toast so dashboard showToast cannot swallow / stick forever.
    var toast = document.getElementById('dashSnapToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'dashSnapToast';
      toast.style.cssText =
        'position:fixed;bottom:35px;left:50%;transform:translateX(-50%);' +
        'background:#0f172a;color:#fff;padding:14px 28px;border-radius:12px;' +
        'font-weight:800;font-size:0.90rem;z-index:999999;' +
        'box-shadow:0 12px 35px rgba(0,0,0,0.55);border:2px solid #6366f1;' +
        'transition:all 0.3s ease;text-align:center;max-width:92vw;pointer-events:none;';
      document.body.appendChild(toast);
    }
    toast.style.borderColor = isError ? '#f43f5e' : '#6366f1';
    toast.textContent = msg;
    toast.style.opacity = '1';
    toast.style.display = 'block';
    clearTimeout(window.__snapToastTimer);
    window.__snapToastTimer = setTimeout(function () {
      toast.style.opacity = '0';
      setTimeout(function () {
        toast.style.display = 'none';
      }, 300);
    }, holdMs);
  }

  function withTimeout(promise, ms, label) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error((label || 'Operation') + ' timed out after ' + ms + 'ms'));
      }, ms);
      Promise.resolve(promise).then(
        function (v) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(v);
        },
        function (err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  function isGitHubPages() {
    var h = (location && location.hostname) || '';
    return /github\.io$/i.test(h) || /pages\.github/i.test(h);
  }

  function localServeHint() {
    return 'شغّل START_DASHBOARD_SERVER.bat على Master واتركه مفتوحًا — الإرسال يمر عبر http://127.0.0.1:8080 (serve.js + dws). GitHub Pages لوحدها مفيهاش API.';
  }

  function downloadBlobFallback(blob, name) {
    try {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = String(name || 'mega_snapshot').replace(/[^a-zA-Z0-9_\u0600-\u06FF-]/g, '_') + '.png';
      a.click();
      setTimeout(function () {
        try {
          URL.revokeObjectURL(a.href);
        } catch (_e) {}
      }, 4000);
      return true;
    } catch (_e) {
      return false;
    }
  }

  function sendViaLocalBridge(title, dataUrl) {
    return new Promise(function (resolve, reject) {
      var popup = null;
      var settled = false;
      var readySent = false;

      function cleanup() {
        window.removeEventListener('message', onMsg);
        clearTimeout(timer);
        clearInterval(pollReady);
      }

      function finish(err, result) {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) reject(err);
        else resolve(result);
      }

      function onMsg(ev) {
        if (!ev || ev.origin !== LOCAL_BRIDGE_ORIGIN) return;
        var data = ev.data || {};
        if (data.source !== 'lens-mega-bridge') return;
        if (data.type === 'ready' && popup && !readySent) {
          readySent = true;
          try {
            popup.postMessage(
              {
                source: 'lens-mega-pages',
                type: 'send',
                title: title,
                imageData: dataUrl,
                group: 'mega',
                fileName: String(title || 'snapshot').replace(/[^a-zA-Z0-9_\u0600-\u06FF-]/g, '_')
              },
              LOCAL_BRIDGE_ORIGIN
            );
          } catch (postErr) {
            finish(postErr);
          }
          return;
        }
        if (data.type === 'result') {
          if (data.success) finish(null, data);
          else finish(new Error(data.error || 'Mega bridge send failed'));
        }
      }

      window.addEventListener('message', onMsg);
      try {
        popup = window.open(LOCAL_BRIDGE_URL, 'lensMegaBridge', 'width=460,height=280');
      } catch (_openErr) {
        popup = null;
      }
      if (!popup) {
        finish(
          new Error(
            'المتصفح منع النافذة المحلية. اسمح بالـ popups أو افتح http://127.0.0.1:8080/#teams بعد تشغيل START_DASHBOARD_SERVER.bat'
          )
        );
        return;
      }

      var timer = setTimeout(function () {
        finish(
          new Error(
            'انتهت مهلة جسر Mega — تأكد أن START_DASHBOARD_SERVER.bat شغال على Master (منفذ 8080)'
          )
        );
      }, 90000);

      // Also poke ready if opener missed the first announce.
      var pollReady = setInterval(function () {
        if (settled || readySent || !popup) return;
        try {
          popup.postMessage({ source: 'lens-mega-pages', type: 'ping' }, LOCAL_BRIDGE_ORIGIN);
        } catch (_e) {}
      }, 700);
    });
  }

  function isLightTheme() {
    return (
      document.body.classList.contains('light-theme') ||
      document.documentElement.getAttribute('data-theme') === 'light'
    );
  }

  function bgColor() {
    // Snapshots always use dark export surface for DingTalk contrast.
    return '#0a0e1a';
  }

  function forceExportDarkTheme(root) {
    if (!root) return;
    var doc = root.ownerDocument || document;
    if (doc.documentElement) doc.documentElement.setAttribute('data-theme', 'dark');
    if (doc.body) {
      doc.body.classList.remove('light-theme');
      doc.body.setAttribute('data-theme', 'dark');
    }
    root.classList.remove('light-theme');
    root.setAttribute('data-theme', 'dark');
    root.style.background = '#0a0e1a';
    root.style.color = '#e2e8f0';
  }

  function waitFrames(n) {
    return new Promise(function (resolve) {
      function step() {
        if (n <= 0) return resolve();
        n -= 1;
        requestAnimationFrame(step);
      }
      step();
    });
  }

  function isZeroPaintSurface(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName.toUpperCase();
    if (tag === 'CANVAS' || tag === 'VIDEO' || tag === 'IMG' || tag === 'SVG') {
      var w = el.width || el.clientWidth || el.getBoundingClientRect().width || 0;
      var h = el.height || el.clientHeight || el.getBoundingClientRect().height || 0;
      return w < 1 || h < 1;
    }
    return false;
  }

  function neutralizeZeroCanvases(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('canvas,video,img,svg').forEach(function (el) {
      if (!isZeroPaintSurface(el)) return;
      el.setAttribute('data-snap-skipped', '1');
      el.style.display = 'none';
      if (el.tagName === 'CANVAS') {
        try {
          el.width = Math.max(el.width || 0, 1);
          el.height = Math.max(el.height || 0, 1);
        } catch (_e) {}
      }
    });
  }

  function stripNonVisual(root) {
    if (!root || !root.querySelectorAll) return;
    root
      .querySelectorAll(
        '.btn-card-snap, .btn-table-snap, .btn-snap-mega, .btn-snap-copy, .btn-snap-dl, .no-capture, select, input, button'
      )
      .forEach(function (el) {
        el.style.display = 'none';
      });
  }

  function forceVisibleClone(clone) {
    clone.classList.remove('hidden');
    clone.style.display = 'block';
    clone.style.visibility = 'visible';
    clone.style.opacity = '1';
    clone.style.pointerEvents = 'none';
    clone.style.transform = 'none';
    clone.style.animation = 'none';
    clone.style.transition = 'none';
    clone.style.position = 'static';
    clone.style.margin = '0';
    clone.style.maxWidth = 'none';
    clone.style.overflow = 'visible';
  }

  function measureSource(el) {
    var wasHidden = el.classList.contains('hidden');
    var prev = {
      display: el.style.display,
      visibility: el.style.visibility,
      position: el.style.position,
      left: el.style.left,
      top: el.style.top,
      opacity: el.style.opacity,
      pointerEvents: el.style.pointerEvents,
      zIndex: el.style.zIndex
    };

    if (wasHidden || getComputedStyle(el).display === 'none') {
      el.classList.remove('hidden');
      el.style.display = 'block';
      el.style.visibility = 'hidden';
      el.style.position = 'absolute';
      el.style.left = '-14000px';
      el.style.top = '0';
      el.style.opacity = '1';
      el.style.pointerEvents = 'none';
      el.style.zIndex = '-1';
    }

    var table = el.tagName === 'TABLE' ? el : el.querySelector('table');
    var width = Math.max(
      table ? table.scrollWidth : 0,
      el.scrollWidth || 0,
      el.offsetWidth || 0,
      Math.ceil(el.getBoundingClientRect().width) || 0,
      MIN_WIDTH
    );
    var height = Math.max(
      table ? table.scrollHeight : 0,
      el.scrollHeight || 0,
      el.offsetHeight || 0,
      Math.ceil(el.getBoundingClientRect().height) || 0,
      MIN_HEIGHT
    );

    if (wasHidden) el.classList.add('hidden');
    else el.classList.remove('hidden');
    el.style.display = prev.display;
    el.style.visibility = prev.visibility;
    el.style.position = prev.position;
    el.style.left = prev.left;
    el.style.top = prev.top;
    el.style.opacity = prev.opacity;
    el.style.pointerEvents = prev.pointerEvents;
    el.style.zIndex = prev.zIndex;

    var isCardRow =
      el.id === 'smallTeamCards' ||
      el.id === 'uncoveredSmallTeamCards' ||
      el.id === 'upgradeSmallTeamsCards' ||
      (el.classList && el.classList.contains('team-cards-grid'));
    var cardCount = isCardRow
      ? Math.max(el.querySelectorAll('.calc-card').length, 1)
      : 0;

    return {
      width: width,
      height: height,
      table: !!table,
      isSmallTeams: el.id === 'smallTeamCards',
      isCardRow: isCardRow,
      cardCount: cardCount
    };
  }

  function applyLandscapeCardRow(host, clone, meta) {
    var cards = clone.querySelectorAll('.calc-card');
    var n = Math.max(cards.length, meta.cardCount || 5, 5);
    // Wider cards + overflow CSS keep text inside frames at DPR 2.
    var cardW = 400;
    var gap = 12;
    var rowW = n * cardW + Math.max(0, n - 1) * gap;

    host.style.display = 'block';
    host.style.width = 'auto';
    host.style.minWidth = '0';
    host.style.maxWidth = 'none';
    host.style.minHeight = '0';
    host.style.height = 'auto';
    host.style.gridTemplateColumns = 'none';
    host.style.gap = '0';
    host.style.padding = CONTENT_PAD + 'px';
    host.style.boxSizing = 'border-box';
    host.style.overflow = 'hidden';
    host.style.fontFamily = EXPORT_FONT;

    clone.classList.remove('team-cards-grid');
    clone.style.display = 'flex';
    clone.style.flexDirection = 'row';
    clone.style.flexWrap = 'nowrap';
    clone.style.alignItems = 'stretch';
    clone.style.justifyContent = 'flex-start';
    clone.style.gap = gap + 'px';
    clone.style.width = rowW + 'px';
    clone.style.minWidth = rowW + 'px';
    clone.style.maxWidth = rowW + 'px';
    clone.style.height = 'auto';
    clone.style.minHeight = '0';
    clone.style.gridTemplateColumns = 'none';
    clone.style.margin = '0';
    clone.style.overflow = 'visible';
    clone.style.fontFamily = EXPORT_FONT;

    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      card.style.flex = '0 0 ' + cardW + 'px';
      card.style.width = cardW + 'px';
      card.style.minWidth = cardW + 'px';
      card.style.maxWidth = cardW + 'px';
      card.style.height = 'auto';
      card.style.margin = '0';
      card.style.transform = 'none';
      card.style.animation = 'none';
      card.style.boxSizing = 'border-box';
      card.style.overflow = 'hidden';
      card.style.fontFamily = EXPORT_FONT;
    }

    meta.cardRowWidth = rowW + CONTENT_PAD * 2;
    meta.cardCount = n;
    // Drop stale on-screen wrapped height so paint uses post-layout measure only.
    meta.height = 0;
    meta.width = meta.cardRowWidth;
  }

  function buildHost(meta) {
    var existing = document.getElementById(HOST_ID);
    if (existing) existing.remove();
    var host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = [
      'position:fixed',
      'left:0',
      'top:0',
      'z-index:-1',
      'opacity:1',
      'pointer-events:none',
      'overflow:hidden',
      'background:' + bgColor(),
      'width:auto',
      'min-width:0',
      'min-height:0',
      'height:auto',
      'padding:' + CONTENT_PAD + 'px',
      'box-sizing:border-box'
    ].join(';');
    return host;
  }

  function measureTightContent(host) {
    var hostRect = host.getBoundingClientRect();
    var maxR = 0;
    var maxB = 0;
    var kids = host.children;
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      if (!el || el.nodeType !== 1) continue;
      if (el.style && el.style.display === 'none') continue;
      var r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      maxR = Math.max(maxR, r.right - hostRect.left);
      maxB = Math.max(maxB, r.bottom - hostRect.top);
    }
    // Prefer scroll metrics when larger (tables).
    maxR = Math.max(maxR, host.scrollWidth || 0);
    maxB = Math.max(maxB, host.scrollHeight || 0);
    return {
      width: Math.max(MIN_WIDTH, Math.ceil(maxR)),
      height: Math.max(MIN_HEIGHT, Math.ceil(maxB))
    };
  }

  function parseCssColor(css) {
    var c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    var ctx = c.getContext('2d');
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    var d = ctx.getImageData(0, 0, 1, 1).data;
    return { r: d[0], g: d[1], b: d[2] };
  }

  function cropCanvasToContent(canvas, bgCss, padPx) {
    var ctx = canvas.getContext('2d');
    var w = canvas.width;
    var h = canvas.height;
    if (w < 2 || h < 2) return canvas;
    var data = ctx.getImageData(0, 0, w, h).data;
    var bg = parseCssColor(bgCss || '#000000');
    var tol = 18;
    function isBlank(i) {
      var o = i * 4;
      var a = data[o + 3];
      if (a < 8) return true;
      return (
        Math.abs(data[o] - bg.r) <= tol &&
        Math.abs(data[o + 1] - bg.g) <= tol &&
        Math.abs(data[o + 2] - bg.b) <= tol
      );
    }
    var minX = w;
    var minY = h;
    var maxX = -1;
    var maxY = -1;
    var i = 0;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++, i++) {
        if (!isBlank(i)) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0 || maxY < 0) return canvas;
    var pad = Math.max(0, padPx | 0);
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(w - 1, maxX + pad);
    maxY = Math.min(h - 1, maxY + pad);
    var cw = maxX - minX + 1;
    var ch = maxY - minY + 1;
    if (cw >= w - 2 && ch >= h - 2) return canvas;
    var out = document.createElement('canvas');
    out.width = cw;
    out.height = ch;
    var octx = out.getContext('2d');
    octx.fillStyle = bgCss;
    octx.fillRect(0, 0, cw, ch);
    octx.drawImage(canvas, minX, minY, cw, ch, 0, 0, cw, ch);
    return out;
  }

  function waitForExportFonts() {
    if (!document.fonts || !document.fonts.ready) return Promise.resolve();
    return withTimeout(
      document.fonts.ready.then(function () {
        try {
          return Promise.all([
            document.fonts.load('700 16px Outfit'),
            document.fonts.load('700 16px Cairo'),
            document.fonts.load('600 14px Inter'),
            document.fonts.load('600 13px "JetBrains Mono"')
          ]);
        } catch (_e) {
          return null;
        }
      }),
      8000,
      'font load'
    ).catch(function () {
      return null;
    });
  }

  function snapExportCss() {
    return (
      '#' +
      HOST_ID +
      ',#' +
      HOST_ID +
      ' *{font-family:' +
      EXPORT_FONT +
      '!important;letter-spacing:normal!important;-webkit-font-smoothing:antialiased!important;}' +
      '#' +
      HOST_ID +
      ' .snap-export-banner{display:flex!important;align-items:baseline!important;justify-content:space-between!important;gap:12px!important;flex-wrap:nowrap!important;margin:0 0 12px!important;padding:0 2px 10px!important;border-bottom:1px solid rgba(148,163,184,0.28)!important;}' +
      '#' +
      HOST_ID +
      ' .snap-export-banner-title{font-size:15px!important;font-weight:800!important;color:#f8fafc!important;line-height:1.3!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important;min-width:0!important;}' +
      '#' +
      HOST_ID +
      ' .snap-export-banner-meta{font-size:12px!important;font-weight:700!important;color:#94a3b8!important;white-space:nowrap!important;font-variant-numeric:tabular-nums!important;font-family:' +
      EXPORT_MONO +
      '!important;}' +
      '#' +
      HOST_ID +
      ' .calc-card{overflow:hidden!important;box-sizing:border-box!important;padding:16px!important;border-radius:14px!important;transform:none!important;animation:none!important;filter:none!important;backdrop-filter:none!important;}' +
      '#' +
      HOST_ID +
      ' .calc-card *{max-width:100%!important;box-sizing:border-box!important;}' +
      '#' +
      HOST_ID +
      ' .calc-card h1,#' +
      HOST_ID +
      ' .calc-card h2,#' +
      HOST_ID +
      ' .calc-card h3,#' +
      HOST_ID +
      ' .calc-card h4,#' +
      HOST_ID +
      ' .calc-card .card-title,#' +
      HOST_ID +
      ' .calc-card .team-name{font-size:15px!important;font-weight:800!important;line-height:1.25!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important;margin:0 0 8px!important;}' +
      '#' +
      HOST_ID +
      ' .calc-card p,#' +
      HOST_ID +
      ' .calc-card span,#' +
      HOST_ID +
      ' .calc-card div,#' +
      HOST_ID +
      ' .calc-card label{overflow-wrap:anywhere!important;word-break:break-word!important;line-height:1.35!important;}' +
      '#' +
      HOST_ID +
      ' .pill-badge,#' +
      HOST_ID +
      ' .status-badge,#' +
      HOST_ID +
      ' [class*="pill"],#' +
      HOST_ID +
      ' [class*="badge"]{display:inline-flex!important;align-items:center!important;max-width:100%!important;overflow:hidden!important;text-overflow:ellipsis!important;white-space:nowrap!important;padding:2px 8px!important;font-size:11px!important;font-weight:700!important;line-height:1.2!important;box-sizing:border-box!important;}' +
      '#' +
      HOST_ID +
      ' table{border-collapse:collapse!important;table-layout:fixed!important;width:100%!important;font-size:12px!important;}' +
      '#' +
      HOST_ID +
      ' th,#' +
      HOST_ID +
      ' td{padding:6px 8px!important;vertical-align:middle!important;overflow:hidden!important;text-overflow:ellipsis!important;white-space:nowrap!important;line-height:1.25!important;}' +
      '#' +
      HOST_ID +
      ' th{font-weight:800!important;font-size:11px!important;text-transform:uppercase!important;letter-spacing:0.02em!important;color:#94a3b8!important;}' +
      '#' +
      HOST_ID +
      ' td{font-variant-numeric:tabular-nums!important;}' +
      '#' +
      HOST_ID +
      ' td[dir="rtl"],#' +
      HOST_ID +
      ' [lang="ar"],#' +
      HOST_ID +
      ' .ar{font-family:"Cairo","Outfit","Segoe UI",Tahoma,sans-serif!important;direction:rtl!important;unicode-bidi:plaintext!important;}' +
      '#' +
      HOST_ID +
      ' .kpi-value,#' +
      HOST_ID +
      ' .money,#' +
      HOST_ID +
      ' [class*="cash"],#' +
      HOST_ID +
      ' [class*="ach"],#' +
      HOST_ID +
      ' [class*="pct"]{font-variant-numeric:tabular-nums!important;font-feature-settings:"tnum" 1!important;font-family:' +
      EXPORT_MONO +
      '!important;}' +
      '#' +
      HOST_ID +
      ' .calc-card{background:#0f172a!important;border:1px solid rgba(148,163,184,0.28)!important;color:#e2e8f0!important;}' +
      '#' +
      HOST_ID +
      ' .calc-card,#' +
      HOST_ID +
      ' .calc-card *{color:#e2e8f0!important;}' +
      '#' +
      HOST_ID +
      ' .calc-card .text-muted,#' +
      HOST_ID +
      ' .calc-card [style*="color: #94"],#' +
      HOST_ID +
      ' .calc-card [style*="color:#94"],#' +
      HOST_ID +
      ' .calc-card [style*="color: rgb(148"],#' +
      HOST_ID +
      ' .calc-card [style*="opacity"]{color:#cbd5e1!important;opacity:1!important;}' +
      '#' +
      HOST_ID +
      ' .calc-card strong,#' +
      HOST_ID +
      ' .calc-card b,#' +
      HOST_ID +
      ' .calc-card h1,#' +
      HOST_ID +
      ' .calc-card h2,#' +
      HOST_ID +
      ' .calc-card h3,#' +
      HOST_ID +
      ' .calc-card h4{color:#f8fafc!important;}' +
      '#' +
      HOST_ID +
      ' table th{color:#94a3b8!important;background:#1e293b!important;}' +
      '#' +
      HOST_ID +
      ' table td{color:#e2e8f0!important;border-color:#1e293b!important;}'
    );
  }

  function injectSnapExportStyles(root) {
    if (!root) return;
    var doc = root.ownerDocument || document;
    var existing = root.querySelector('style[data-snap-export="1"]');
    if (existing) existing.remove();
    var style = doc.createElement('style');
    style.setAttribute('data-snap-export', '1');
    style.textContent = snapExportCss();
    root.insertBefore(style, root.firstChild);
  }

  function polishExportClone(clone) {
    if (!clone || !clone.querySelectorAll) return;
    clone.style.fontFamily = EXPORT_FONT;
    clone.querySelectorAll('*').forEach(function (el) {
      if (!el || !el.style) return;
      el.style.transform = 'none';
      el.style.animation = 'none';
      el.style.transition = 'none';
      el.style.filter = 'none';
      el.style.backdropFilter = 'none';
      if (
        el.classList &&
        (el.classList.contains('calc-card') || el.tagName === 'TD' || el.tagName === 'TH')
      ) {
        el.style.overflow = 'hidden';
      }
    });
    clone.querySelectorAll('span,p,div,td,th,h1,h2,h3,h4,label').forEach(function (el) {
      var t = (el.textContent || '').trim();
      if (/[\u0600-\u06FF]/.test(t)) {
        el.style.fontFamily = '"Cairo","Outfit","Segoe UI",Tahoma,sans-serif';
        el.setAttribute('dir', 'rtl');
        el.style.unicodeBidi = 'plaintext';
      }
    });
  }

  function buildExportBanner(title) {
    var day =
      window.LIVE_CRM_META && window.LIVE_CRM_META.day
        ? window.LIVE_CRM_META.day
        : new Date().getDate();
    var dateStr = new Date().toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
    var banner = document.createElement('div');
    banner.className = 'snap-export-banner';
    var left = document.createElement('div');
    left.className = 'snap-export-banner-title';
    left.textContent = title || 'Performance Snapshot';
    var right = document.createElement('div');
    right.className = 'snap-export-banner-meta';
    right.textContent = 'MTD Day ' + day + '  ·  ' + dateStr;
    banner.appendChild(left);
    banner.appendChild(right);
    return banner;
  }

  async function captureElementToCanvasFixed(elementId, title) {
    var source = document.getElementById(elementId);
    if (!source) return null;
    if (typeof html2canvas === 'undefined') {
      throw new Error('html2canvas is still loading');
    }

    var meta = measureSource(source);
    var host = buildHost(meta);
    var clone = source.cloneNode(true);
    forceVisibleClone(clone);
    clone.style.width = meta.width + 'px';
    clone.style.minWidth = meta.width + 'px';
    clone.style.background = isLightTheme() ? '#f8fafc' : '#0f172a';
    clone.style.boxShadow = 'none';
    clone.style.filter = 'none';
    clone.style.backdropFilter = 'none';

    if (meta.table) {
      var table = clone.tagName === 'TABLE' ? clone : clone.querySelector('table');
      if (table) {
        table.style.width = meta.width - 8 + 'px';
        table.style.minWidth = meta.width - 8 + 'px';
        table.style.tableLayout = 'auto';
      }
    }

    if (meta.isCardRow) {
      applyLandscapeCardRow(host, clone, meta);
    } else if (meta.table) {
      // Keep wide tables landscape: never shrink below measured scroll width.
      var tableMin = Math.max(meta.width, 1200);
      meta.width = tableMin;
      meta.height = 0;
      host.style.width = 'auto';
      host.style.minWidth = '0';
      host.style.padding = CONTENT_PAD + 'px';
      clone.style.width = tableMin + 'px';
      clone.style.minWidth = tableMin + 'px';
      clone.style.height = 'auto';
      clone.style.overflow = 'visible';
    } else {
      meta.height = 0;
      clone.style.height = 'auto';
    }

    forceExportDarkTheme(host);
    clone.style.background = '#0a0e1a';
    clone.style.color = '#e2e8f0';
    injectSnapExportStyles(host);
    polishExportClone(clone);
    host.appendChild(buildExportBanner(title));
    host.appendChild(clone);
    stripNonVisual(host);
    neutralizeZeroCanvases(host);
    document.body.appendChild(host);

    await waitForExportFonts();
    await waitFrames(2);
    await new Promise(function (r) {
      setTimeout(r, 120);
    });

    // Fit host tightly to laid-out content (never reuse pre-layout wrapped height).
    var tight = measureTightContent(host);
    var paintW = Math.max(tight.width, meta.cardRowWidth || 0, meta.isCardRow ? 0 : meta.width || 0);
    var paintH = tight.height;
    if (meta.isCardRow && paintW <= paintH) {
      paintW = Math.max(paintW, meta.cardRowWidth || 1980);
    }
    host.style.width = paintW + 'px';
    host.style.minWidth = paintW + 'px';
    host.style.maxWidth = paintW + 'px';
    host.style.height = paintH + 'px';
    host.style.minHeight = paintH + 'px';
    host.style.maxHeight = paintH + 'px';
    host.style.overflow = 'hidden';

    if (paintW < 2 || paintH < 2) {
      host.remove();
      throw new Error('Snapshot host resolved to 0x0 before capture');
    }

    try {
      // DPR 2 for crisp Mega/Copy/Download on all surfaces.
      var scale = EXPORT_SCALE;
      var bg = bgColor();
      var canvas = await withTimeout(
        html2canvas(host, {
        scale: scale,
        useCORS: true,
        allowTaint: true,
        backgroundColor: bg,
        width: paintW,
        height: paintH,
        windowWidth: Math.max(paintW + 40, 1200),
        windowHeight: Math.max(paintH + 40, 700),
        scrollX: 0,
        scrollY: 0,
        x: 0,
        y: 0,
        logging: false,
        foreignObjectRendering: false,
        imageTimeout: 12000,
        ignoreElements: function (el) {
          if (!el || el === host) return false;
          if (el.getAttribute && el.getAttribute('data-snap-skipped') === '1') return true;
          if (
            el.classList &&
            (el.classList.contains('no-capture') || el.classList.contains('btn-table-snap'))
          ) {
            return true;
          }
          return isZeroPaintSurface(el);
        },
        onclone: function (doc) {
          doc.body.classList.remove('light-theme');
          doc.documentElement.setAttribute('data-theme', 'dark');
          doc.body.setAttribute('data-theme', 'dark');
          var clonedHost = doc.getElementById(HOST_ID);
          if (clonedHost) {
            clonedHost.style.opacity = '1';
            clonedHost.style.display = 'block';
            clonedHost.style.visibility = 'visible';
            forceExportDarkTheme(clonedHost);
            injectSnapExportStyles(clonedHost);
            polishExportClone(clonedHost);
            neutralizeZeroCanvases(clonedHost);
            stripNonVisual(clonedHost);
          }
          doc.querySelectorAll('canvas').forEach(function (c) {
            if ((c.width || 0) < 1 || (c.height || 0) < 1) {
              c.width = 1;
              c.height = 1;
              c.style.display = 'none';
            }
          });
        }
      }),
        45000,
        'html2canvas capture'
      );

      if (!canvas || canvas.width < 2 || canvas.height < 2) {
        throw new Error(
          'Captured canvas has invalid size: ' +
            (canvas ? canvas.width + 'x' + canvas.height : 'null')
        );
      }
      // Pixel auto-crop leftover blank margins (same path for Mega/Copy/Download).
      canvas = cropCanvasToContent(canvas, bg, Math.round(CONTENT_PAD * scale));
      if (meta.isCardRow && canvas.width <= canvas.height) {
        throw new Error(
          'Card-row capture was not landscape (' +
            canvas.width +
            'x' +
            canvas.height +
            '). Expected 5 cards in one wide row.'
        );
      }
      return canvas;
    } finally {
      host.remove();
    }
  }

  function canvasToBlob(canvas) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (!blob) reject(new Error('toBlob failed'));
        else resolve(blob);
      }, 'image/png');
    });
  }

  async function copyBlobToClipboard(blob) {
    if (!navigator.clipboard || !window.ClipboardItem) return false;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return true;
    } catch (_e) {
      return false;
    }
  }

  async function probeMegaApi() {
    // Pages HTTPS cannot fetch http://127.0.0.1 (mixed content) — use postMessage bridge instead.
    if (isGitHubPages()) {
      return {
        ok: true,
        mode: 'bridge',
        message: 'Pages → جسر محلي 127.0.0.1:8080'
      };
    }
    try {
      var res = await withTimeout(
        fetch('/api/send-table-to-mega', {
          method: 'OPTIONS'
        }),
        4000,
        'Mega API probe'
      );
      // Any response (incl. 405/404) proves a server answered; Pages usually soft-404s HTML.
      var ct = (res.headers && res.headers.get('content-type')) || '';
      if (res.status === 404 && /text\/html/i.test(ct)) {
        return {
          ok: false,
          reason: 'missing',
          message: localServeHint()
        };
      }
      return { ok: true, mode: 'local', status: res.status };
    } catch (err) {
      return {
        ok: false,
        reason: 'unreachable',
        message:
          'API غير متاح على ' +
          ((location && location.origin) || 'هذه الصفحة') +
          '. شغّل START_DASHBOARD_SERVER.bat ثم افتح http://127.0.0.1:8080 — ' +
          (err && err.message ? err.message : err)
      };
    }
  }

  async function postToMega(title, dataUrl) {
    var lastErr = null;
    var payload = JSON.stringify({
      title: title,
      imageData: dataUrl,
      group: 'mega',
      fileName: String(title || 'snapshot').replace(/[^a-zA-Z0-9_\u0600-\u06FF-]/g, '_')
    });
    // ~1.5MB base64 is typical; warn loudly if huge (proxy/body limits).
    if (payload.length > 6 * 1024 * 1024) {
      throw new Error(
        'صورة كبيرة جدًا للإرسال (' +
          Math.round(payload.length / 1024 / 1024) +
          'MB). قلّل الحجم أو استخدم Copy/Download.'
      );
    }
    for (var i = 0; i < MEGA_ENDPOINTS.length; i++) {
      var endpoint = MEGA_ENDPOINTS[i];
      try {
        var res = await withTimeout(
          fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload
          }),
          60000,
          'POST ' + endpoint
        );
        var rawText = await res.text();
        var json = {};
        try {
          json = rawText ? JSON.parse(rawText) : {};
        } catch (_parseErr) {
          json = {};
        }
        if (res.ok && json && json.success) return json;
        var detail =
          (json && (json.error || json.message)) ||
          (rawText && rawText.slice(0, 180)) ||
          'HTTP ' + res.status;
        if (res.status === 404 || res.status === 405) {
          lastErr = new Error(localServeHint() + ' (' + endpoint + ' → ' + res.status + ')');
        } else {
          lastErr = new Error(detail + ' via ' + endpoint);
        }
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('DingTalk send failed');
  }

  window.captureElementToCanvas = captureElementToCanvasFixed;

  window.copyElementImage = async function (elementId, label) {
    var name = label || elementId;
    showSnapToast('Capturing [' + name + ']...');
    try {
      var canvas = await captureElementToCanvasFixed(elementId, name);
      if (!canvas) {
        showSnapToast('Element not found for snapshot.');
        return;
      }
      var blob = await canvasToBlob(canvas);
      var ok = await copyBlobToClipboard(blob);
      if (ok) {
        showSnapToast('Copied [' + name + '] — paste in DingTalk with Ctrl+V');
      } else {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = String(name).replace(/[^a-zA-Z0-9_\u0600-\u06FF-]/g, '_') + '.png';
        a.click();
        showSnapToast('Downloaded [' + name + '] PNG (clipboard blocked)');
      }
    } catch (err) {
      console.warn('[mega-snap] copy failed', err);
      showSnapToast('Snapshot failed: ' + (err && err.message ? err.message : err));
    }
  };

  window.downloadElementImage = async function (elementId, fileName) {
    showSnapToast('Building PNG...');
    try {
      var canvas = await captureElementToCanvasFixed(elementId, fileName);
      if (!canvas) {
        showSnapToast('Element not found for snapshot.');
        return;
      }
      var a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = (fileName || 'snapshot') + '.png';
      a.click();
      showSnapToast('Downloaded [' + (fileName || 'snapshot') + '.png]');
    } catch (err) {
      console.warn('[mega-snap] download failed', err);
      showSnapToast('Download failed: ' + (err && err.message ? err.message : err));
    }
  };

  window.sendElementToMegaGroup = async function (elementId, title) {
    var label = title || 'Executive Performance Snapshot';
    var canvas = null;
    var blob = null;
    showSnapToast('Capturing & sending [' + label + '] to Mega Group...', { holdMs: 90000 });
    try {
      var probe = await probeMegaApi();
      if (!probe.ok) {
        showSnapToast('جارٍ التصوير للنسخ الاحتياطي — ' + probe.message, {
          holdMs: 12000,
          error: true
        });
      } else if (probe.mode === 'bridge') {
        showSnapToast(
          'تصوير ثم إرسال عبر الجسر المحلي 127.0.0.1:8080 — لازم START_DASHBOARD_SERVER.bat شغال…',
          { holdMs: 90000 }
        );
      } else {
        showSnapToast('Capturing [' + label + ']...', { holdMs: 90000 });
      }

      canvas = await captureElementToCanvasFixed(elementId, label);
      if (!canvas) {
        showSnapToast('Element not found for snapshot.', { holdMs: 8000, error: true });
        return;
      }

      blob = await canvasToBlob(canvas);
      if (!probe.ok) {
        var copiedOffline = await copyBlobToClipboard(blob);
        var dlOffline = downloadBlobFallback(blob, label);
        showSnapToast(
          (copiedOffline
            ? 'الصورة اتنسخت — الصق في Mega بـ Ctrl+V. '
            : dlOffline
              ? 'تم تنزيل PNG — ارفعه في Mega. '
              : 'التصوير نجح لكن النسخ/التنزيل فشل. ') + probe.message,
          { holdMs: 16000, error: true }
        );
        return;
      }

      showSnapToast('Uploading [' + label + '] to Mega Group...', { holdMs: 90000 });

      try {
        await copyBlobToClipboard(blob);
      } catch (_e) {}

      var dataUrl = canvas.toDataURL('image/png');
      var result;
      if (probe.mode === 'bridge') {
        result = await sendViaLocalBridge(label, dataUrl);
      } else {
        result = await postToMega(label, dataUrl);
      }
      showSnapToast('✓ تم الإرسال إلى Mega Group: [' + label + ']', { holdMs: 7000 });
      return result;
    } catch (err) {
      console.warn('[mega-snap] send failed', err);
      try {
        if (blob) {
          var copied = await copyBlobToClipboard(blob);
          if (!copied) downloadBlobFallback(blob, label);
        } else if (canvas) {
          var failBlob = await canvasToBlob(canvas);
          var copied2 = await copyBlobToClipboard(failBlob);
          if (!copied2) downloadBlobFallback(failBlob, label);
        }
      } catch (_clipErr) {}
      showSnapToast(
        '✗ فشل الإرسال: ' +
          (err && err.message ? err.message : 'unknown') +
          ' — الصورة منسوخة/منزّلة إن أمكن (Ctrl+V في DingTalk).',
        { holdMs: 18000, error: true }
      );
    }
  };

  window.copyCardImage = window.copyElementImage;
  window.downloadCardImage = window.downloadElementImage;
  window.sendCardToMegaGroup = window.sendElementToMegaGroup;
  window.sendTableToMegaGroup = window.sendElementToMegaGroup;

  console.info('[mega-snap] DL-19 capture override active');
})();
