(function () {
  var SCORE_RECORD_KEY = 'chsh-drone-score-records-v1';
  var GAS_URL_KEY = 'chsh-drone-gas-url-v1';
  var AVATAR_KEY = 'chsh-drone-avatars-v1';
  var avatarMap = {};
  var DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbyj4TyGJjRhlu5U1bTZ_vFF86C80HotK8_3IH5C6LHHPNw6J-chC3sHizVHcvJH6Nsw_Q/exec';
  var LEGACY_GAS_URLS = [
    'https://script.google.com/macros/s/AKfycbw4UuF64TfP8u7r73_BVorC3eMmmufKxFsxNkdAsRi267L4i-cw256ic8PrgjRNZKV0Kw/exec'
  ];
  var scoreRecords = { match: [], brush: [] };
  var currentBoard = '90';
  var sourceLabel = '本機紀錄';

  var boards = {
    '90': { title: '1.5分 場次排行榜', kind: 'match', length: 90 },
    '120': { title: '2 分鐘場次排行榜', kind: 'match', length: 120 },
    '180': { title: '3 分鐘場次排行榜', kind: 'match', length: 180 },
    'brush-none': { title: '刷分賽無刷排行榜', kind: 'brush', brushType: '無刷' },
    'brush-yes': { title: '刷分賽有刷排行榜', kind: 'brush', brushType: '有刷' }
  };

  function cleanName(value) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 16);
  }

  function escapeHtml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTime(ts) {
    var d = new Date(ts || Date.now());
    var mm = String(d.getMonth() + 1).padStart(2, '0');
    var dd = String(d.getDate()).padStart(2, '0');
    var hh = String(d.getHours()).padStart(2, '0');
    var mi = String(d.getMinutes()).padStart(2, '0');
    return mm + '/' + dd + ' ' + hh + ':' + mi;
  }

  function matchLengthOf(item) {
    var seconds = Number(item && item.length);
    if (seconds === 90 || seconds === 120 || seconds === 180) return seconds;
    return 180;
  }

  function rankRows(rows) {
    rows.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return (b.at || 0) - (a.at || 0);
    });
    var lastScore = null;
    var lastRank = 0;
    rows.forEach(function (row, index) {
      if (lastScore === null || row.score !== lastScore) lastRank = index + 1;
      row.rank = lastRank;
      lastScore = row.score;
    });
    return rows;
  }

  function buildMatchRanks(lengthSeconds) {
    var best = {};
    scoreRecords.match.forEach(function (item) {
      if (matchLengthOf(item) !== lengthSeconds) return;
      [
        { name: cleanName(item.blueName), score: Number(item.blue) || 0, at: item.at },
        { name: cleanName(item.redName), score: Number(item.red) || 0, at: item.at }
      ].forEach(function (side) {
        if (!side.name) return;
        var current = best[side.name];
        if (!current) {
          best[side.name] = { name: side.name, score: side.score, at: side.at, plays: 1 };
        } else {
          current.plays += 1;
          if (side.score > current.score || (side.score === current.score && side.at > current.at)) {
            current.score = side.score;
            current.at = side.at;
          }
        }
      });
    });
    return rankRows(Object.keys(best).map(function (key) { return best[key]; }));
  }

  function brushTypeOf(item) {
    var saved = String(item && item.brushType || '');
    if (saved === '有刷' || saved === '無刷') return saved;
    return typeof window.rosterBrushType === 'function' ? window.rosterBrushType(item && item.name) : '';
  }

  function buildBrushRanks(brushType) {
    var best = {};
    scoreRecords.brush.forEach(function (item) {
      var name = cleanName(item.name);
      if (!(typeof window.isRosterName === 'function' && window.isRosterName(name))) return;
      if (brushTypeOf(item) !== brushType) return;
      var score = Number(item.score) || 0;
      var current = best[name];
      if (!current) best[name] = { name: name, score: score, at: item.at, plays: 1 };
      else {
        best[name].plays += 1;
        if (score > current.score || (score === current.score && item.at > current.at)) {
          best[name].score = score;
          best[name].at = item.at;
        }
      }
    });
    return rankRows(Object.keys(best).map(function (key) { return best[key]; }));
  }

  function currentRanks() {
    var board = boards[currentBoard];
    return board.kind === 'brush' ? buildBrushRanks(board.brushType) : buildMatchRanks(board.length);
  }

  function loadLocal() {
    try {
      var parsed = JSON.parse(localStorage.getItem(SCORE_RECORD_KEY) || '{}');
      scoreRecords.match = Array.isArray(parsed.match) ? parsed.match : [];
      scoreRecords.brush = Array.isArray(parsed.brush) ? parsed.brush : [];
    } catch (err) {
      scoreRecords = { match: [], brush: [] };
    }
    try {
      var avatars = JSON.parse(localStorage.getItem(AVATAR_KEY) || '{}');
      avatarMap = avatars && typeof avatars === 'object' ? avatars : {};
    } catch (err) {
      avatarMap = {};
    }
  }

  function avatarFor(name) {
    var key = cleanName(name);
    return key && avatarMap[key] ? avatarMap[key] : '';
  }

  function avatarHtml(name, sizeClass) {
    var src = avatarFor(name);
    if (src) {
      return '<img class="avatar ' + (sizeClass || '') + '" src="' + escapeHtml(src) + '" alt="" onerror="this.replaceWith(Object.assign(document.createElement(\'span\'),{className:this.className+\' avatar-fallback\',textContent:\'?\'}))">';
    }
    var letter = escapeHtml((cleanName(name) || '?').slice(0, 1));
    return '<span class="avatar avatar-fallback ' + (sizeClass || '') + '">' + letter + '</span>';
  }

  function saveLocal() {
    try {
      localStorage.setItem(SCORE_RECORD_KEY, JSON.stringify(scoreRecords));
    } catch (err) {}
  }

  function gasUrl() {
    try {
      var saved = String(localStorage.getItem(GAS_URL_KEY) || '').trim();
      if (!saved || LEGACY_GAS_URLS.indexOf(saved) !== -1) return DEFAULT_GAS_URL;
      return saved;
    } catch (err) {
      return DEFAULT_GAS_URL;
    }
  }

  function setStatus(text) {
    var el = document.getElementById('rankStatus');
    if (el) el.textContent = text;
  }

  function syncFromGas() {
    var url = gasUrl();
    if (!url) {
      sourceLabel = '本機紀錄';
      setStatus('資料來源：本機紀錄');
      return Promise.resolve(false);
    }
    setStatus('正在同步 Google 試算表…');
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'list' })
    }).then(function (res) {
      return res.json();
    }).then(function (data) {
      if (!data || data.ok === false) throw new Error('sync failed');
      if (Array.isArray(data.roster) && data.roster.length && typeof window.updateDroneRoster === 'function') {
        window.updateDroneRoster(data.roster);
      }
      if (Array.isArray(data.match)) scoreRecords.match = data.match;
      if (Array.isArray(data.brush)) scoreRecords.brush = data.brush;
      if (data.avatars && typeof data.avatars === 'object') {
        Object.keys(data.avatars).forEach(function (name) {
          var key = cleanName(name);
          if (key && data.avatars[name]) avatarMap[key] = data.avatars[name];
        });
        try { localStorage.setItem(AVATAR_KEY, JSON.stringify(avatarMap)); } catch (err) {}
      }
      saveLocal();
      sourceLabel = 'Google 試算表';
      setStatus('資料來源：Google 試算表 · 剛剛更新');
      return true;
    }).catch(function () {
      sourceLabel = '本機紀錄';
      setStatus('試算表同步失敗，改顯示本機紀錄');
      return false;
    });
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

    var first = ranks[0] || null;
    var second = ranks[1] || null;
    var third = ranks[2] || null;
    document.getElementById('podium').innerHTML = podiumCard(second, 2) + podiumCard(first, 1) + podiumCard(third, 3);

    var body = document.getElementById('rankBody');
    if (!ranks.length) {
      body.innerHTML = '<tr><td colspan="5" class="empty">' + (board.kind === 'brush' ? '這個刷分組還沒有可排名的成績。同一人有刷與無刷會分開計算。' : '這個項目還沒有可排名的成績。場次需填寫姓名才會進入排行榜。') + '</td></tr>';
      return;
    }
    body.innerHTML = ranks.map(function (row) {
      var klass = row.rank <= 3 ? ' top-' + row.rank : '';
      return '<tr>'
        + '<td><span class="rank-pill' + klass + '">' + row.rank + '</span></td>'
        + '<td><span class="name-cell">' + avatarHtml(row.name, 'avatar-sm') + '<span>' + escapeHtml(row.name) + '</span></span></td>'
        + '<td class="num">' + row.score + '</td>'
        + '<td class="num">' + (row.plays || 1) + '</td>'
        + '<td class="num">' + formatTime(row.at) + '</td>'
        + '</tr>';
    }).join('');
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
    loadLocal();
    render();
    return syncFromGas().then(function () {
      render();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var params = new URLSearchParams(location.search);
    var board = params.get('board');
    if (board === 'brush') board = 'brush-none';
    if (board && boards[board]) currentBoard = board;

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
