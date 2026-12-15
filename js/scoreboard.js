/* CHSH DRONE TEAM 計分器修復版：全新撰寫。
   安全：老師權杖 sessionStorage、GAS 白名單、姓名跳脫、大頭貼 JPEG/PNG+大小檢查、數字上限。 */
(function () {
  'use strict';
  var S = window.DroneSecurity;
  var DEFAULT_GAS = 'https://script.google.com/macros/s/AKfycbyj4TyGJjRhlu5U1bTZ_vFF86C80HotK8_3IH5C6LHHPNw6J-chC3sHizVHcvJH6Nsw_Q/exec';
  var $ = function (id) { return document.getElementById(id); };
  var state = { mode: 'match', duration: 180, remain: 180, running: false, timer: null,
    blue: 0, red: 0, brush: 0, round: 1, avatars: {} };
  function gasUrl() {
    var v = $('gasUrlInput').value.trim() || localStorage.getItem('chsh-drone-gas-url-v1') || '';
    return S.isValidGasUrl(v) ? v : DEFAULT_GAS;
  }
  function toast(msg) {
    var t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200);
  }
  function fmt(sec) { sec = Math.max(0, sec); return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0'); }
  function render() {
    $('clock').textContent = fmt(state.remain);
    $('clock').classList.toggle('danger', state.remain <= 10 && state.running);
    $('blueScore').textContent = state.blue; $('redScore').textContent = state.red;
    $('brushScore').textContent = state.brush;
    $('statusText').textContent = state.running ? '比賽進行中' :
      (state.remain === 0 ? '時間到' : '第 ' + state.round + ' 回合・準備中');
    $('startBtn').textContent = state.running ? '進行中…' : '▶ 開始';
  }
  function whistle(times) {
    try {
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      for (var i = 0; i < (times || 1); i++) (function (i) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = 2200; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.35);
        o.start(ctx.currentTime + i * 0.35); o.stop(ctx.currentTime + i * 0.35 + 0.25);
      })(i);
    } catch (e) {}
    if (navigator.vibrate) navigator.vibrate(200);
  }
  function stop() { state.running = false; clearInterval(state.timer); render(); }
  function start() {
    if (state.running) return;
    if (state.remain <= 0) resetClock();
    state.running = true; whistle(1); render();
    var end = Date.now() + state.remain * 1000;
    state.timer = setInterval(function () {
      state.remain = Math.max(0, Math.round((end - Date.now()) / 1000)); render();
      if (state.remain <= 0) { stop(); whistle(3); toast('時間到'); }
    }, 200);
  }
  function resetClock() {
    state.remain = state.mode === 'brush' ? 60 : state.mode === 'penalty' ? 10 : state.duration;
  }
  function setMode(mode) {
    stop(); state.mode = mode; resetClock();
    document.querySelectorAll('.mode').forEach(function (b) { b.classList.toggle('is-active', b.dataset.mode === mode); });
    $('matchPanel').classList.toggle('hidden', mode !== 'match');
    $('brushPanel').classList.toggle('hidden', mode !== 'brush');
    $('penaltyPanel').classList.toggle('hidden', mode !== 'penalty');
    render();
  }
  function gas(action, payload) {
    var body = Object.assign({ action: action, token: S.getToken() }, payload || {});
    return fetch(gasUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body) }).then(function (r) { return r.json(); });
  }
  function needToken() {
    if (S.getToken().length >= 12) return true;
    toast('請先輸入老師密碼，才能寫入成績'); $('teacherTokenInput').focus(); return false;
  }
  function applyRoster(data) {
    if (!data || !window.updateDroneRoster(data.roster)) return;
    state.avatars = data.avatars || {};
    $('rosterList').innerHTML = window.DRONE_ROSTER.map(function (n) {
      return '<option value="' + S.escapeHtml(n) + '">'; }).join('');
    $('brushName').innerHTML = window.getDronePlayers().map(function (p) {
      return '<option value="' + S.escapeHtml(p.name) + '">' + S.escapeHtml(p.name) +
        (p.brush ? '（' + S.escapeHtml(p.brush) + '）' : '') + '</option>'; }).join('');
    showAvatar('blue'); showAvatar('red'); renderRecords(data);
    $('syncStatus').textContent = '名單已載入 ' + window.DRONE_ROSTER.length + ' 人';
  }
  function renderRecords(data) {
    var rows = [];
    (data.match || []).slice(0, 20).forEach(function (m) {
      rows.push('<div class="record"><span>場次 ' + S.num(m.round, 99) + '：' +
        S.escapeHtml(m.blueName || '藍邊') + ' ' + S.num(m.blue, 50) + ' - ' + S.num(m.red, 50) + ' ' +
        S.escapeHtml(m.redName || '紅邊') + '</span><span>' + S.escapeHtml(m.note || '') + '</span></div>');
    });
    (data.brush || []).slice(0, 20).forEach(function (b) {
      rows.push('<div class="record"><span>刷分 ' + S.escapeHtml(b.brushType) + '：' +
        S.escapeHtml(b.name) + '</span><b>' + S.num(b.score, 100) + ' 球</b></div>');
    });
    $('records').innerHTML = rows.join('') || '<p class="sub">尚無紀錄</p>';
  }
  function loadRoster() {
    if (!needToken()) return;
    $('syncStatus').textContent = '載入名單中…';
    gas('list').then(function (d) {
      if (!d || d.ok === false || !d.roster) throw new Error((d && d.error) || '密碼不正確或後端未更新');
      applyRoster(d); toast('名單載入完成');
    }).catch(function (e) { $('syncStatus').textContent = '載入失敗'; toast(e.message); });
  }
  function showAvatar(side) {
    var name = $(side + 'Name').value.trim();
    var src = S.safeAvatarUrl(state.avatars[name]);
    if (src) $(side + 'Avatar').src = src;
  }
  function handleAvatar(side, file) {
    if (!file) return;
    if (!/image\/(jpeg|png)/.test(file.type) || file.size > 8 * 1024 * 1024) {
      toast('大頭貼只接受 JPEG／PNG，8MB 以內'); return;
    }
    var img = new Image(), url = URL.createObjectURL(file);
    img.onload = function () {
      var c = document.createElement('canvas'); c.width = c.height = 256;
      var x = c.getContext('2d'), s = Math.min(img.width, img.height);
      x.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 256, 256);
      var dataUrl = c.toDataURL('image/jpeg', 0.85); // 轉 JPEG 去 EXIF
      $(side + 'Avatar').src = dataUrl; URL.revokeObjectURL(url);
      var name = $(side + 'Name').value.trim();
      if (name && window.isRosterName(name) && needToken()) {
        gas('saveAvatar', { name: name, dataUrl: dataUrl }).then(function (d) {
          toast(d && d.ok !== false ? '大頭貼已上傳' : ((d && d.error) || '上傳失敗'));
          if (d && d.avatars) state.avatars = d.avatars;
        }).catch(function () { toast('大頭貼上傳失敗'); });
      } else if (name) toast('姓名不在名單內，只顯示在本機');
    };
    img.src = url;
  }
  function save() {
    if (!needToken()) return;
    var action, payload;
    if (state.mode === 'brush') {
      var name = $('brushName').value;
      if (!name || !window.isRosterName(name)) { toast('請先載入名單並選擇選手'); return; }
      action = 'saveBrush';
      payload = { record: { name: name, score: S.num(state.brush, 100), brushType: $('brushType').value } };
    } else if (state.mode === 'match') {
      action = 'saveMatch';
      payload = { record: { round: state.round, blueName: $('blueName').value.trim(),
        redName: $('redName').value.trim(), blue: S.num(state.blue, 50), red: S.num(state.red, 50),
        length: state.duration, note: '正規賽' } };
    } else { toast('點球模式不寫入排行榜'); return; }
    $('syncStatus').textContent = '儲存中…';
    gas(action, payload).then(function (d) {
      if (!d || d.ok === false) throw new Error((d && d.error) || '儲存失敗');
      applyRoster(d); $('syncStatus').textContent = '成績已儲存'; toast('成績已儲存到試算表');
    }).catch(function (e) { $('syncStatus').textContent = '儲存失敗'; toast(e.message); });
  }
  document.addEventListener('DOMContentLoaded', function () {
    $('gasUrlInput').value = localStorage.getItem('chsh-drone-gas-url-v1') || '';
    document.querySelectorAll('.mode').forEach(function (b) {
      b.addEventListener('click', function () { setMode(b.dataset.mode); }); });
    document.querySelectorAll('.dur').forEach(function (b) {
      b.addEventListener('click', function () {
        state.duration = Number(b.dataset.sec); stop(); resetClock();
        document.querySelectorAll('.dur').forEach(function (x) { x.classList.toggle('is-active', x === b); });
        render();
      }); });
    $('blueGoal').onclick = function () { state.blue = Math.min(50, state.blue + 1); render(); };
    $('redGoal').onclick = function () { state.red = Math.min(50, state.red + 1); render(); };
    $('blueMinus').onclick = function () { state.blue = Math.max(0, state.blue - 1); render(); };
    $('redMinus').onclick = function () { state.red = Math.max(0, state.red - 1); render(); };
    $('brushGoal').onclick = function () { state.brush = Math.min(100, state.brush + 1); render(); };
    $('brushMinus').onclick = function () { state.brush = Math.max(0, state.brush - 1); render(); };
    $('startBtn').onclick = start; $('pauseBtn').onclick = stop;
    $('whistleBtn').onclick = function () { whistle(1); };
    $('nextBtn').onclick = function () {
      stop();
      if (state.mode === 'penalty') $('penaltyBall').value = Math.min(99, Number($('penaltyBall').value || 1) + 1);
      else state.round++;
      resetClock(); render(); toast('下一回合');
    };
    $('resetBtn').onclick = function () {
      stop(); state.blue = state.red = state.brush = 0; state.round = 1; resetClock(); render(); };
    $('saveBtn').onclick = save; $('loadRosterBtn').onclick = loadRoster;
    $('teacherTokenInput').addEventListener('change', function (e) { S.setToken(e.target.value.trim()); });
    $('gasUrlInput').addEventListener('change', function (e) {
      var v = e.target.value.trim();
      if (v && !S.isValidGasUrl(v)) { toast('GAS 網址不合格，未儲存'); e.target.value = ''; return; }
      v ? localStorage.setItem('chsh-drone-gas-url-v1', v) : localStorage.removeItem('chsh-drone-gas-url-v1');
    });
    $('blueName').addEventListener('change', function () { showAvatar('blue'); });
    $('redName').addEventListener('change', function () { showAvatar('red'); });
    $('blueFile').addEventListener('change', function (e) { handleAvatar('blue', e.target.files[0]); });
    $('redFile').addEventListener('change', function (e) { handleAvatar('red', e.target.files[0]); });
    $('brushName').addEventListener('change', function () {
      var t = window.rosterBrushType($('brushName').value); if (t) $('brushType').value = t; });
    $('clearLocalBtn').onclick = function () { S.clearAllLocal(); toast('本機資料已清除'); setTimeout(function(){location.reload();},600); };
    $('fullscreenBtn').onclick = function () {
      var el = document.documentElement;
      if (el.requestFullscreen) el.requestFullscreen();
      if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function(){});
    };
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js?v=35').catch(function(){});
    render();
  });
})();
