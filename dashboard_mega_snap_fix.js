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
  var HOST_ID = 'dashMegaSnapHost';
  var MIN_WIDTH = 640;
  var MIN_HEIGHT = 120;

  function showSnapToast(msg) {
    if (typeof window.showToast === 'function') {
      window.showToast(msg);
      return;
    }
    var toast = document.getElementById('dashSnapToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'dashSnapToast';
      toast.style.cssText =
        'position:fixed;bottom:35px;left:50%;transform:translateX(-50%);' +
        'background:#0f172a;color:#fff;padding:14px 28px;border-radius:12px;' +
        'font-weight:800;font-size:0.90rem;z-index:999999;' +
        'box-shadow:0 12px 35px rgba(0,0,0,0.55);border:2px solid #6366f1;' +
        'transition:all 0.3s ease;text-align:center;max-width:90vw;pointer-events:none;';
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.style.opacity = '1';
    toast.style.display = 'block';
    clearTimeout(window.__snapToastTimer);
    window.__snapToastTimer = setTimeout(function () {
      toast.style.opacity = '0';
      setTimeout(function () {
        toast.style.display = 'none';
      }, 300);
    }, 5200);
  }

  function isLightTheme() {
    return (
      document.body.classList.contains('light-theme') ||
      document.documentElement.getAttribute('data-theme') === 'light'
    );
  }

  function bgColor() {
    return isLightTheme() ? '#ffffff' : '#0a0e1a';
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

    return {
      width: width,
      height: height,
      table: !!table,
      isSmallTeams: el.id === 'smallTeamCards'
    };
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
      'overflow:visible',
      'background:' + bgColor(),
      'width:' + (meta.width + 48) + 'px',
      'min-width:' + (meta.width + 48) + 'px',
      'min-height:' + (meta.height + 48) + 'px',
      'padding:16px',
      'box-sizing:border-box'
    ].join(';');
    return host;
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

    if (meta.isSmallTeams) {
      host.style.display = 'grid';
      host.style.gridTemplateColumns = 'repeat(auto-fit, minmax(320px, 1fr))';
      host.style.gap = '14px';
      host.style.width = '1860px';
      clone.querySelectorAll('.calc-card').forEach(function (card) {
        card.style.width = '100%';
        card.style.minWidth = '320px';
        card.style.maxWidth = '420px';
        card.style.margin = '0';
        card.style.transform = 'none';
        card.style.animation = 'none';
      });
    }

    var banner = document.createElement('div');
    banner.style.cssText =
      'font:700 13px/1.4 Segoe UI,Tahoma,sans-serif;color:#64748b;margin:0 0 10px;';
    var day =
      window.LIVE_CRM_META && window.LIVE_CRM_META.day
        ? window.LIVE_CRM_META.day
        : new Date().getDate();
    banner.textContent =
      (title || 'Performance Snapshot') +
      '  ·  Day ' +
      day +
      '  ·  ' +
      new Date().toLocaleDateString('en-GB', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
    host.appendChild(banner);
    host.appendChild(clone);
    stripNonVisual(host);
    neutralizeZeroCanvases(host);
    document.body.appendChild(host);

    await waitFrames(2);
    await new Promise(function (r) {
      setTimeout(r, 80);
    });

    var hostRect = host.getBoundingClientRect();
    var paintW = Math.max(
      MIN_WIDTH,
      Math.ceil(hostRect.width) || meta.width + 48,
      meta.width + 48
    );
    var paintH = Math.max(
      MIN_HEIGHT,
      Math.ceil(host.scrollHeight) || meta.height + 48,
      meta.height + 48
    );
    host.style.width = paintW + 'px';
    host.style.minHeight = paintH + 'px';

    if (paintW < 2 || paintH < 2) {
      host.remove();
      throw new Error('Snapshot host resolved to 0x0 before capture');
    }

    try {
      var canvas = await html2canvas(host, {
        scale: 2,
        useCORS: true,
        allowTaint: true,
        backgroundColor: bgColor(),
        width: paintW,
        height: paintH,
        windowWidth: Math.max(1920, paintW),
        windowHeight: Math.max(1080, paintH),
        scrollX: 0,
        scrollY: 0,
        x: 0,
        y: 0,
        logging: false,
        foreignObjectRendering: false,
        imageTimeout: 15000,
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
          if (isLightTheme()) {
            doc.body.classList.add('light-theme');
            doc.documentElement.setAttribute('data-theme', 'light');
          } else {
            doc.body.classList.remove('light-theme');
            doc.documentElement.setAttribute('data-theme', 'dark');
          }
          var clonedHost = doc.getElementById(HOST_ID);
          if (clonedHost) {
            clonedHost.style.opacity = '1';
            clonedHost.style.display = 'block';
            clonedHost.style.visibility = 'visible';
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
      });

      if (!canvas || canvas.width < 2 || canvas.height < 2) {
        throw new Error(
          'Captured canvas has invalid size: ' +
            (canvas ? canvas.width + 'x' + canvas.height : 'null')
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

  async function postToMega(title, dataUrl) {
    var lastErr = null;
    for (var i = 0; i < MEGA_ENDPOINTS.length; i++) {
      var endpoint = MEGA_ENDPOINTS[i];
      try {
        var res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: title,
            imageData: dataUrl,
            group: 'mega',
            fileName: String(title || 'snapshot').replace(/[^a-zA-Z0-9_\u0600-\u06FF-]/g, '_')
          })
        });
        var json = await res.json().catch(function () {
          return {};
        });
        if (res.ok && json && json.success) return json;
        lastErr = new Error((json && json.error) || 'DingTalk send failed via ' + endpoint);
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
    showSnapToast('Capturing & sending [' + label + '] to Mega Group...');
    try {
      var canvas = await captureElementToCanvasFixed(elementId, label);
      if (!canvas) {
        showSnapToast('Element not found for snapshot.');
        return;
      }

      try {
        var blob = await canvasToBlob(canvas);
        await copyBlobToClipboard(blob);
      } catch (_e) {}

      var dataUrl = canvas.toDataURL('image/png');
      var result = await postToMega(label, dataUrl);
      showSnapToast('Sent [' + label + '] to Mega Group successfully!');
      return result;
    } catch (err) {
      console.warn('[mega-snap] send failed', err);
      showSnapToast(
        'تعذر إرسال الملف (' +
          (err && err.message ? err.message : 'unknown') +
          '). تم نسخ الصورة للحافظة إن أمكن — الصق بـ Ctrl+V في DingTalk.'
      );
    }
  };

  window.copyCardImage = window.copyElementImage;
  window.downloadCardImage = window.downloadElementImage;
  window.sendCardToMegaGroup = window.sendElementToMegaGroup;
  window.sendTableToMegaGroup = window.sendElementToMegaGroup;

  console.info('[mega-snap] DL-19 capture override active');
})();
