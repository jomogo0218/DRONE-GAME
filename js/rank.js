/* 舊 UI 相容修補：排行榜（2026-12-15）
   版面維持舊版，分類只留刷分無刷／有刷兩個；1.5／2／3 分鐘場次排行榜已移除
   （計分器本身的 1.5／2／3 分鐘計時不受影響）。舊 rank.html 的場次分頁
   會由本檔在載入時移除，舊連結 ?board=90/120/180 一律回到刷分無刷。
   資料改讀修復版 GAS 公開格式（brushRanksByType / avatars），
   不再下載完整名單與全部紀錄，也不再把紀錄與大頭貼寫回本機。
   安全：escapeHtml 補單引號、數字上限、大頭貼網址白名單、GAS 網址白名單、
   無 inline onerror。本檔自帶安全小工具，不依賴 js/security.js。
   注意：公開格式沒有「出場」次數，該欄顯示「—」，不捏造數字。 */
(function () {
  'use strict';

  var GAS_URL_KEY = 'chsh-drone-gas-url-v1';
  var DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbyj4TyGJjRhlu5U1bTZ_vFF86C80HotK8_3IH5C6LHHPNw6J-chC3sHizVHcvJH6Nsw_Q/exec';
  var LEGACY_GAS_URLS = [
    'https://script.google.com/macros/s/AKfycbw4UuF64TfP8u7r73_BVorC3eMmmufKxFsxNkdAsRi267L4i-cw256ic8PrgjRNZKV0Kw/exec'
  ];
  var GAS_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

  var boards = {
    'brush-none': { title: '刷分賽無刷排行榜', brushType: '無刷' },
    'brush-yes': { title: '刷分賽有刷排行榜', brushType: '有刷' }
  };
  var currentBoard = 'brush-none';
  var publicData = null;
  var avatarMap = {};

  function cleanName(value) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 16);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function num(value, max) {
    var n = Math.floor(Number(value));
    if (!isFinite(n) || n < 0) return 0;
    return Math.min(n, max);
  }

  function safeAvatarUrl(url) {
    var s = String(url || '');
    if (/^https:\/\/lh3\.googleusercontent\.com\//.test(s)) return s;
    if (/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(s)) return s;
    return '';
  }

  function formatTime(ts) {
    var d = new Date(Number(ts) || Date.now());
    var mm = String(d.getMonth() + 1).padStart(2, '0');
    var dd = String(d.getDate()).padStart(2, '0');
    var hh = String(d.getHours()).padStart(2, '0');
    var mi = String(d.getMinutes()).padStart(2, '0');
    return mm + '/' + dd + ' ' + hh + ':' + mi;
  }

  function gasUrl() {
    try {
      var saved = String(localStorage.getItem(GAS_URL_KEY) || '').trim();
      if (!saved || LEGACY_GAS_URLS.indexOf(saved) !== -1 || !GAS_RE.test(saved)) return DEFAULT_GAS_URL;
      return saved;
    } catch (err) {
      return DEFAULT_GAS_URL;
    }
  }

  function setStatus(text) {
    var el = document.getElementById('rankStatus');
    if (el) el.textContent = text;
  }

  function currentRanks() {
    var board = boards[currentBoard];
    if (!publicData) return [];
    var list = publicData.brushRanksByType && publicData.brushRanksByType[board.brushType];
    if (!Array.isArray(list)) return [];
    var maxScore = 100;
    return list.map(function (row, index) {
      return {
        rank: num(row && row.rank, 999) || index + 1,
        name: cleanName(row && row.name),
        score: num(row && row.score, maxScore),
        at: Number(row && row.at) || 0
      };
    }).filter(function (row) { return row.name; });
  }

  function avatarHtml(name, sizeClass) {
    var src = safeAvatarUrl(avatarMap[cleanName(name)]);
    if (src) {
      return '<img class="avatar ' + (sizeClass || '') + '" src="' + escapeHtml(src) + '" alt="">';
    }
    var letter = escapeHtml((cleanName(name) || '?').slice(0, 1));
    return '<span class="avatar avatar-fallback ' + (sizeClass || '') + '">' + letter + '</span>';
  }

  function podiumCard(row, place) {
    if (!row) {
      return '<article class="podium-card place-' + place + '"><div class="medal">' + place + '</div><div class="podium-name">虛位以待</div><div class="podium-score">—</div><div class="podium-meta">尚無成績</div></article>';
    }
    return '<article class="podium-card place-' + place + '">'
      + '<div class="medal">' + place + '</div>'
      + avatarHtml(row.name, 'avatar-lg')
      + '<div class="podium-name">' + escapeHtml(row.name) + '</div>'
      + '<div class="podium-score">' + row.score + '</div>'
      + '<div class="podium-meta">最高分 · ' + formatTime(row.at) + '</div>'
      + '</article>';
  }

  function render() {
    var board = boards[currentBoard];
    var ranks = currentRanks();

    document.getElementById('boardTitle').textContent = board.title;
    document.getElementById('boardCount').textContent = ranks.length + ' 名選手／隊伍';
    document.getElementById('updatedAt').textContent = '畫面更新 ' + formatTime(Date.now());

    document.getElementById('podium').innerHTML =
      podiumCard(ranks[1], 2) + podiumCard(ranks[0], 1) + podiumCard(ranks[2], 3);

    var body = document.getElementById('rankBody');
    if (!ranks.length) {
      body.innerHTML = '<tr><td colspan="5" class="empty">' +
        '這個刷分組還沒有可排名的成績。同一人有刷與無刷會分開計算。' +
        '</td></tr>';
    } else {
      body.innerHTML = ranks.map(function (row) {
        var klass = row.rank <= 3 ? ' top-' + row.rank : '';
        return '<tr>'
          + '<td><span class="rank-pill' + klass + '">' + row.rank + '</span></td>'
          + '<td><span class="name-cell">' + avatarHtml(row.name, 'avatar-sm') + '<span>' + escapeHtml(row.name) + '</span></span></td>'
          + '<td class="num">' + row.score + '</td>'
          + '<td class="num">—</td>'
          + '<td class="num">' + formatTime(row.at) + '</td>'
          + '</tr>';
      }).join('');
    }

    Array.prototype.forEach.call(document.querySelectorAll('img.avatar'), function (img) {
      img.addEventListener('error', function () {
        var span = document.createElement('span');
        span.className = img.className + ' avatar-fallback';
        span.textContent = '?';
        img.replaceWith(span);
      });
    });
  }

  function syncFromGas() {
    setStatus('正在同步 Google 試算表…');
    return fetch(gasUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'list' }) // 公開讀取，不帶老師密碼
    }).then(function (res) {
      return res.json();
    }).then(function (data) {
      if (!data || data.ok === false) throw new Error('sync failed');
      publicData = data;
      avatarMap = {};
      if (data.avatars && typeof data.avatars === 'object') {
        Object.keys(data.avatars).forEach(function (name) {
          var key = cleanName(name);
          var url = safeAvatarUrl(data.avatars[name]);
          if (key && url) avatarMap[key] = url;
        });
      }
      setStatus('資料來源：Google 試算表 · 剛剛更新');
      return true;
    }).catch(function () {
      setStatus(publicData ? '試算表同步失敗，顯示上次同步資料' : '試算表同步失敗');
      return false;
    });
  }

  function normalizeBoard(id) {
    if (id === 'brush' || id === 'brush-無刷' || id === '無刷') return 'brush-none';
    if (id === 'brush-有刷' || id === '有刷') return 'brush-yes';
    return boards[id] ? id : 'brush-none';
  }

  // 舊 rank.html 仍有 1.5／2／3 分鐘場次分頁，載入時直接移除，只留刷分兩組。
  function pruneMatchTabs() {
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (tab) {
      var id = tab.getAttribute('data-board');
      if (!boards[id]) tab.remove();
    });
  }

  function setBoard(id) {
    if (!boards[id]) return;
    currentBoard = id;
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (tab) {
      tab.classList.toggle('is-active', tab.getAttribute('data-board') === id);
    });
    render();
  }

  function refresh() {
    render();
    return syncFromGas().then(function () { render(); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var params = new URLSearchParams(location.search);
    currentBoard = normalizeBoard(params.get('board'));
    pruneMatchTabs();

    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (tab) {
      tab.addEventListener('click', function () {
        setBoard(tab.getAttribute('data-board'));
      });
    });

    document.getElementById('refreshBtn').addEventListener('click', function () {
      refresh();
    });

    setBoard(currentBoard);
    refresh();
    setInterval(refresh, 12000);
  });
})();
