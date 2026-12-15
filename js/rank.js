/* 修復版排行榜：只用 GAS 公開排行榜資料，不下載名單與全部紀錄；
   所有數字 Number 化、姓名跳脫、大頭貼網址白名單、無 inline onerror。 */
(function () {
  'use strict';
  var DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbyj4TyGJjRhlu5U1bTZ_vFF86C80HotK8_3IH5C6LHHPNw6J-chC3sHizVHcvJH6Nsw_Q/exec';
  var boards = {
    '90': { title: '1.5分 場次排行榜', pick: function (d) { return d.matchRanks && d.matchRanks['90']; } },
    '120': { title: '2 分鐘場次排行榜', pick: function (d) { return d.matchRanks && d.matchRanks['120']; } },
    '180': { title: '3 分鐘場次排行榜', pick: function (d) { return d.matchRanks && d.matchRanks['180']; } },
    'brush-none': { title: '刷分賽無刷排行榜', pick: function (d) { return d.brushRanksByType && d.brushRanksByType['無刷']; } },
    'brush-yes': { title: '刷分賽有刷排行榜', pick: function (d) { return d.brushRanksByType && d.brushRanksByType['有刷']; } }
  };
  var current = '90', data = null, avatars = {};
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
    if (/90|1\.5/.test(s)) return '90';
    if (/120|2\s*分/.test(s)) return '120';
    if (/180|3\s*分/.test(s)) return '180';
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
    var list = data ? (boards[current] || boards['90']).pick(data) : null;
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
    document.getElementById('boardTitle').textContent = (boards[current] || boards['90']).title;
    document.getElementById('boardCount').textContent = list.length + ' 名選手／隊伍';
    document.getElementById('updatedAt').textContent = '畫面更新 ' + fmt(Date.now());
    document.getElementById('podium').innerHTML = podium(list[1], 2) + podium(list[0], 1) + podium(list[2], 3);
    var body = document.getElementById('rankBody');
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="5" class="empty">這個項目還沒有可排名的成績。</td></tr>';
      return;
    }
    body.innerHTML = list.map(function (r) {
      var klass = r.rank <= 3 ? ' top-' + r.rank : '';
      return '<tr><td><span class="rank-pill' + klass + '">' + r.rank + '</span></td>' +
        '<td><span class="name-cell">' + avatarHtml(r.name, 'avatar-sm') + '<span>' +
        S.escapeHtml(r.name) + '</span></span></td><td class="num">' + r.score +
        '</td><td class="num">—</td><td class="num">' + fmt(r.at) + '</td></tr>';
    }).join('');
    Array.prototype.forEach.call(body.querySelectorAll('img.avatar'), function (img) {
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
      tab.classList.toggle('is-active',
        normalizeBoard(tab.getAttribute('data-board'), tab.textContent) === current);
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
