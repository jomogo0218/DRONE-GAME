/* 修復版排行榜：只用 GAS 公開排行榜資料，不下載名單與全部紀錄；
   所有數字 Number 化、姓名跳脫、大頭貼網址白名單、無 inline onerror。 */
(function () {
  'use strict';
  var DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbyj4TyGJjRhlu5U1bTZ_vFF86C80HotK8_3IH5C6LHHPNw6J-chC3sHizVHcvJH6Nsw_Q/exec';
  // 排行榜只保留刷分賽：無刷／有刷，不再顯示 1.5／2／3 分鐘場次分類。
  var boards = {
    'brush-none': { title: '無刷', label: '刷分賽無刷排行榜', pick: function (d) { return d.brushRanksByType && d.brushRanksByType['無刷']; } },
    'brush-yes': { title: '有刷', label: '刷分賽有刷排行榜', pick: function (d) { return d.brushRanksByType && d.brushRanksByType['有刷']; } }
  };
  var current = 'brush-none', data = null, avatars = {};
  var S = window.DroneSecurity;

  // HTML 分頁 data-board 寫法不一（brush-無刷／無刷／brushless…）時，
  // 一律對應回 boards 的 key，避免 boards[current] 為 undefined 使標題不切換。
  function normalizeBoard(value, text) {
    var v = String(value || '').trim();
    if (boards[v]) return v;
    var s = (v + ' ' + String(text || '')).toLowerCase();
    if (/無刷|brushless|brush-none|brush_none|none/.test(s)) return 'brush-none';
    if (/有刷|brushed|brush-yes|brush_yes/.test(s)) return 'brush-yes';
    if (/brush|刷/.test(s)) return 'brush-none';
    // 舊連結 ?board=90／120／180 或舊場次分頁一律視為無效，回到預設無刷。
    return null;
  }

  function gasUrl() {
    try {
      var saved = String(localStorage.getItem('chsh-drone-gas-url-v1') || '').trim();
      return S.isValidGasUrl(saved) ? saved : DEFAULT_GAS_URL;
    } catch (e) { return DEFAULT_GAS_URL; }
  }
  function fmt(ts) {
    var d = new Date(Number(ts) || Date.now());
    function p(n) { return String(n).padStart(2, '0'); }
    return p(d.getMonth() + 1) + '/' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function avatarHtml(name, cls) {
    var src = S.safeAvatarUrl(avatars[name]);
    if (src) return '<img class="avatar ' + cls + '" src="' + S.escapeHtml(src) + '" alt="">';
    return '<span class="avatar avatar-fallback ' + cls + '">' + S.escapeHtml(String(name || '?').slice(0, 1)) + '</span>';
  }
  function rows() {
    var list = data ? (boards[current] || boards['brush-none']).pick(data) : null;
    if (!Array.isArray(list)) return [];
    return list.map(function (r) {
      return { rank: S.num(r.rank, 999), name: String(r.name || '').slice(0, 16),
               score: S.num(r.score, 100), at: Number(r.at) || 0 };
    }).filter(function (r) { return r.name; });
  }
  function podium(row, place) {
    if (!row) return '<article class="podium-card place-' + place + '"><div class="medal">' + place +
      '</div><div class="podium-name">虛位以待</div><div class="podium-score">—</div><div class="podium-meta">尚無成績</div></article>';
    return '<article class="podium-card place-' + place + '"><div class="medal">' + place + '</div>' +
      avatarHtml(row.name, 'avatar-lg') + '<div class="podium-name">' + S.escapeHtml(row.name) +
      '</div><div class="podium-score">' + row.score + '</div><div class="podium-meta">最高分 · ' +
      fmt(row.at) + '</div></article>';
  }
  function render() {
    var list = rows();
    var board = boards[current] || boards['brush-none'];
    document.title = 'CHSH DRONE TEAM｜' + board.label;
    document.getElementById('boardTitle').innerHTML =
      '刷分賽<span class="gold">' + board.title + '</span>排行榜';
    document.getElementById('boardCount').textContent = list.length + ' 名選手';
    document.getElementById('boardBest').textContent =
      list.length ? '最高分 ' + list[0].score + ' 球' : '最高分 —';
    document.getElementById('updatedAt').textContent = '畫面更新 ' + fmt(Date.now());
    document.getElementById('podium').innerHTML = podium(list[1], 2) + podium(list[0], 1) + podium(list[2], 3);
    var box = document.getElementById('rankList');
    if (!list.length) {
      box.innerHTML = '<div class="empty">這個組別還沒有成績，<br>第一個上場的人就是第一名。</div>';
    } else {
      var best = Math.max(1, list[0].score);
      box.innerHTML = list.map(function (r) {
        var klass = r.rank <= 3 ? ' top-' + r.rank : '';
        var gap = r.rank === 1 ? '目前領先' : '距第一名 ' + Math.max(0, list[0].score - r.score) + ' 球';
        return '<div class="row"><div><span class="rank-pill' + klass + '">' + r.rank + '</span></div>' +
          '<div><span class="name-cell">' + avatarHtml(r.name, 'avatar-sm') +
          '<span><span class="name">' + S.escapeHtml(r.name) + '</span>' +
          '<span class="meta">　' + gap + ' · ' + fmt(r.at) + '</span></span></span>' +
          '<div class="bar"><i style="width:' + Math.round(r.score / best * 100) + '%"></i></div></div>' +
          '<div class="score">' + r.score + '<small>最高進球</small></div></div>';
      }).join('');
    }
    Array.prototype.forEach.call(document.querySelectorAll('img.avatar'), function (img) {
      img.addEventListener('error', function () { img.remove(); });
    });
  }
  function sync() {
    var el = document.getElementById('rankStatus');
    if (el) el.textContent = '正在同步 Google 試算表…';
    return fetch(gasUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'list' }) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || d.ok === false) throw new Error('sync');
        data = d; avatars = (d.avatars && typeof d.avatars === 'object') ? d.avatars : {};
        if (el) el.textContent = '資料來源：Google 試算表 · 剛剛更新';
      })
      .catch(function () { if (el) el.textContent = '試算表同步失敗'; })
      .then(render);
  }
  document.addEventListener('DOMContentLoaded', function () {
    var board = normalizeBoard(new URLSearchParams(location.search).get('board'), '');
    if (board) current = board;
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (tab) {
      var boardKey = normalizeBoard(tab.getAttribute('data-board'), tab.textContent);
      if (!boardKey) { tab.remove(); return; } // 移除舊 1.5／2／3 分鐘場次分頁
      tab.classList.toggle('is-active', boardKey === current);
      tab.addEventListener('click', function () {
        current = normalizeBoard(tab.getAttribute('data-board'), tab.textContent) || current;
        Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
          t.classList.toggle('is-active', t === tab);
        });
        render();
      });
    });
    document.getElementById('refreshBtn').addEventListener('click', sync);
    render(); sync();
    setInterval(sync, 30000); // 原 12 秒改 30 秒，省 GAS 配額
  });
})();
