/* 2026-12-15 修補：1.5/2/3 分鐘對抗賽（含點球）不輸入姓名與照片；刷分賽保留姓名選單、有刷/無刷與藍邊大頭貼。對抗賽紀錄姓名留空，畫面顯示藍方/紅方，GAS 後端允許空姓名。 */
(function (root) {
  var blueScore = 0;
  var redScore = 0;
  var MATCH_LENGTHS = {
    90: { seconds: 90, label: '1.5分', short: '1.5分', speak: '一分半模式' },
    120: { seconds: 120, label: '2分', short: '2:00', speak: '兩分鐘模式' },
    180: { seconds: 180, label: '3分', short: '3:00', speak: '三分鐘模式' }
  };
  var regulationSeconds = 180;
  var BRUSH_SECONDS = 60;
  var MATCH_SECONDS = 180;
  var remainingSeconds = 180;
  var timerRunning = false;
  var matchStarted = false;
  var mode = 'regulation';
  var PENALTY_SECONDS = 10;
  var penaltyRemaining = 10;
  var penaltyIndex = 0;
  var penaltyShooter = null;
  var penaltyRunning = false;
  var roundNumber = 1;
  var pressedSide = null;
  var rejectSide = null;
  var rejectUntil = 0;
  var timerInterval = null;
  var countdownInterval = null;
  var countdownArmTimer = null;
  var countdownSpeakTimer = null;
  var countdownToken = 0;
  var countdownSec = 5;
  var audioContext = null;
  var chineseVoice = null;
  var englishVoice = null;
  var COUNT_WORDS = {
    10: 'ten', 9: 'nine', 8: 'eight', 7: 'seven', 6: 'six',
    5: 'five', 4: 'four', 3: 'three', 2: 'two', 1: 'one'
  };
  var SCORE_RECORD_KEY = 'chsh-drone-score-records-v1';
  var PLAYER_NAME_KEY = 'chsh-drone-player-names-v1';
  var AVATAR_KEY = 'chsh-drone-avatars-v1';
  var avatarMap = {};
  var GAS_URL_KEY = 'chsh-drone-gas-url-v1';
  var DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbyj4TyGJjRhlu5U1bTZ_vFF86C80HotK8_3IH5C6LHHPNw6J-chC3sHizVHcvJH6Nsw_Q/exec';
  var LEGACY_GAS_URLS = [
    'https://script.google.com/macros/s/AKfycbw4UuF64TfP8u7r73_BVorC3eMmmufKxFsxNkdAsRi267L4i-cw256ic8PrgjRNZKV0Kw/exec'
  ];
  var SCORE_RECORD_LIMIT = 40;
  var scoreRecords = { match: [], brush: [] };
  var gasBusy = false;

  var speakQueueTimer = null;
  var speakChainTimers = [];
  var speakKeepAlive = null;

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

  function nameInput(id) {
    return document.getElementById(id);
  }

  function playerOnRoster(name) {
    return typeof root.isRosterName === 'function' && root.isRosterName(name);
  }

  function playerBrushType(name) {
    return typeof root.rosterBrushType === 'function' ? root.rosterBrushType(name) : '';
  }

  function normalizeBrushType(value) {
    return value === '有刷' || value === '無刷' ? value : '';
  }

  function readSelectedBrushType() {
    var select = nameInput('brushTypeSelect');
    return normalizeBrushType(select && select.value);
  }

  function setSelectedBrushType(value) {
    var select = nameInput('brushTypeSelect');
    if (select) select.value = normalizeBrushType(value);
  }

  function fillBrushNameSelect(force) {
    var select = nameInput('blueNameSelect');
    if (!select) return;
    if (!force && select.getAttribute('data-filled') === '1') return;
    var previous = cleanName(select.value);
    while (select.options.length > 0) select.remove(0);
    var placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '① 選擇選手姓名';
    select.appendChild(placeholder);
    (root.DRONE_PLAYERS || []).forEach(function (player) {
      var option = document.createElement('option');
      option.value = player.name;
      option.textContent = player.name;
      select.appendChild(option);
    });
    select.setAttribute('data-filled', '1');
    if (previous && playerOnRoster(previous)) {
      select.value = previous;
    }
  }

  function readBlueName(fallback) {
    if (mode === 'brush') {
      var select = nameInput('blueNameSelect');
      return cleanName(select && select.value) || fallback;
    }
    return fallback; // 對抗賽不輸入姓名
  }

  function readRedName(fallback) {
    return fallback; // 對抗賽不輸入姓名
  }

  function persistNames() {
    try {
      var saved = {};
      try {
        saved = JSON.parse(localStorage.getItem(PLAYER_NAME_KEY) || '{}') || {};
      } catch (err) {
        saved = {};
      }
      if (mode === 'brush') {
        saved.brush = readBlueName('');
        saved.brushType = readSelectedBrushType();
      } else {
        delete saved.blue;
        delete saved.red;
      }
      localStorage.setItem(PLAYER_NAME_KEY, JSON.stringify(saved));
    } catch (err) {}
    refreshAvatarPreviews();
  }

  function loadAvatars() {
    try {
      var parsed = JSON.parse(localStorage.getItem(AVATAR_KEY) || '{}');
      avatarMap = parsed && typeof parsed === 'object' ? parsed : {};
    } catch (err) {
      avatarMap = {};
    }
  }

  function saveAvatars() {
    try {
      localStorage.setItem(AVATAR_KEY, JSON.stringify(avatarMap));
    } catch (err) {}
  }

  function avatarFor(name) {
    var key = cleanName(name);
    return key && avatarMap[key] ? avatarMap[key] : '';
  }

  function setAvatarPreview(side, src) {
    var pick = document.getElementById(side + 'AvatarPick');
    var img = document.getElementById(side + 'AvatarPreview');
    if (!pick || !img) return;
    if (src) {
      img.src = src;
      pick.classList.add('has-photo');
    } else {
      img.removeAttribute('src');
      pick.classList.remove('has-photo');
    }
  }

  function refreshAvatarPreviews() {
    setAvatarPreview('blue', mode === 'brush' ? avatarFor(readBlueName('')) : '');
    setAvatarPreview('red', '');
  }

  function compressAvatar(file, done) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var size = 160;
        var canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        var ctx = canvas.getContext('2d');
        var scale = Math.max(size / img.width, size / img.height);
        var w = img.width * scale;
        var h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        done(canvas.toDataURL('image/jpeg', 0.74));
      };
      img.onerror = function () {
        done('');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function uploadAvatar(name, dataUrl) {
    if (!gasUrl() || !name || !dataUrl) return;
    gasRequest('saveAvatar', { name: name, dataUrl: dataUrl }).then(function (data) {
      if (data && data.ok && data.url) {
        avatarMap[name] = data.url;
        saveAvatars();
        refreshAvatarPreviews();
      }
    }).catch(function () {});
  }

  function bindAvatarInput(side) {
    var input = document.getElementById(side + 'AvatarInput');
    if (!input) return;
    input.addEventListener('change', function () {
      if (mode !== 'brush' || side !== 'blue') { input.value = ''; return; }
      var file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      var name = side === 'blue' ? readBlueName('') : readRedName('');
      if (!name) {
        root.alert('請先填寫姓名，再儲存大頭貼。');
        return;
      }
      compressAvatar(file, function (dataUrl) {
        if (!dataUrl) {
          root.alert('這張照片讀取失敗，請換一張再試。');
          return;
        }
        avatarMap[name] = dataUrl;
        saveAvatars();
        refreshAvatarPreviews();
        uploadAvatar(name, dataUrl);
      });
    });
  }

  function loadNames() {
    fillBrushNameSelect();
    try {
      var parsed = JSON.parse(localStorage.getItem(PLAYER_NAME_KEY) || '{}');
      var blue = nameInput('blueNameInput');
      var red = nameInput('redNameInput');
      var brush = nameInput('blueNameSelect');
      if (blue) blue.value = '';
      if (red) red.value = '';
      if (brush && playerOnRoster(parsed.brush)) brush.value = cleanName(parsed.brush);
      if (normalizeBrushType(parsed.brushType)) setSelectedBrushType(parsed.brushType);
    } catch (err) {}
  }

  function syncNamePhotoVisibility() {
    var brush = mode === 'brush';
    // 直接設定 inline display，不只靠 CSS class（避免快取/樣式順序讓欄位又出現）
    // 對抗賽 1.5/2/3 分鐘與點球：姓名輸入、刷分姓名選單、有刷無刷選單、照片全部隱藏
    // 刷分賽：保留姓名選單、有刷/無刷、藍邊照片；隱藏藍/紅姓名輸入與紅邊照片
    var hideInMatch = ['blueNameInput', 'redNameInput', 'blueNameSelect', 'brushTypeSelect', 'blueAvatarPick', 'redAvatarPick'];
    var hideInBrush = ['blueNameInput', 'redNameInput', 'redAvatarPick'];
    var showInBrush = ['blueNameSelect', 'brushTypeSelect', 'blueAvatarPick'];
    hideInMatch.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.style.setProperty('display', brush ? '' : 'none', 'important');
    });
    hideInBrush.forEach(function (id) {
      var el = document.getElementById(id);
      if (el && brush) el.style.setProperty('display', 'none', 'important');
    });
    showInBrush.forEach(function (id) {
      var el = document.getElementById(id);
      if (el && brush) el.style.removeProperty('display');
    });
    refreshAvatarPreviews();
  }

  function syncNamePlaceholders() {
    var blue = nameInput('blueNameInput');
    var red = nameInput('redNameInput');
    if (blue) blue.placeholder = mode === 'brush' ? '選手姓名（必填）' : '藍隊姓名（選填）';
    if (red) red.placeholder = '紅隊姓名（選填）';
  }

  function ensureBrushName() {
    fillBrushNameSelect();
    var select = nameInput('blueNameSelect');
    var typeSelect = nameInput('brushTypeSelect');
    var name = readBlueName('');
    var brushType = readSelectedBrushType();
    if (playerOnRoster(name) && brushType) {
      persistNames();
      return true;
    }
    if (!playerOnRoster(name)) {
      root.alert('請先從名單選擇選手姓名。');
      if (select) select.focus();
      return false;
    }
    root.alert('請再選擇這一局是有刷還是無刷。');
    if (typeSelect) typeSelect.focus();
    return false;
  }

  function loadScoreRecords() {
    try {
      var raw = localStorage.getItem(SCORE_RECORD_KEY);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      scoreRecords.match = Array.isArray(parsed.match) ? parsed.match : [];
      scoreRecords.brush = Array.isArray(parsed.brush) ? parsed.brush : [];
    } catch (err) {
      scoreRecords = { match: [], brush: [] };
    }
  }

  function saveScoreRecords() {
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

  function setGasStatus(text, ok) {
    var el = document.getElementById('gasStatusText');
    if (!el) return;
    el.textContent = text;
    el.className = 'text-[10px] font-bold ' + (ok === true ? 'text-emerald-300' : ok === false ? 'text-rose-300' : 'text-slate-300');
  }

  function fillGasUrlInput() {
    var input = document.getElementById('gasUrlInput');
    if (input) input.value = gasUrl();
  }

  function saveGasUrl() {
    var input = document.getElementById('gasUrlInput');
    var url = String(input && input.value || '').trim();
    try {
      if (url) localStorage.setItem(GAS_URL_KEY, url);
      else localStorage.removeItem(GAS_URL_KEY);
    } catch (err) {}
    if (!url) {
      setGasStatus('已恢復預設試算表');
      fillGasUrlInput();
    }
    syncFromGas(true);
  }

  function applyGasData(data) {
    if (!data || data.ok === false) return false;
    if (Array.isArray(data.roster) && data.roster.length && typeof root.updateDroneRoster === 'function') {
      if (root.updateDroneRoster(data.roster)) {
        fillBrushNameSelect(true);
      }
    }
    if (Array.isArray(data.match)) scoreRecords.match = data.match;
    if (Array.isArray(data.brush)) scoreRecords.brush = data.brush;
    if (data.avatars && typeof data.avatars === 'object') {
      Object.keys(data.avatars).forEach(function (name) {
        var key = cleanName(name);
        if (key && data.avatars[name]) avatarMap[key] = data.avatars[name];
      });
      saveAvatars();
      refreshAvatarPreviews();
    }
    saveScoreRecords();
    renderScoreRecords();
    return true;
  }

  function gasRequest(action, payload) {
    var url = gasUrl();
    if (!url) return Promise.resolve(null);
    var body = payload || {};
    body.action = action;
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.json();
    });
  }

  function syncFromGas(showStatus) {
    if (!gasUrl()) {
      if (showStatus) setGasStatus('尚未連線');
      return Promise.resolve(false);
    }
    if (gasBusy) return Promise.resolve(false);
    gasBusy = true;
    if (showStatus) setGasStatus('同步中…');
    return gasRequest('list').then(function (data) {
      var ok = applyGasData(data);
      setGasStatus(ok ? '已連線 Google 試算表' : '同步失敗', ok);
      return ok;
    }).catch(function () {
      setGasStatus('同步失敗，改用本機紀錄', false);
      return false;
    }).then(function (ok) {
      gasBusy = false;
      return ok;
    });
  }

  function pushToGas(kind, entry) {
    if (!gasUrl() || !entry) return;
    var action = kind === 'brush' ? 'saveBrush' : 'saveMatch';
    gasRequest(action, { record: entry }).then(function (data) {
      if (applyGasData(data)) setGasStatus('已寫入 Google 試算表', true);
      else setGasStatus('寫入失敗，已存在本機', false);
    }).catch(function () {
      setGasStatus('寫入失敗，已存在本機', false);
    });
  }

  function formatRecordTime(ts) {
    var d = new Date(ts || Date.now());
    var mm = String(d.getMonth() + 1).padStart(2, '0');
    var dd = String(d.getDate()).padStart(2, '0');
    var hh = String(d.getHours()).padStart(2, '0');
    var mi = String(d.getMinutes()).padStart(2, '0');
    return mm + '/' + dd + ' ' + hh + ':' + mi;
  }

  function pushScoreRecord(kind, entry) {
    if (!scoreRecords[kind]) scoreRecords[kind] = [];
    scoreRecords[kind].unshift(entry);
    if (scoreRecords[kind].length > SCORE_RECORD_LIMIT) {
      scoreRecords[kind] = scoreRecords[kind].slice(0, SCORE_RECORD_LIMIT);
    }
    saveScoreRecords();
    renderScoreRecords();
    pushToGas(kind, entry);
  }

  function matchLengthMeta() {
    return MATCH_LENGTHS[regulationSeconds] || MATCH_LENGTHS[180];
  }

  function matchLengthNote(note) {
    var meta = matchLengthMeta();
    return (note || '正規賽') + ' · ' + meta.label;
  }

  function recordMatchScore(note) {
    persistNames();
    pushScoreRecord('match', {
      id: Date.now() + '-m',
      at: Date.now(),
      round: roundNumber,
      blueName: readBlueName(''),
      redName: readRedName(''),
      blue: blueScore,
      red: redScore,
      length: regulationSeconds,
      note: matchLengthNote(note)
    });
  }

  function recordBrushScore() {
    if (!ensureBrushName()) return;
    var brushName = readBlueName('');
    pushScoreRecord('brush', {
      id: Date.now() + '-b',
      at: Date.now(),
      name: brushName,
      brushType: readSelectedBrushType(),
      score: blueScore
    });
  }

  function renderBrushRecordList(listId, countId, items, emptyText) {
    var list = document.getElementById(listId);
    var count = document.getElementById(countId);
    if (!list) return;
    if (!items.length) {
      list.innerHTML = '<div class="record-empty">' + emptyText + '</div>';
    } else {
      list.innerHTML = items.map(function (item) {
        return '<div class="record-item">'
          + '<div><div class="text-xs font-black text-white">' + escapeHtml(cleanName(item.name) || '未命名') + '</div>'
          + '<div class="text-[11px] text-slate-300 mt-0.5">得分 <span class="text-emerald-300 font-black text-base">' + item.score + '</span></div></div>'
          + '<div class="text-[10px] font-hud text-slate-400 whitespace-nowrap">' + formatRecordTime(item.at) + '</div>'
          + '</div>';
      }).join('');
    }
    if (count) count.textContent = items.length + ' 筆';
  }

  function recordedBrushType(item) {
    return normalizeBrushType(item && item.brushType) || playerBrushType(item && item.name);
  }

  function renderScoreRecords() {
    var matchList = document.getElementById('matchRecordList');
    var matchCount = document.getElementById('matchRecordCount');
    if (!matchList) return;

    if (!scoreRecords.match.length) {
      matchList.innerHTML = '<div class="record-empty">尚無場次紀錄</div>';
    } else {
      matchList.innerHTML = scoreRecords.match.map(function (item) {
        var blueName = escapeHtml(cleanName(item.blueName) || '藍方');
        var redName = escapeHtml(cleanName(item.redName) || '紅方');
        return '<div class="record-item">'
          + '<div><div class="text-xs font-black text-white">第 ' + item.round + ' 場 · ' + escapeHtml(item.note || '正規賽') + '</div>'
          + '<div class="text-[11px] text-slate-300 mt-0.5">' + blueName + ' <span class="text-sky-300 font-black">' + item.blue + '</span> : <span class="text-rose-300 font-black">' + item.red + '</span> ' + redName + '</div></div>'
          + '<div class="text-[10px] font-hud text-slate-400 whitespace-nowrap">' + formatRecordTime(item.at) + '</div>'
          + '</div>';
      }).join('');
    }
    if (matchCount) matchCount.textContent = scoreRecords.match.length + ' 筆';

    var noneItems = [];
    var yesItems = [];
    scoreRecords.brush.forEach(function (item) {
      var type = recordedBrushType(item);
      if (type === '無刷') noneItems.push(item);
      else if (type === '有刷') yesItems.push(item);
    });
    renderBrushRecordList('brushNoneRecordList', 'brushNoneRecordCount', noneItems, '尚無無刷紀錄');
    renderBrushRecordList('brushYesRecordList', 'brushYesRecordCount', yesItems, '尚無有刷紀錄');
  }

  function openRecordModal() {
    fillGasUrlInput();
    renderScoreRecords();
    document.getElementById('recordModal').classList.add('is-open');
    syncFromGas(true);
  }

  function closeRecordModal() {
    document.getElementById('recordModal').classList.remove('is-open');
  }

  function clearScoreRecords(kind) {
    if (kind !== 'match' && kind !== 'brush') return;
    if (!scoreRecords[kind].length) return;
    var msg = kind === 'match'
      ? '確定清除此裝置的場次本機暫存？（不會影響 Google 試算表）'
      : '確定清除此裝置的刷球本機暫存？（不會影響 Google 試算表）';
    if (!root.confirm(msg)) return;
    scoreRecords[kind] = [];
    saveScoreRecords();
    renderScoreRecords();
    setGasStatus('已清除本機暫存（試算表不受影響）');
  }

  function voiceLang(voice) {
    return (voice.lang || '').toLowerCase().replace('_', '-');
  }

  function refreshVoices() {
    if (!root.speechSynthesis) return;
    var voices = root.speechSynthesis.getVoices();
    var chinese = voices.filter(function (voice) {
      return voiceLang(voice).indexOf('zh') === 0;
    });
    chineseVoice = chinese.find(function (voice) {
      return /zh-tw|zh-hant/i.test(voice.lang) || /hanhan|hsiao|yating|台灣|臺灣/i.test(voice.name);
    }) || chinese[0] || null;
    var english = voices.filter(function (voice) {
      return voiceLang(voice).indexOf('en') === 0;
    });
    englishVoice = english.find(function (voice) {
      return voiceLang(voice).indexOf('en-us') === 0;
    }) || english[0] || null;
  }

  function playBeep(freq) {
    try {
      var ctx = getAudioCtx();
      if (!ctx) return;
      var now = ctx.currentTime;
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq || 880, now);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.13);
    } catch (err) {}
  }

  function speakText(text, freq, lang) {
    if (freq) playBeep(freq);
    if (!root.speechSynthesis || !text) return;
    try {
      refreshVoices();
      var english = lang === 'en';
      var utter = new SpeechSynthesisUtterance(text);
      utter.lang = english ? 'en-US' : 'zh-TW';
      utter.rate = english ? 1 : 1.15;
      var voice = english ? englishVoice : chineseVoice;
      if (voice) utter.voice = voice;
      root.speechSynthesis.cancel();
      setTimeout(function () {
        root.speechSynthesis.resume();
        root.speechSynthesis.speak(utter);
      }, 40);
    } catch (err) {}
  }

  function clearSpeakChain() {
    if (speakQueueTimer) {
      clearTimeout(speakQueueTimer);
      speakQueueTimer = null;
    }
    for (var i = 0; i < speakChainTimers.length; i++) clearTimeout(speakChainTimers[i]);
    speakChainTimers = [];
    if (speakKeepAlive) {
      clearInterval(speakKeepAlive);
      speakKeepAlive = null;
    }
  }

  function startSpeakKeepAlive() {
    if (speakKeepAlive) clearInterval(speakKeepAlive);
    speakKeepAlive = setInterval(function () {
      if (!root.speechSynthesis) return;
      if (root.speechSynthesis.speaking || root.speechSynthesis.pending) {
        root.speechSynthesis.resume();
      } else {
        clearInterval(speakKeepAlive);
        speakKeepAlive = null;
      }
    }, 2500);
  }

  function speakSequential(parts, index) {
    if (!parts || index >= parts.length) {
      if (speakKeepAlive) {
        clearInterval(speakKeepAlive);
        speakKeepAlive = null;
      }
      return;
    }
    if (!root.speechSynthesis) return;
    try {
      refreshVoices();
      root.speechSynthesis.cancel();
      var utter = new SpeechSynthesisUtterance(parts[index]);
      utter.lang = 'zh-TW';
      utter.rate = 0.95;
      if (chineseVoice) utter.voice = chineseVoice;
      var done = false;
      var fallbackMs = Math.max(2800, parts[index].length * 420);
      function goNext() {
        if (done) return;
        done = true;
        var t = setTimeout(function () {
          speakSequential(parts, index + 1);
        }, 350);
        speakChainTimers.push(t);
      }
      utter.onend = goNext;
      utter.onerror = goNext;
      speakChainTimers.push(setTimeout(goNext, fallbackMs));
      startSpeakKeepAlive();
      root.speechSynthesis.resume();
      root.speechSynthesis.speak(utter);
    } catch (err) {
      speakSequential(parts, index + 1);
    }
  }

  function speakTimeUpThenLand(extraAfter) {
    // 刷球與正規賽共用同一組分段，避免長句被手機截斷
    var parts = [
      '時間到',
      '降落，降落，降落'
    ];
    if (extraAfter) parts.push(String(extraAfter));
    clearSpeakChain();
    if (root.speechSynthesis) root.speechSynthesis.cancel();
    playBeep(900);
    speakQueueTimer = setTimeout(function () {
      speakQueueTimer = null;
      speakSequential(parts, 0);
    }, 900);
  }

  function getAudioCtx() {
    var Ctx = root.AudioContext || root.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioContext) audioContext = new Ctx();
    if (audioContext.state === 'suspended') audioContext.resume();
    return audioContext;
  }

  function soundWhistle(loud) {
    try {
      var ctx = getAudioCtx();
      if (!ctx) return;
      var now = ctx.currentTime;
      var osc1 = ctx.createOscillator();
      var osc2 = ctx.createOscillator();
      var lfo = ctx.createOscillator();
      var lfoGain = ctx.createGain();
      var masterGain = ctx.createGain();
      osc1.type = 'triangle';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(2940, now);
      osc2.frequency.setValueAtTime(3280, now);
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(38, now);
      lfoGain.gain.setValueAtTime(140, now);
      lfo.connect(lfoGain);
      lfoGain.connect(osc1.frequency);
      lfoGain.connect(osc2.frequency);
      var duration = loud ? 0.95 : 0.42;
      var volume = loud ? 0.35 : 0.18;
      masterGain.gain.setValueAtTime(0.001, now);
      masterGain.gain.linearRampToValueAtTime(volume, now + 0.03);
      masterGain.gain.setValueAtTime(volume, now + duration * 0.72);
      masterGain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc1.connect(masterGain);
      osc2.connect(masterGain);
      masterGain.connect(ctx.destination);
      lfo.start(now);
      osc1.start(now);
      osc2.start(now);
      lfo.stop(now + duration);
      osc1.stop(now + duration);
      osc2.stop(now + duration);
    } catch (err) {}
  }

  function showCountdown(show) {
    var modal = document.getElementById('countdownModal');
    modal.classList.toggle('hidden', !show);
    modal.classList.toggle('flex', show);
  }

  function penaltySide() {
    return penaltyShooter;
  }

  function choosePenaltySide(team) {
    if (mode !== 'penalty' || penaltyRunning || countdownInterval || countdownArmTimer) return;
    if (team !== 'blue' && team !== 'red') return;
    getAudioCtx();
    penaltyShooter = team;
    updateTimerUIState();
    beginPenaltyCountdown();
  }

  function soundGoal(team) {
    try {
      var ctx = getAudioCtx();
      if (!ctx) return;
      var now = ctx.currentTime;
      var base = team === 'brush' ? 700 : (team === 'blue' ? 660 : 740);
      var notes = [base, base * 1.25, base * 1.5];
      for (var i = 0; i < notes.length; i++) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        var t0 = now + i * 0.07;
        osc.type = i === 2 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(notes[i], t0);
        gain.gain.setValueAtTime(0.001, t0);
        gain.gain.linearRampToValueAtTime(0.28, t0 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.3);
      }
    } catch (err) {}
  }

  function soundScoreDown() {
    playBeep(420);
  }

  function applyBodyClasses() {
    var classes = ['theme-stadium', 'w-screen', 'h-screen', 'flex', 'flex-col', 'overflow-hidden'];
    if (mode === 'brush') classes.push('mode-brush');
    if (document.body.classList.contains('score-locked')) classes.push('score-locked');
    document.body.className = classes.join(' ');
  }

  function matchDuration() {
    return mode === 'brush' ? BRUSH_SECONDS : regulationSeconds;
  }

  function syncMatchLengthButtons() {
    var active = 'px-2.5 py-1 rounded-full bg-sky-400 active:scale-95 text-xs text-slate-950 font-black border border-sky-100/70';
    var idle = 'px-2.5 py-1 rounded-full bg-white/10 active:scale-95 text-xs text-slate-100 font-bold border border-white/15';
    var map = { 90: 'len90Btn', 120: 'len120Btn', 180: 'len180Btn' };
    Object.keys(map).forEach(function (key) {
      var btn = document.getElementById(map[key]);
      if (!btn) return;
      btn.className = 'length-btn ' + (Number(key) === regulationSeconds ? active : idle);
    });
  }

  function setMatchLength(seconds) {
    getAudioCtx();
    var meta = MATCH_LENGTHS[seconds];
    if (!meta) return;
    pauseTimer();
    cancelCountdown();
    clearSpeakChain();
    if (root.speechSynthesis) root.speechSynthesis.cancel();
    regulationSeconds = meta.seconds;
    mode = 'regulation';
    MATCH_SECONDS = meta.seconds;
    remainingSeconds = meta.seconds;
    matchStarted = false;
    penaltyRunning = false;
    penaltyShooter = null;
    penaltyIndex = 0;
    roundNumber = 1;
    blueScore = 0;
    redScore = 0;
    document.getElementById('blueScore').textContent = '0';
    document.getElementById('redScore').textContent = '0';
    applyBodyClasses();
    syncOrientGuide();
    syncMatchLengthButtons();
    renderTimerDisplay();
    updateTimerUIState();
    speakText(meta.speak, 820);
    requestForceOrientation();
  }

  function syncOrientGuide() {
    var brush = mode === 'brush';
    syncNamePhotoVisibility();
    syncNamePlaceholders();
    document.getElementById('orientGuideBadge').textContent = '請轉成橫向';
    document.getElementById('orientGuideTitle').textContent = '請將手機轉為橫向螢幕';
    document.getElementById('orientGuideText').textContent = brush
      ? '刷球大賽為單人計分，橫式直式皆可，計時 1 分鐘，點畫面即可得分。'
      : '計分板是左藍右紅。請把手機轉橫，或打開自動旋轉。';
    document.getElementById('orientGuideActionLabel').textContent = '鎖定橫向全螢幕';
    var brushBtn = document.getElementById('brushModeBtn');
    if (brushBtn) {
      brushBtn.textContent = brush ? '退出刷球' : '刷球';
      brushBtn.className = brush
        ? 'px-2.5 py-1 rounded-full bg-emerald-400 active:scale-95 text-xs text-slate-950 font-black border border-emerald-100/70'
        : 'px-2.5 py-1 rounded-full bg-emerald-500/30 active:scale-95 text-xs text-emerald-100 font-bold border border-emerald-300/35';
    }
    var orientBtn = document.getElementById('orientLockBtn');
    if (orientBtn) orientBtn.textContent = '⛶ 橫向';
    var blueLabel = document.getElementById('blueTeamLabel');
    if (blueLabel) {
      blueLabel.innerHTML = brush
        ? '<span class="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]"></span>刷球得分'
        : '<span class="w-2 h-2 rounded-full bg-sky-400 shadow-[0_0_8px_#38bdf8]"></span>藍邊';
    }
    var bluePlus = document.getElementById('bluePlusBtn');
    if (bluePlus) {
      bluePlus.className = brush
        ? 'score-btn flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-400 to-teal-600 active:scale-95 text-white font-black text-xl sm:text-2xl shadow-lg border border-emerald-200/50 flex items-center justify-center gap-1.5'
        : 'score-btn flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-sky-400 to-blue-600 active:scale-95 text-white font-black text-xl sm:text-2xl shadow-lg border border-sky-200/50 flex items-center justify-center gap-1.5';
    }
    var blueMinus = document.getElementById('blueMinusBtn');
    if (blueMinus) {
      blueMinus.className = brush
        ? 'score-btn w-14 sm:w-16 py-3 rounded-2xl bg-black/45 active:scale-95 text-emerald-200 text-xl sm:text-2xl font-black border border-emerald-400/40'
        : 'score-btn w-14 sm:w-16 py-3 rounded-2xl bg-black/45 active:scale-95 text-sky-200 text-xl sm:text-2xl font-black border border-sky-400/40';
    }
    syncMatchLengthButtons();
  }

  function toggleBrushMode() {
    getAudioCtx();
    if (mode === 'brush') {
      exitBrushMode();
      return;
    }
    enterBrushMode();
  }

  function enterBrushMode() {
    pauseTimer();
    cancelCountdown();
    mode = 'brush';
    applyBodyClasses();
    fillBrushNameSelect();
    MATCH_SECONDS = BRUSH_SECONDS;
    remainingSeconds = BRUSH_SECONDS;
    matchStarted = false;
    penaltyRunning = false;
    penaltyShooter = null;
    penaltyIndex = 0;
    blueScore = 0;
    redScore = 0;
    document.getElementById('blueScore').textContent = '0';
    document.getElementById('redScore').textContent = '0';
    applyBodyClasses();
    syncOrientGuide();
    renderTimerDisplay();
    updateTimerUIState();
    speakText('刷球大賽，一分鐘', 880);
    if (screen.orientation && screen.orientation.unlock) {
      try { screen.orientation.unlock(); } catch (err) {}
    }
  }

  function exitBrushMode() {
    pauseTimer();
    cancelCountdown();
    mode = 'regulation';
    MATCH_SECONDS = regulationSeconds;
    remainingSeconds = regulationSeconds;
    matchStarted = false;
    penaltyRunning = false;
    penaltyShooter = null;
    penaltyIndex = 0;
    blueScore = 0;
    redScore = 0;
    document.getElementById('blueScore').textContent = '0';
    document.getElementById('redScore').textContent = '0';
    applyBodyClasses();
    syncOrientGuide();
    renderTimerDisplay();
    updateTimerUIState();
    requestForceOrientation();
  }

  function toggleTimerWithProtocol() {
    getAudioCtx();
    if (countdownInterval || countdownArmTimer) return;
    if (mode === 'penalty') {
      if (!penaltyRunning && penaltyShooter) beginPenaltyCountdown();
      return;
    }
    if (timerRunning) {
      pauseTimer(true);
      return;
    }
    if (mode === 'brush' && !ensureBrushName()) return;
    if (mode === 'brush' && remainingSeconds === 0) {
      blueScore = 0;
      redScore = 0;
      document.getElementById('blueScore').textContent = '0';
      document.getElementById('redScore').textContent = '0';
      matchStarted = false;
      remainingSeconds = BRUSH_SECONDS;
      MATCH_SECONDS = BRUSH_SECONDS;
      renderTimerDisplay();
      updateTimerUIState();
    }
    startCountdown5s();
  }

  function startCountdown5s() {
    var resuming = mode !== 'penalty' && remainingSeconds > 0 && remainingSeconds < MATCH_SECONDS;
    runCountdown5s({
      startWord: mode === 'brush'
        ? (resuming ? '繼續刷球' : '刷球開賽')
        : (resuming ? '繼續比賽' : '開賽'),
      speakWord: resuming ? 'Resume' : 'Start',
      phaseLabel: mode === 'brush'
        ? (resuming ? '刷球繼續' : '刷球準備')
        : (resuming ? '準備繼續' : '準備開賽'),
      hint: '先念 Ready，再從 5 英文報數，結束後鳴哨',
      onDone: beginRunningTimer
    });
  }

  function beginPenaltyCountdown() {
    if (mode !== 'penalty' || penaltyRunning || !penaltyShooter) return;
    var sideName = penaltyShooter === 'blue' ? '藍方點球' : '紅方點球';
    var sideWord = penaltyShooter === 'blue' ? 'Blue' : 'Red';
    runCountdown5s({
      startWord: sideName,
      speakWord: sideWord,
      phaseLabel: '準備點球',
      hint: '先念 Ready，再從 5 英文報數，結束後鳴哨',
      onDone: startPenaltyShot
    });
  }

  function holdAudioOpen(seconds) {
    try {
      var ctx = getAudioCtx();
      if (!ctx) return;
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      gain.gain.value = 0.00001;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + seconds);
    } catch (err) {}
  }

  function runCountdown5s(options) {
    pauseTimer();
    cancelCountdown();
    holdAudioOpen(8);
    countdownSec = 5;
    var numberEl = document.getElementById('countdownNumber');
    numberEl.classList.add('is-phrase');
    numberEl.textContent = 'Ready';
    document.getElementById('countdownPhaseLabel').textContent = options.phaseLabel;
    document.getElementById('countdownHint').textContent = options.hint;
    showCountdown(true);
    speakText('Ready', 750, 'en');
    countdownArmTimer = setTimeout(function () {
      countdownArmTimer = null;
      beginSpokenCountdown(options, numberEl);
    }, 1000);
  }

  function beginSpokenCountdown(options, numberEl) {
    numberEl.classList.remove('is-phrase');
    numberEl.textContent = '5';
    speakText('five', 750, 'en');
    countdownInterval = setInterval(function () {
      countdownSec -= 1;
      if (countdownSec > 0) {
        numberEl.classList.remove('is-phrase');
        numberEl.textContent = String(countdownSec);
        speakText(COUNT_WORDS[countdownSec], 750 + (5 - countdownSec) * 75, 'en');
        return;
      }
      clearInterval(countdownInterval);
      countdownInterval = null;
      numberEl.textContent = options.startWord;
      numberEl.classList.toggle('is-phrase', options.startWord.length > 2);
      finishCountdownWithWhistle(options);
    }, 1000);
  }

  function finishCountdownWithWhistle(options) {
    var token = countdownToken;
    var started = false;
    function beginTogether() {
      if (started || token !== countdownToken) return;
      started = true;
      if (countdownSpeakTimer) {
        clearTimeout(countdownSpeakTimer);
        countdownSpeakTimer = null;
      }
      getAudioCtx();
      soundWhistle(true);
      countdownArmTimer = setTimeout(function () {
        countdownArmTimer = null;
        if (token !== countdownToken) return;
        showCountdown(false);
        options.onDone();
      }, 450);
    }
    var word = options.speakWord || options.startWord;
    try {
      refreshVoices();
      var utter = new SpeechSynthesisUtterance(word);
      utter.lang = 'en-US';
      utter.rate = 1;
      if (englishVoice) utter.voice = englishVoice;
      utter.onstart = beginTogether;
      root.speechSynthesis.cancel();
      setTimeout(function () {
        if (token !== countdownToken || !root.speechSynthesis) return;
        root.speechSynthesis.resume();
        root.speechSynthesis.speak(utter);
      }, 40);
    } catch (err) {}
    countdownSpeakTimer = setTimeout(beginTogether, 900);
  }

  function cancelCountdown() {
    countdownToken += 1;
    var wasCounting = !!(countdownInterval || countdownArmTimer || countdownSpeakTimer);
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
    if (countdownArmTimer) {
      clearTimeout(countdownArmTimer);
      countdownArmTimer = null;
    }
    if (countdownSpeakTimer) {
      clearTimeout(countdownSpeakTimer);
      countdownSpeakTimer = null;
    }
    showCountdown(false);
    if (root.speechSynthesis) root.speechSynthesis.cancel();
    if (wasCounting && mode === 'penalty' && !penaltyRunning) {
      penaltyShooter = null;
      updateTimerUIState();
    }
  }

  function beginRunningTimer() {
    if (remainingSeconds <= 0) remainingSeconds = MATCH_SECONDS;
    matchStarted = true;
    timerRunning = true;
    updateTimerUIState();
    clearInterval(timerInterval);
    timerInterval = setInterval(function () {
      if (remainingSeconds <= 0) return;
      remainingSeconds -= 1;
      renderTimerDisplay();
      if (remainingSeconds === 30) speakText('Thirty', 920, 'en');
      if (remainingSeconds > 0 && remainingSeconds <= 10) {
        speakText(COUNT_WORDS[remainingSeconds], 820 + (10 - remainingSeconds) * 40, 'en');
      }
      if (remainingSeconds === 0) {
        timerRunning = false;
        clearInterval(timerInterval);
        timerInterval = null;
        if (root.speechSynthesis) root.speechSynthesis.cancel();
        soundWhistle(true);
        if (mode === 'brush') {
          recordBrushScore();
          updateTimerUIState();
          speakTimeUpThenLand();
          return;
        }
        recordMatchScore('正規賽');
        enterPenaltyMode(true);
      }
    }, 1000);
  }

  function pauseTimer(withAlert) {
    timerRunning = false;
    clearInterval(timerInterval);
    updateTimerUIState();
    if (withAlert) {
      soundWhistle(false);
      speakText('暫停', 700);
    }
  }

  function renderTimerDisplay() {
    var timerEl = document.getElementById('mainTimer');
    var fillEl = document.getElementById('timerProgressFill');
    if (mode === 'penalty') {
      timerEl.textContent = '00:' + String(penaltyRemaining).padStart(2, '0');
      fillEl.style.width = ((penaltyRemaining / PENALTY_SECONDS) * 100) + '%';
      timerEl.classList.toggle('text-rose-500', penaltyRunning && penaltyRemaining <= 3);
      return;
    }
    var minutes = Math.floor(remainingSeconds / 60);
    var seconds = remainingSeconds % 60;
    timerEl.textContent = String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
    fillEl.style.width = ((remainingSeconds / MATCH_SECONDS) * 100) + '%';
    timerEl.classList.toggle('text-rose-500', remainingSeconds <= 10 && remainingSeconds > 0);
  }

  function jumpToPenalty() {
    if (mode === 'penalty' || mode === 'brush') return;
    getAudioCtx();
    timerRunning = false;
    clearInterval(timerInterval);
    timerInterval = null;
    cancelCountdown();
    soundWhistle(true);
    enterPenaltyMode(false);
  }

  function enterPenaltyMode(fromClock) {
    mode = 'penalty';
    penaltyRunning = false;
    penaltyIndex = 0;
    penaltyShooter = null;
    penaltyRemaining = PENALTY_SECONDS;
    pressedSide = null;
    renderTimerDisplay();
    updateTimerUIState();
    if (fromClock === false) {
      clearSpeakChain();
      speakText('進入點球');
    } else {
      speakTimeUpThenLand('進入點球');
    }
  }

  function startPenaltyShot() {
    if (mode !== 'penalty' || penaltyRunning) return;
    penaltyRunning = true;
    penaltyRemaining = PENALTY_SECONDS;
    renderTimerDisplay();
    updateTimerUIState();
    clearInterval(timerInterval);
    timerInterval = setInterval(function () {
      if (penaltyRemaining <= 0) return;
      penaltyRemaining -= 1;
      renderTimerDisplay();
      if (penaltyRemaining > 0 && penaltyRemaining <= 3) playBeep(820 + (3 - penaltyRemaining) * 40);
      if (penaltyRemaining === 0) finishPenaltyShot();
    }, 1000);
  }

  function finishPenaltyShot() {
    penaltyRunning = false;
    clearInterval(timerInterval);
    timerInterval = null;
    pressedSide = null;
    penaltyShooter = null;
    penaltyIndex += 1;
    penaltyRemaining = PENALTY_SECONDS;
    soundWhistle(false);
    renderTimerDisplay();
    updateTimerUIState();
  }

  function finishPenalty() {
    if (mode !== 'penalty' || penaltyRunning) return;
    recordMatchScore('點球結算');
    mode = 'regulation';
    penaltyRunning = false;
    penaltyIndex = 0;
    penaltyShooter = null;
    penaltyRemaining = PENALTY_SECONDS;
    matchStarted = false;
    remainingSeconds = MATCH_SECONDS;
    roundNumber += 1;
    pressedSide = null;
    clearInterval(timerInterval);
    timerInterval = null;
    renderTimerDisplay();
    updateTimerUIState();
  }

  function updateTimerUIState() {
    var icon = document.getElementById('timerBtnIcon');
    var label = document.getElementById('timerBtnLabel');
    var statusDot = document.getElementById('liveStatusDot');
    var statusText = document.getElementById('liveStatusText');
    var toggleBtn = document.getElementById('timerToggleBtn');
    var penaltyMeta = document.getElementById('penaltyMeta');
    var endPenaltyBtn = document.getElementById('endPenaltyBtn');
    if (mode === 'penalty') {
      var sideName = penaltyShooter === 'blue' ? '藍方' : penaltyShooter === 'red' ? '紅方' : '請選擇';
      icon.textContent = penaltyRunning ? '●' : '▶';
      label.textContent = penaltyRunning ? '點球進行中' : '開始點球';
      statusDot.className = penaltyRunning
        ? 'w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping'
        : 'w-2.5 h-2.5 rounded-full bg-amber-400';
      statusText.textContent = penaltyShooter ? '點球大賽' : '選擇點球方';
      toggleBtn.disabled = penaltyRunning || !penaltyShooter;
      penaltyMeta.textContent = '第 ' + (penaltyIndex + 1) + ' 球 · ' + sideName;
      penaltyMeta.classList.remove('hidden');
      endPenaltyBtn.classList.toggle('hidden', penaltyRunning);
    } else if (timerRunning) {
      icon.textContent = '⏸';
      label.textContent = mode === 'brush' ? '暫停刷球' : '暫停比賽';
      statusDot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping';
      statusText.textContent = mode === 'brush' ? '刷球計時中' : '計時中';
      toggleBtn.disabled = false;
      penaltyMeta.classList.add('hidden');
      endPenaltyBtn.classList.add('hidden');
    } else if (remainingSeconds === 0) {
      icon.textContent = '▶';
      label.textContent = mode === 'brush' ? '再來一局' : '開始比賽';
      statusDot.className = 'w-2.5 h-2.5 rounded-full bg-rose-400';
      statusText.textContent = mode === 'brush' ? '刷球結束' : '時間到';
      toggleBtn.disabled = false;
      penaltyMeta.classList.add('hidden');
      endPenaltyBtn.classList.add('hidden');
    } else {
      icon.textContent = '▶';
      label.textContent = remainingSeconds < MATCH_SECONDS
        ? (mode === 'brush' ? '繼續刷球' : '繼續比賽')
        : (mode === 'brush' ? '開始刷球' : (roundNumber > 1 ? '下一回合' : '開始比賽'));
      statusDot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400';
      statusText.textContent = remainingSeconds < MATCH_SECONDS
        ? '暫停中'
        : (mode === 'brush'
          ? '刷球大賽'
          : (roundNumber > 1
            ? '第 ' + roundNumber + ' 回合 · ' + matchLengthMeta().label
            : matchLengthMeta().label + ' 準備中'));
      toggleBtn.disabled = false;
      penaltyMeta.classList.add('hidden');
      endPenaltyBtn.classList.add('hidden');
    }
    var picking = mode === 'penalty' && !penaltyRunning && !penaltyShooter && !countdownInterval && !countdownArmTimer;
    document.getElementById('penaltyPick').classList.toggle('hidden', !picking);
    document.getElementById('timerToggleBtn').classList.toggle('hidden', picking);
    syncScoreLock();
  }

  function canScore(team) {
    if (mode === 'penalty') return penaltyRunning && penaltySide() === team;
    if (mode === 'brush') return team === 'blue' && matchStarted && timerRunning;
    return matchStarted;
  }

  function sideTemporarilyBlocked() {
    return false;
  }

  function claimScoreSide() {}

  function refreshSideMute() {
    document.getElementById('blueCourt').classList.toggle('side-muted', mode === 'penalty' && penaltyShooter !== 'blue');
    document.getElementById('redCourt').classList.toggle('side-muted', mode === 'penalty' && penaltyShooter !== 'red');
  }

  function hintFor(team) {
    if (mode === 'penalty') {
      if (!penaltyShooter) return '請在中間選擇點球方';
      if (penaltyShooter !== team) return '本局不能點這邊';
      return penaltyRunning ? '點球中，點畫面得分' : '倒數結束後才能得分';
    }
    if (mode === 'brush') {
      if (team !== 'blue') return '';
      if (!matchStarted) return '開始刷球後才能得分';
      if (!timerRunning) return remainingSeconds === 0 ? '時間到，請再來一局' : '暫停中，無法得分';
      return '點畫面或按 +1 得分';
    }
    if (!matchStarted) return '開始比賽後才能得分';
    return team === 'blue' ? '藍方得分，點畫面 +1' : '紅方得分，點畫面 +1';
  }

  function syncScoreLock() {
    var buttons = document.querySelectorAll('.score-btn');
    var anyOpen = false;
    for (var i = 0; i < buttons.length; i++) {
      var open = canScore(buttons[i].getAttribute('data-team'));
      buttons[i].disabled = !open;
      if (open) anyOpen = true;
    }
    document.body.classList.toggle('score-locked', !anyOpen);
    document.getElementById('blueCourt').classList.toggle('court-open', canScore('blue'));
    document.getElementById('redCourt').classList.toggle('court-open', canScore('red'));
    var hints = document.querySelectorAll('.score-hint');
    for (var j = 0; j < hints.length; j++) {
      hints[j].textContent = hintFor(hints[j].getAttribute('data-team'));
    }
    var brushHint = document.getElementById('brushStatusHint');
    if (brushHint) {
      brushHint.textContent = mode === 'brush' ? hintFor('blue') : '';
    }
    refreshSideMute();
  }

  function handleCourtClick(event, team) {
    if (event.target.closest('button') || event.target.closest('input') || event.target.closest('label') || event.target.closest('select')) return;
    if (!canScore(team) || sideTemporarilyBlocked(team)) return;
    createRipple(event, team);
    changeScore(team, 1);
  }

  function createRipple(event, team) {
    var target = document.getElementById(team === 'blue' ? 'blueCourt' : 'redCourt');
    var rect = target.getBoundingClientRect();
    var ripple = document.createElement('span');
    var size = Math.max(rect.width, rect.height) * 0.6;
    ripple.style.width = ripple.style.height = size + 'px';
    ripple.style.left = (event.clientX - rect.left - size / 2) + 'px';
    ripple.style.top = (event.clientY - rect.top - size / 2) + 'px';
    ripple.className = 'ripple-effect ' + (team === 'blue' ? 'bg-sky-300/35' : 'bg-rose-300/35');
    target.appendChild(ripple);
    setTimeout(function () { ripple.remove(); }, 550);
  }

  function changeScore(team, delta) {
    if (!canScore(team) || sideTemporarilyBlocked(team)) return;
    if (mode === 'brush') team = 'blue';
    var current = team === 'blue' ? blueScore : redScore;
    var next = Math.max(0, current + delta);
    if (next === current) return;
    if (delta > 0) soundGoal(mode === 'brush' ? 'brush' : team);
    else soundScoreDown();
    if (navigator.vibrate) navigator.vibrate(delta > 0 ? 35 : 18);
    if (team === 'blue') blueScore = next;
    else redScore = next;
    var el = document.getElementById(team === 'blue' ? 'blueScore' : 'redScore');
    el.textContent = String(next);
    el.classList.remove('score-pop');
    void el.offsetWidth;
    el.classList.add('score-pop');
  }

  function resetMatch() {
    var keepBrush = mode === 'brush';
    penaltyRunning = false;
    penaltyIndex = 0;
    penaltyShooter = null;
    penaltyRemaining = PENALTY_SECONDS;
    roundNumber = 1;
    pressedSide = null;
    rejectSide = null;
    pauseTimer();
    cancelCountdown();
    mode = keepBrush ? 'brush' : 'regulation';
    MATCH_SECONDS = matchDuration();
    blueScore = 0;
    redScore = 0;
    matchStarted = false;
    remainingSeconds = MATCH_SECONDS;
    document.getElementById('blueScore').textContent = '0';
    document.getElementById('redScore').textContent = '0';
    applyBodyClasses();
    syncOrientGuide();
    renderTimerDisplay();
    updateTimerUIState();
  }

  function requestForceOrientation() {
    var docEl = document.documentElement;
    var request = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
    var pending = request ? request.call(docEl) : Promise.resolve();
    if (mode === 'brush') {
      Promise.resolve(pending).then(function () {
        if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
      }).catch(function () {});
      return;
    }
    Promise.resolve(pending).then(function () {
      if (screen.orientation && screen.orientation.lock) return screen.orientation.lock('landscape');
    }).catch(function () {});
  }

  function requestForceLandscape() {
    requestForceOrientation();
  }

  // 匯出給 HTML onclick 事件使用
  root.requestForceOrientation = requestForceOrientation;
  root.requestForceLandscape = requestForceLandscape;
  root.claimScoreSide = claimScoreSide;
  root.handleCourtClick = handleCourtClick;
  root.changeScore = changeScore;
  root.choosePenaltySide = choosePenaltySide;
  root.toggleTimerWithProtocol = toggleTimerWithProtocol;
  root.finishPenalty = finishPenalty;
  root.soundWhistle = soundWhistle;
  root.setMatchLength = setMatchLength;
  root.toggleBrushMode = toggleBrushMode;
  root.jumpToPenalty = jumpToPenalty;
  root.openRecordModal = openRecordModal;
  root.closeRecordModal = closeRecordModal;
  root.resetMatch = resetMatch;
  root.saveGasUrl = saveGasUrl;
  root.syncFromGas = syncFromGas;
  root.clearScoreRecords = clearScoreRecords;
  root.cancelCountdown = cancelCountdown;

  if (root.speechSynthesis) {
    refreshVoices();
    root.speechSynthesis.onvoiceschanged = refreshVoices;
  }

  root.addEventListener('keydown', function (event) {
    if (event.target && (event.target.tagName === 'INPUT' || event.target.tagName === 'SELECT')) return;
    if (event.code === 'Space') {
      event.preventDefault();
      toggleTimerWithProtocol();
    }
  });

  function init() {
    loadScoreRecords();
    loadNames();
    loadAvatars();
    refreshAvatarPreviews();
    bindAvatarInput('blue');
    bindAvatarInput('red');
    fillGasUrlInput();
    syncFromGas(false);
    ['blueNameInput', 'redNameInput', 'blueNameSelect', 'brushTypeSelect'].forEach(function (id) {
      var input = nameInput(id);
      if (!input) return;
      input.addEventListener('input', persistNames);
      input.addEventListener('change', persistNames);
      input.addEventListener('blur', persistNames);
    });
    renderScoreRecords();
    syncOrientGuide();
    renderTimerDisplay();
    updateTimerUIState();

    if ('serviceWorker' in navigator) {
      root.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js?v=41').then(function (reg) {
          if (reg && reg.update) reg.update();
        }).catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
