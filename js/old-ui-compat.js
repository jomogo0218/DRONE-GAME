/* 舊 UI 相容修補外掛（2026-12-15）
   目的：保留舊版計分器畫面與 js/scoreboard.js 不動，只補上與修復版 GAS 後端的相容：
   1. 紀錄面板加「老師密碼」欄位與「清除全部本機資料」按鈕（DOM 注入，不改版面設計）。
   2. 寫入（saveMatch / saveBrush / saveAvatar）與載入名單（list）自動附老師權杖；
      未輸入密碼時不送出、跳出提示，成績先排隊，輸入密碼後自動補送（不重複送）。
   3. GAS 網址白名單：只接受 https://script.google.com/macros/s/.../exec，
      存入本機或送出請求前都會檢查，假網址一律阻擋。
   4. 回傳與本機紀錄資料淨化：數字欄位做上限、大頭貼網址白名單、
      姓名/備註去除單引號（補舊 escapeHtml 未跳脫單引號的縫隙）。
   5. 大頭貼只收 JPEG/PNG 且檔案上限 8MB。
   載入順序：js/security.js → js/roster.js → js/scoreboard.js → 本檔。
   本檔不含任何密碼或權杖；密碼只存在 sessionStorage，關分頁即消失。 */
(function (root) {
  'use strict';
  var S = root.DroneSecurity;
  if (!S) return; // security.js 未載入時不啟用，避免半套修補

  var GAS_URL_KEY = 'chsh-drone-gas-url-v1';
  var SCORE_RECORD_KEY = 'chsh-drone-score-records-v1';
  var AVATAR_KEY = 'chsh-drone-avatars-v1';
  var WRITE_ACTIONS = { saveMatch: 1, saveBrush: 1, saveAvatar: 1 };
  var AVATAR_MAX_BYTES = 8 * 1024 * 1024;
  var pendingWrites = []; // 未輸入密碼時被擋下的寫入，輸入密碼後補送
  var warnedBadUrl = false;

  function cleanText(v, max) {
    return String(v == null ? '' : v).replace(/'/g, '').slice(0, max || 60);
  }

  /* ---------- 資料淨化 ---------- */
  function sanitizeRecordList(list, kind) {
    if (!Array.isArray(list)) return list;
    return list.map(function (item) {
      if (!item || typeof item !== 'object') return item;
      var out = {};
      Object.keys(item).forEach(function (k) { out[k] = item[k]; });
      if (kind === 'match') {
        out.round = Math.max(1, S.num(item.round, 99) || 1);
        out.blue = S.num(item.blue, 50);
        out.red = S.num(item.red, 50);
        out.length = [90, 120, 180].indexOf(Number(item.length)) >= 0 ? Number(item.length) : 180;
        out.blueName = cleanText(item.blueName, 16);
        out.redName = cleanText(item.redName, 16);
        out.note = cleanText(item.note || '正規賽', 60);
      } else {
        out.score = S.num(item.score, 100);
        out.name = cleanText(item.name, 16);
        out.brushType = (item.brushType === '有刷' || item.brushType === '無刷') ? item.brushType : '';
      }
      out.at = Number(item.at) || 0;
      return out;
    });
  }

  function sanitizeAvatars(map) {
    if (!map || typeof map !== 'object') return map;
    var out = {};
    Object.keys(map).forEach(function (name) {
      var url = S.safeAvatarUrl(map[name]);
      if (url) out[cleanText(name, 16)] = url;
    });
    return out;
  }

  function sanitizeGasData(data) {
    if (!data || typeof data !== 'object') return data;
    if (Array.isArray(data.match)) data.match = sanitizeRecordList(data.match, 'match');
    if (Array.isArray(data.brush)) data.brush = sanitizeRecordList(data.brush, 'brush');
    if (data.avatars) data.avatars = sanitizeAvatars(data.avatars);
    if (Array.isArray(data.roster)) {
      data.roster = data.roster.map(function (p) {
        if (!p || typeof p !== 'object') return p;
        return { name: cleanText(p.name, 16),
                 brush: (p.brush === '有刷' || p.brush === '無刷') ? p.brush : '' };
      }).filter(function (p) { return p && p.name; });
    }
    return data;
  }

  // 本機舊紀錄在計分器 init 讀取前先淨化（本檔在 DOMContentLoaded 前執行）
  function sanitizeLocalStorage() {
    try {
      var raw = localStorage.getItem(SCORE_RECORD_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          parsed.match = sanitizeRecordList(parsed.match, 'match');
          parsed.brush = sanitizeRecordList(parsed.brush, 'brush');
          localStorage.setItem(SCORE_RECORD_KEY, JSON.stringify(parsed));
        }
      }
    } catch (e) {}
    try {
      var rawAvatars = localStorage.getItem(AVATAR_KEY);
      if (rawAvatars) {
        localStorage.setItem(AVATAR_KEY, JSON.stringify(sanitizeAvatars(JSON.parse(rawAvatars))));
      }
    } catch (e) {}
    // 先前若存了不合格的 GAS 網址，直接移除，回到預設網址
    try {
      var saved = String(localStorage.getItem(GAS_URL_KEY) || '').trim();
      if (saved && !S.isValidGasUrl(saved)) localStorage.removeItem(GAS_URL_KEY);
    } catch (e) {}
  }

  /* ---------- GAS 網址存入白名單 ---------- */
  function guardGasUrlStorage() {
    try {
      var proto = root.Storage && root.Storage.prototype;
      if (!proto || proto.__droneCompatGuarded) return;
      var originalSetItem = proto.setItem;
      proto.setItem = function (key, value) {
        if (key === GAS_URL_KEY && value && !S.isValidGasUrl(value)) {
          root.alert('GAS 網址格式不正確，未儲存。\n只接受 https://script.google.com/macros/s/.../exec 格式的網址。');
          return;
        }
        return originalSetItem.apply(this, arguments);
      };
      proto.__droneCompatGuarded = true;
    } catch (e) {}
  }

  /* ---------- 請求攔截：附權杖、擋假網址、未輸密碼提示 ---------- */
  var originalFetch = root.fetch ? root.fetch.bind(root) : null;

  function syntheticResponse(payload) {
    return Promise.resolve(new Response(JSON.stringify(payload), {
      status: 200, headers: { 'Content-Type': 'application/json' }
    }));
  }

  function setHint(text) {
    var el = document.getElementById('teacherTokenHint');
    if (el) el.textContent = text;
  }

  function flushPendingWrites() {
    var token = S.getToken();
    if (!token || !pendingWrites.length || !originalFetch) return Promise.resolve(0);
    var queue = pendingWrites.slice();
    pendingWrites = [];
    var sent = 0;
    var chain = Promise.resolve();
    queue.forEach(function (job) {
      chain = chain.then(function () {
        var body = JSON.parse(job.bodyText);
        body.token = token;
        return originalFetch(job.url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(body)
        }).then(function (res) { return res.json(); }).then(function (data) {
          if (data && data.ok !== false) sent += 1;
          else pendingWrites.push(job); // 密碼錯誤等情況留待下次
        }).catch(function () { pendingWrites.push(job); });
      });
    });
    return chain.then(function () {
      if (sent > 0) {
        setHint('已補送 ' + sent + ' 筆先前未寫入的紀錄到試算表。');
        if (typeof root.syncFromGas === 'function') root.syncFromGas(true);
      } else if (pendingWrites.length) {
        setHint('補送未成功，請確認老師密碼是否正確，再重新輸入一次。');
      }
      return sent;
    });
  }

  function installFetchGuard() {
    if (!originalFetch) return;
    root.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var bodyText = init && typeof init.body === 'string' ? init.body : '';
      var body = null;
      if (bodyText) { try { body = JSON.parse(bodyText); } catch (e) {} }
      var action = body && typeof body.action === 'string' ? body.action : '';
      var isGasAction = action === 'list' || WRITE_ACTIONS[action];
      if (!isGasAction) return originalFetch(input, init);

      if (!S.isValidGasUrl(url)) {
        if (!warnedBadUrl) {
          warnedBadUrl = true;
          root.alert('已阻擋送出：GAS 網址格式不正確。\n請在紀錄面板確認網址為 https://script.google.com/macros/s/.../exec');
        }
        setHint('GAS 網址格式不正確，已阻擋送出，請修正紀錄面板的網址。');
        return syntheticResponse({ ok: false, error: 'GAS 網址格式不正確' });
      }

      var token = S.getToken();
      if (WRITE_ACTIONS[action] && !token) {
        if (pendingWrites.length < 30) pendingWrites.push({ url: url, bodyText: bodyText });
        setHint('尚未輸入老師密碼：這筆只存在本機。輸入密碼後會自動補送到試算表。');
        root.alert('尚未輸入老師密碼，這筆紀錄只存在本機、還沒寫入試算表。\n請打開紀錄面板輸入老師密碼，輸入後會自動補送。');
        return syntheticResponse({ ok: false, error: '未授權：請先在計分器輸入老師密碼' });
      }

      if (token) body.token = token;
      var nextInit = {};
      Object.keys(init || {}).forEach(function (k) { nextInit[k] = init[k]; });
      nextInit.body = JSON.stringify(body);
      return originalFetch(url, nextInit).then(function (res) {
        return res.clone().json().then(function (data) {
          return new Response(JSON.stringify(sanitizeGasData(data)), {
            status: res.status, headers: { 'Content-Type': 'application/json' }
          });
        }).catch(function () { return res; });
      });
    };
  }

  /* ---------- 大頭貼檔案檢查 ---------- */
  function guardAvatarInputs() {
    document.addEventListener('change', function (event) {
      var input = event.target;
      if (!input || (input.id !== 'blueAvatarInput' && input.id !== 'redAvatarInput')) return;
      var file = input.files && input.files[0];
      if (!file) return;
      if (file.type !== 'image/jpeg' && file.type !== 'image/png') {
        event.stopPropagation();
        input.value = '';
        root.alert('大頭貼只接受 JPEG 或 PNG 照片，請換一張再試。');
        return;
      }
      if (file.size > AVATAR_MAX_BYTES) {
        event.stopPropagation();
        input.value = '';
        root.alert('這張照片太大了（上限 8MB），請換一張較小的照片。');
      }
    }, true); // capture 階段先檢查，不合格就不讓計分器處理
    ['blueAvatarInput', 'redAvatarInput'].forEach(function (id) {
      var input = document.getElementById(id);
      if (input) input.setAttribute('accept', 'image/jpeg,image/png');
    });
  }

  /* ---------- 紀錄面板：老師密碼欄位與清除按鈕 ---------- */
  function injectPanelControls() {
    var gasInput = document.getElementById('gasUrlInput');
    if (!gasInput || document.getElementById('teacherTokenInput')) return;

    var wrap = document.createElement('div');
    wrap.style.cssText = 'margin-top:10px;text-align:left;';

    var label = document.createElement('label');
    label.setAttribute('for', 'teacherTokenInput');
    label.textContent = '老師密碼（寫入成績與大頭貼用）';
    label.style.cssText = 'display:block;font-size:11px;font-weight:700;opacity:.85;margin-bottom:4px;';

    var input = document.createElement('input');
    input.id = 'teacherTokenInput';
    input.type = 'password';
    input.autocomplete = 'off';
    input.placeholder = '輸入老師密碼（關閉分頁後自動消失）';
    input.value = S.getToken();
    input.style.cssText = 'display:block;width:100%;box-sizing:border-box;padding:8px 10px;' +
      'border-radius:8px;border:1px solid rgba(148,163,184,.45);' +
      'background:rgba(15,23,42,.55);color:inherit;font-size:13px;';

    var hint = document.createElement('div');
    hint.id = 'teacherTokenHint';
    hint.style.cssText = 'font-size:11px;line-height:1.5;opacity:.85;margin-top:4px;';
    hint.textContent = S.getToken()
      ? '已輸入老師密碼：成績與大頭貼會寫入試算表。'
      : '未輸入老師密碼時只能本機計分，成績不會寫入試算表。';

    var clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.id = 'clearAllLocalBtn';
    clearBtn.textContent = '清除全部本機資料';
    clearBtn.style.cssText = 'margin-top:10px;padding:7px 12px;border-radius:8px;' +
      'border:1px solid rgba(244,63,94,.55);background:transparent;color:inherit;' +
      'font-size:12px;font-weight:700;cursor:pointer;';

    input.addEventListener('input', function () {
      S.setToken(input.value.trim());
      hint.textContent = input.value.trim()
        ? '已輸入老師密碼：成績與大頭貼會寫入試算表。'
        : '未輸入老師密碼時只能本機計分，成績不會寫入試算表。';
    });
    input.addEventListener('change', function () {
      S.setToken(input.value.trim());
      if (!input.value.trim()) return;
      flushPendingWrites().then(function (sent) {
        if (!sent && typeof root.syncFromGas === 'function') root.syncFromGas(true);
      });
    });
    clearBtn.addEventListener('click', function () {
      if (!root.confirm('確定清除此裝置全部本機資料？\n（姓名、紀錄、大頭貼、GAS 網址與老師密碼都會清掉，不會影響 Google 試算表）')) return;
      S.clearAllLocal();
      root.location.reload();
    });

    wrap.appendChild(label);
    wrap.appendChild(input);
    wrap.appendChild(hint);
    wrap.appendChild(clearBtn);
    gasInput.parentNode.insertBefore(wrap, gasInput.nextSibling);
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    root.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js?v=37').then(function (reg) {
        if (reg && reg.update) reg.update();
      }).catch(function () {});
    });
  }

  sanitizeLocalStorage();
  guardGasUrlStorage();
  installFetchGuard();

  function onReady() {
    injectPanelControls();
    guardAvatarInputs();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onReady);
  else onReady();
  registerServiceWorker();

  root.DroneOldUiCompat = { flushPendingWrites: flushPendingWrites };
})(window);
