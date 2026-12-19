(function () {
  'use strict';

  var WS_URL = 'ws://127.0.0.1:8081';
  var BOOT_KEY = 'tm_recovery_boot_state';
  var LEGACY_BOOT_KEY = 'tm_recovery_boot_fails';
  var BOOT_FAIL_WINDOW_MS = 5 * 60 * 1000; // Expire old boot fail counts after 5 minutes
  var BOOT_FAIL_THRESHOLD = 3; // Require 3 consecutive unintentional failed boots
  var DEFAULT_WATCHDOG_MS = 20000;
  var EVENTS = {
    CheckUpdate: 11,
    InstallUpdate: 12
  };

  var isHealthy = false;
  var isIntentionalExit = false;
  var isOpen = false;
  var bootTracked = false;
  var lastError = '';
  var selectedIndex = 0;
  var ws = null;
  var wsConnected = false;
  var wsRetryCount = 0;
  var wsRetryTimer = null;
  var serviceStartAttempted = false;
  var updateInfo = null;
  var isUpdating = false;
  var overlayEl = null;
  var statusEl = null;
  var diagEl = null;
  var logEl = null;
  var actionEls = [];
  var watchdogTimer = null;

  // Emergency key sequence trackers
  var zeroPresses = [];
  var colorSeq = [];
  var COLOR_COMBO = [403, 404, 405, 406]; // Red, Green, Yellow, Blue

  function isTizenEnv() {
    return typeof window.tizen !== 'undefined';
  }

  function safeStorageGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }

  function safeStorageSet(key, val) {
    try { window.localStorage.setItem(key, val); } catch (e) {}
  }

  function safeStorageRemove(key) {
    try { window.localStorage.removeItem(key); } catch (e) {}
  }

  function readBootFailCount() {
    // Clear legacy key from <= v2.1.2 so previous false counts never carry over
    safeStorageRemove(LEGACY_BOOT_KEY);
    var raw = safeStorageGet(BOOT_KEY);
    if (!raw) return 0;
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.count !== 'number' || typeof parsed.ts !== 'number') {
        return 0;
      }
      if (Date.now() - parsed.ts > BOOT_FAIL_WINDOW_MS) {
        return 0;
      }
      return parsed.count;
    } catch (e) {
      return 0;
    }
  }

  function writeBootFailCount(count) {
    if (count <= 0) {
      safeStorageRemove(BOOT_KEY);
      safeStorageRemove(LEGACY_BOOT_KEY);
      return;
    }
    safeStorageSet(BOOT_KEY, JSON.stringify({
      count: count,
      ts: Date.now()
    }));
  }

  function getAppVersion() {
    try { return window.tizen.application.getCurrentApplication().appInfo.version || 'unknown'; } catch (e) { return 'browser'; }
  }

  function getTizenVersion() {
    try { return window.tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version') || 'unknown'; } catch (e) { return 'browser'; }
  }

  function clearWatchdog() {
    if (watchdogTimer) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
  }

  function armWatchdog(ms) {
    clearWatchdog();
    if (!isTizenEnv() || isHealthy || isIntentionalExit || isOpen) return;
    watchdogTimer = setTimeout(function () {
      if (!isHealthy && !isIntentionalExit && !isOpen) {
        openSafeMode('Startup watchdog timeout (UI did not become ready within ' + Math.round((ms || DEFAULT_WATCHDOG_MS) / 1000) + 's)');
      }
    }, ms || DEFAULT_WATCHDOG_MS);
  }

  // Register TV keys early so recovery works even if main bundle crashes
  try {
    if (isTizenEnv() && window.tizen.tvinputdevice) {
      var keys = ['0', 'Info', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue'];
      for (var i = 0; i < keys.length; i++) {
        try { window.tizen.tvinputdevice.registerKey(keys[i]); } catch (e) {}
      }
    }
  } catch (e) {}

  function beginBootTracking() {
    if (bootTracked || !isTizenEnv()) return;
    bootTracked = true;

    var prevFails = readBootFailCount();
    if (!isHealthy && !isIntentionalExit) {
      writeBootFailCount(prevFails + 1);
    }

    if (prevFails >= BOOT_FAIL_THRESHOLD) {
      var triggerSafe = function () {
        if (!isHealthy && !isIntentionalExit) {
          openSafeMode('App failed to start ' + prevFails + ' times in a row');
        }
      };
      if (document.body) {
        triggerSafe();
      } else {
        window.addEventListener('DOMContentLoaded', triggerSafe);
      }
      return;
    }

    armWatchdog(DEFAULT_WATCHDOG_MS);
  }

  // Respect TV background prelaunch: wait until visible before counting boot fails or arming watchdog
  if (isTizenEnv()) {
    if (typeof document.hidden === 'boolean' && document.hidden) {
      var onVis = function () {
        if (!document.hidden) {
          document.removeEventListener('visibilitychange', onVis);
          beginBootTracking();
        }
      };
      document.addEventListener('visibilitychange', onVis);
    } else {
      beginBootTracking();
    }
  }

  window.__TM_MARK_HEALTHY__ = function () {
    isHealthy = true;
    writeBootFailCount(0);
    clearWatchdog();
  };

  window.__TM_MARK_INTENTIONAL_EXIT__ = function () {
    isIntentionalExit = true;
    writeBootFailCount(0);
    clearWatchdog();
  };

  window.__TM_EXTEND_WATCHDOG__ = function (ms) {
    if (!isHealthy && !isIntentionalExit && !isOpen) {
      armWatchdog(ms || DEFAULT_WATCHDOG_MS);
    }
  };

  window.__TM_OPEN_SAFE_MODE__ = function (reason) {
    openSafeMode(reason || 'Manual trigger');
  };

  function appendLog(msg) {
    if (!logEl) return;
    var line = document.createElement('div');
    line.style.marginBottom = '4px';
    line.textContent = '> ' + msg;
    logEl.appendChild(line);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function setStatus(text, color) {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.style.color = color || '#fde68a';
  }

  function updateSelection() {
    for (var i = 0; i < actionEls.length; i++) {
      var el = actionEls[i];
      if (i === selectedIndex) {
        el.style.borderColor = '#0dc1e9';
        el.style.backgroundColor = '#162847';
        el.style.boxShadow = '0 0 0 3px rgba(13, 193, 233, 0.35)';
      } else {
        el.style.borderColor = 'rgba(148, 163, 184, 0.25)';
        el.style.backgroundColor = '#111a2e';
        el.style.boxShadow = 'none';
      }
    }
  }

  function updateInstallButtonLabel() {
    if (!actionEls[0]) return;
    var titleEl = actionEls[0].querySelector('[data-tm-title]');
    var subEl = actionEls[0].querySelector('[data-tm-sub]');
    if (!titleEl || !subEl) return;

    if (isUpdating) {
      titleEl.textContent = 'Installing update...';
      subEl.textContent = 'Do not turn off the TV. App will close automatically.';
      return;
    }

    if (updateInfo && updateInfo.downloadUrl) {
      if (updateInfo.hasUpdate) {
        titleEl.textContent = 'Install Update v' + updateInfo.latestVersion;
        subEl.textContent = 'New release found! Press OK to download and install via self-updater.';
      } else {
        titleEl.textContent = 'Reinstall Latest Release (v' + updateInfo.latestVersion + ')';
        subEl.textContent = 'Current version matches latest. Press OK to force reinstall or check again.';
      }
    } else {
      titleEl.textContent = 'Check & Install Update';
      subEl.textContent = 'Connect to TizenMilo service and check GitHub Releases for a newer .wgt.';
    }
  }

  function cleanupRecoveryWS() {
    if (wsRetryTimer) {
      clearTimeout(wsRetryTimer);
      wsRetryTimer = null;
    }
    if (ws) {
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
      } catch (e) {}
      ws = null;
    }
    wsConnected = false;
  }

  function scheduleRecoveryReconnect() {
    if (!isOpen || wsRetryTimer) return;
    if (wsRetryCount >= 6) {
      setStatus('Could not reach TizenMilo service after retries. Press OK to try again.', '#fda4af');
      appendLog('Gave up auto-reconnecting. Select Check & Install Update to retry.');
      return;
    }
    wsRetryCount += 1;
    var delayMs = Math.min(2500, 600 + wsRetryCount * 400);
    appendLog('Retrying service connection (' + wsRetryCount + '/6) in ' + delayMs + 'ms...');
    wsRetryTimer = setTimeout(function () {
      wsRetryTimer = null;
      if (isOpen) {
        connectRecoveryWS();
      }
    }, delayMs);
  }

  function connectRecoveryWS() {
    if (!isOpen) return;
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    setStatus('Connecting to TizenMilo service (' + WS_URL + ')...', '#fde68a');
    appendLog('Connecting to ' + WS_URL);

    try {
      ws = new WebSocket(WS_URL);
    } catch (e) {
      setStatus('WebSocket creation failed: ' + e.message, '#fda4af');
      appendLog('WebSocket error: ' + e.message);
      return;
    }

    var opened = false;

    ws.onopen = function () {
      opened = true;
      wsConnected = true;
      wsRetryCount = 0;
      setStatus('Connected to TizenMilo service. Checking for updates...', '#6ee7b7');
      appendLog('Service connected.');
      requestCheckUpdate();
    };

    ws.onmessage = function (ev) {
      var data;
      try { data = JSON.parse(ev.data); } catch (e) { return; }
      if (!data) return;

      if (data.type === EVENTS.CheckUpdate) {
        updateInfo = data.payload || null;
        updateInstallButtonLabel();
        if (updateInfo && updateInfo.error) {
          setStatus('Update check error: ' + updateInfo.error, '#fda4af');
          appendLog('Update check failed: ' + updateInfo.error);
        } else if (updateInfo && updateInfo.hasUpdate) {
          setStatus('Update v' + updateInfo.latestVersion + ' is ready! Press OK to install.', '#6ee7b7');
          appendLog('Found update v' + updateInfo.latestVersion + ' (' + (updateInfo.assetName || '.wgt') + ')');
        } else if (updateInfo && updateInfo.latestVersion) {
          setStatus('Latest release is v' + updateInfo.latestVersion + ' (you can still reinstall).', '#93c5fd');
          appendLog('Latest release on GitHub: v' + updateInfo.latestVersion);
        } else {
          setStatus('No releases found.', '#fde68a');
        }
      } else if (data.type === EVENTS.InstallUpdate) {
        var p = data.payload || {};
        var detail = p.detail ? ' (' + p.detail + ')' : '';
        if (p.status === 'downloading') {
          isUpdating = true;
          setStatus('Downloading update...' + detail, '#38bdf8');
          appendLog('Downloading update' + detail);
        } else if (p.status === 'uploading') {
          isUpdating = true;
          setStatus('Uploading update to TV...' + detail, '#38bdf8');
          appendLog('Uploading update' + detail);
        } else if (p.status === 'installing') {
          isUpdating = true;
          writeBootFailCount(0);
          setStatus('Installing update... App will close shortly.' + detail, '#fde68a');
          appendLog('Installing update' + detail);
        } else if (p.status === 'completed') {
          isUpdating = false;
          writeBootFailCount(0);
          setStatus('Update installed! Relaunch TizenMilo.', '#6ee7b7');
          appendLog('Update completed! Relaunch TizenMilo.');
        } else if (p.status === 'error') {
          isUpdating = false;
          setStatus('Update failed: ' + (p.error || 'Unknown error'), '#fda4af');
          appendLog('Update failed: ' + (p.error || 'Unknown error'));
        }
        updateInstallButtonLabel();
      }
    };

    ws.onerror = function () {
      wsConnected = false;
      if (!opened && !serviceStartAttempted) {
        serviceStartAttempted = true;
        setStatus('Service not running. Starting TizenMilo service...', '#fda4af');
        appendLog('WebSocket connection failed. Launching service...');
        tryStartService();
      }
    };

    ws.onclose = function () {
      wsConnected = false;
      ws = null;
      if (isOpen && !isUpdating && !opened) {
        scheduleRecoveryReconnect();
      }
    };
  }

  function tryStartService() {
    if (!isTizenEnv()) return;
    try {
      var pkgId = window.tizen.application.getCurrentApplication().appInfo.packageId;
      var serviceId = pkgId + '.StandaloneService';
      appendLog('Launching ' + serviceId + '...');
      window.tizen.application.launchAppControl(
        new window.tizen.ApplicationControl('http://tizen.org/appcontrol/operation/service'),
        serviceId,
        function () {
          appendLog('Service launch accepted. Waiting for WebSocket...');
          scheduleRecoveryReconnect();
        },
        function (err) {
          appendLog('Failed to launch service: ' + (err && err.message ? err.message : err));
          scheduleRecoveryReconnect();
        }
      );
    } catch (e) {
      appendLog('Service launch error: ' + e.message);
      scheduleRecoveryReconnect();
    }
  }

  function requestCheckUpdate() {
    if (!ws || ws.readyState !== 1) {
      wsRetryCount = 0;
      serviceStartAttempted = false;
      connectRecoveryWS();
      return;
    }
    setStatus('Checking GitHub Releases for updates...', '#fde68a');
    appendLog('Sending CheckUpdate (current: v' + getAppVersion() + ')');
    try {
      ws.send(JSON.stringify({
        type: EVENTS.CheckUpdate,
        payload: { currentVersion: getAppVersion() }
      }));
    } catch (e) {
      appendLog('Failed to send CheckUpdate: ' + e.message);
    }
  }

  function triggerInstallOrCheck() {
    if (isUpdating) return;
    if (!ws || ws.readyState !== 1) {
      wsRetryCount = 0;
      serviceStartAttempted = false;
      connectRecoveryWS();
      return;
    }
    if (updateInfo && updateInfo.downloadUrl) {
      isUpdating = true;
      updateInstallButtonLabel();
      setStatus('Starting self-update to v' + updateInfo.latestVersion + '...', '#38bdf8');
      appendLog('Installing ' + updateInfo.downloadUrl);
      try {
        ws.send(JSON.stringify({
          type: EVENTS.InstallUpdate,
          payload: { downloadUrl: updateInfo.downloadUrl }
        }));
      } catch (e) {
        isUpdating = false;
        updateInstallButtonLabel();
        appendLog('Failed to send InstallUpdate: ' + e.message);
      }
    } else {
      requestCheckUpdate();
    }
  }

  function createActionCard(title, subtitle, onClick) {
    var btn = document.createElement('div');
    btn.style.padding = '18px 22px';
    btn.style.marginBottom = '14px';
    btn.style.borderRadius = '14px';
    btn.style.border = '2px solid rgba(148, 163, 184, 0.25)';
    btn.style.backgroundColor = '#111a2e';
    btn.style.cursor = 'pointer';
    btn.style.boxSizing = 'border-box';

    var t = document.createElement('div');
    t.setAttribute('data-tm-title', '1');
    t.style.fontSize = '22px';
    t.style.fontWeight = '700';
    t.style.color = '#f8fafc';
    t.textContent = title;

    var s = document.createElement('div');
    s.setAttribute('data-tm-sub', '1');
    s.style.fontSize = '16px';
    s.style.color = '#94a3b8';
    s.style.marginTop = '4px';
    s.textContent = subtitle;

    btn.appendChild(t);
    btn.appendChild(s);
    btn._tmAction = onClick;
    btn.onclick = function () {
      var idx = actionEls.indexOf(btn);
      if (idx !== -1) {
        selectedIndex = idx;
        updateSelection();
      }
      onClick();
    };
    return btn;
  }

  function closeSafeMode() {
    if (!isOpen) return;
    isOpen = false;
    cleanupRecoveryWS();
    if (overlayEl && overlayEl.parentNode) {
      overlayEl.parentNode.removeChild(overlayEl);
    }
    overlayEl = null;
    statusEl = null;
    diagEl = null;
    logEl = null;
    actionEls = [];
  }

  function openSafeMode(reason) {
    if (isOpen) return;
    if (!document.body) {
      window.addEventListener('DOMContentLoaded', function () {
        openSafeMode(reason);
      });
      return;
    }

    isOpen = true;
    clearWatchdog();
    selectedIndex = 0;
    wsRetryCount = 0;
    serviceStartAttempted = false;

    overlayEl = document.createElement('div');
    overlayEl.id = 'tm-safe-mode-overlay';
    overlayEl.setAttribute('role', 'dialog');
    overlayEl.setAttribute('aria-modal', 'true');
    overlayEl.style.position = 'fixed';
    overlayEl.style.top = '0';
    overlayEl.style.left = '0';
    overlayEl.style.right = '0';
    overlayEl.style.bottom = '0';
    overlayEl.style.zIndex = '999999';
    overlayEl.style.backgroundColor = '#070b14';
    overlayEl.style.color = '#f1f5f9';
    overlayEl.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
    overlayEl.style.padding = '42px 64px';
    overlayEl.style.boxSizing = 'border-box';
    overlayEl.style.overflowY = 'auto';

    var header = document.createElement('div');
    header.style.display = 'flex';
    header.style.alignItems = 'center';
    header.style.justifyContent = 'space-between';
    header.style.borderBottom = '1px solid rgba(148, 163, 184, 0.2)';
    header.style.paddingBottom = '18px';
    header.style.marginBottom = '24px';

    var titleWrap = document.createElement('div');
    var badge = document.createElement('span');
    badge.textContent = 'SAFE MODE / RECOVERY';
    badge.style.display = 'inline-block';
    badge.style.padding = '5px 12px';
    badge.style.borderRadius = '999px';
    badge.style.backgroundColor = 'rgba(245, 158, 11, 0.18)';
    badge.style.border = '1px solid rgba(245, 158, 11, 0.5)';
    badge.style.color = '#fcd34d';
    badge.style.fontSize = '14px';
    badge.style.fontWeight = '700';
    badge.style.letterSpacing = '0.06em';

    var h1 = document.createElement('h1');
    h1.textContent = 'TizenMilo Recovery Console';
    h1.style.margin = '10px 0 4px 0';
    h1.style.fontSize = '34px';
    h1.style.fontWeight = '800';
    h1.style.color = '#ffffff';

    var reasonEl = document.createElement('div');
    reasonEl.textContent = 'Reason: ' + (reason || 'Recovery requested') + (lastError ? ' | Error: ' + lastError : '');
    reasonEl.style.fontSize = '16px';
    reasonEl.style.color = '#cbd5e1';

    titleWrap.appendChild(badge);
    titleWrap.appendChild(h1);
    titleWrap.appendChild(reasonEl);

    diagEl = document.createElement('div');
    diagEl.style.textAlign = 'right';
    diagEl.style.fontSize = '15px';
    diagEl.style.color = '#94a3b8';
    var d1 = document.createElement('div');
    d1.textContent = 'App: v' + getAppVersion();
    var d2 = document.createElement('div');
    d2.textContent = 'Tizen: ' + getTizenVersion();
    var d3 = document.createElement('div');
    d3.textContent = 'Use UP/DOWN + OK, BACK to close';
    diagEl.appendChild(d1);
    diagEl.appendChild(d2);
    diagEl.appendChild(d3);

    header.appendChild(titleWrap);
    header.appendChild(diagEl);
    overlayEl.appendChild(header);

    statusEl = document.createElement('div');
    statusEl.style.padding = '14px 18px';
    statusEl.style.marginBottom = '22px';
    statusEl.style.borderRadius = '12px';
    statusEl.style.backgroundColor = '#0f172a';
    statusEl.style.border = '1px solid rgba(148, 163, 184, 0.25)';
    statusEl.style.fontSize = '20px';
    statusEl.style.fontWeight = '600';
    statusEl.textContent = 'Initializing recovery mode...';
    overlayEl.appendChild(statusEl);

    var actionsWrap = document.createElement('div');
    actionEls = [
      createActionCard(
        'Check & Install Update',
        'Connect to TizenMilo service and check GitHub Releases for a newer .wgt.',
        triggerInstallOrCheck
      ),
      createActionCard(
        'Re-check GitHub Releases',
        'Refresh update info from GitHub right now.',
        requestCheckUpdate
      ),
      createActionCard(
        'Reset UI Settings & Reload',
        'Clear custom User-Agent & language settings and reload the app.',
        function () {
          safeStorageRemove('userAgent');
          safeStorageRemove('tizenmilo_lang');
          writeBootFailCount(0);
          isIntentionalExit = true;
          setStatus('Settings cleared. Reloading...', '#6ee7b7');
          setTimeout(function () { window.location.reload(); }, 400);
        }
      ),
      createActionCard(
        'Reload App Normally',
        'Reset crash counter and reload TizenMilo.',
        function () {
          writeBootFailCount(0);
          isIntentionalExit = true;
          window.location.reload();
        }
      ),
      createActionCard(
        'Exit Safe Mode',
        'Close recovery console and return to the app (or press BACK).',
        closeSafeMode
      )
    ];

    for (var i = 0; i < actionEls.length; i++) {
      actionsWrap.appendChild(actionEls[i]);
    }
    overlayEl.appendChild(actionsWrap);

    logEl = document.createElement('div');
    logEl.style.marginTop = '16px';
    logEl.style.padding = '12px 16px';
    logEl.style.height = '130px';
    logEl.style.overflowY = 'auto';
    logEl.style.borderRadius = '10px';
    logEl.style.backgroundColor = '#020617';
    logEl.style.border = '1px solid rgba(148, 163, 184, 0.2)';
    logEl.style.fontFamily = 'monospace';
    logEl.style.fontSize = '14px';
    logEl.style.color = '#94a3b8';
    overlayEl.appendChild(logEl);

    document.body.appendChild(overlayEl);
    updateSelection();
    appendLog('Safe Mode opened (' + (reason || 'manual') + ')');
    connectRecoveryWS();
  }

  // Capture-phase keydown listener so broken app code can NEVER block Safe Mode
  window.addEventListener('keydown', function (e) {
    var code = e.keyCode || e.which;

    if (isOpen) {
      // Trap ALL keys inside Safe Mode so navigation/color keys never leak to the app underneath
      e.preventDefault();
      e.stopImmediatePropagation();
      if (code === 38) { // Up
        selectedIndex = (selectedIndex - 1 + actionEls.length) % actionEls.length;
        updateSelection();
      } else if (code === 40) { // Down
        selectedIndex = (selectedIndex + 1) % actionEls.length;
        updateSelection();
      } else if (code === 13) { // OK / Enter
        if (actionEls[selectedIndex] && actionEls[selectedIndex]._tmAction) {
          actionEls[selectedIndex]._tmAction();
        }
      } else if (code === 10009 || code === 27) { // Return / Escape
        closeSafeMode();
      }
      return;
    }

    // Emergency trigger 1: Press '0' (keyCode 48) 3 times within 2.5s
    if (code === 48) {
      var now = Date.now();
      zeroPresses.push(now);
      zeroPresses = zeroPresses.filter(function (t) { return now - t < 2500; });
      if (zeroPresses.length >= 3) {
        zeroPresses = [];
        e.preventDefault();
        e.stopImmediatePropagation();
        openSafeMode('Emergency key combo (0-0-0)');
      }
      return;
    }

    // Emergency trigger 2: Press Info key (457)
    if (code === 457) {
      e.preventDefault();
      e.stopImmediatePropagation();
      openSafeMode('Emergency Info key');
      return;
    }

    // Emergency trigger 3: Red -> Green -> Yellow -> Blue sequence
    if (code === 403 || code === 404 || code === 405 || code === 406) {
      colorSeq.push(code);
      if (colorSeq.length > 4) colorSeq.shift();
      var match = colorSeq.length === 4;
      for (var i = 0; i < 4 && match; i++) {
        if (colorSeq[i] !== COLOR_COMBO[i]) match = false;
      }
      if (match) {
        colorSeq = [];
        e.preventDefault();
        e.stopImmediatePropagation();
        openSafeMode('Emergency color combo (R-G-Y-B)');
      }
    }
  }, true);

  function isBenignError(msg) {
    if (!msg) return true;
    var s = String(msg);
    if (s.indexOf('ResizeObserver') !== -1) return true;
    if (s === 'Script error.') return true;
    return false;
  }

  // Automatic trigger 1: Uncaught JS error before UI becomes healthy
  window.addEventListener('error', function (ev) {
    if (isHealthy || isIntentionalExit) return;
    // Ignore non-JS resource load errors (e.g. broken img/link)
    if (!ev || !ev.message) return;
    if (isBenignError(ev.message)) return;
    lastError = ev.message;
    openSafeMode('Startup JS crash');
  });

  window.addEventListener('unhandledrejection', function (ev) {
    if (isHealthy || isIntentionalExit) return;
    var msg = (ev && ev.reason) ? String(ev.reason) : 'Unhandled promise rejection';
    if (isBenignError(msg)) return;
    lastError = msg;
    openSafeMode('Startup promise crash');
  });
})();
