/* 2026-12-15 功能面板移到下方避瀏海＋語音整合面板＋橫直式整理（完整顯示不切邊）＋快取修補。語音 A+C+E＋隨機預錄語音包：每次開啟隨機選男聲/女聲/卡通/活潑小孩/機器人/低沉男聲之一（原創聲音，不仿特定角色）；全中文播報、進球報比分/結束報勝負/剩1分鐘/點球播報、語速/播報音量/哨音滑桿。含前版：對抗賽不輸入姓名照片，刷分保留。 */
(function (root) {
  var blueScore = 0;
  var redScore = 0;
  var MATCH_LENGTHS = {
    90: { seconds: 90, label: '1.5分', short: '1.5分', clip: 'mode90' },
    120: { seconds: 120, label: '2分', short: '2:00', clip: 'mode120' },
    180: { seconds: 180, label: '3分', short: '3:00', clip: 'mode180' }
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
  var COUNT_WORDS = {
    10: '十', 9: '九', 8: '八', 7: '七', 6: '六',
    5: '五', 4: '四', 3: '三', 2: '二', 1: '一'
  };
  var VOICE_SETTINGS_KEY = 'chsh-drone-voice-settings-v1';
  var voiceSettings = { rate: 1, voiceVolume: 1, whistleVolume: 1, whistleLength: 1 };
  function loadVoiceSettings() {
    try {
      var raw = JSON.parse(root.localStorage.getItem(VOICE_SETTINGS_KEY) || '{}');
      ['rate','voiceVolume','whistleVolume','whistleLength'].forEach(function(k){
        var v = Number(raw[k]); if (isFinite(v) && v > 0) voiceSettings[k] = v;
      });
      voiceSettings.voiceVolume = clampVoiceVolume(voiceSettings.voiceVolume);
    } catch(e) {}
  }
  /* 播報音量限制在 0.1～1.5；壞值一律回到預設 1 */
  function clampVoiceVolume(v) {
    var n = Number(v);
    if (!isFinite(n)) return 1;
    return Math.min(1.5, Math.max(0.1, n));
  }
  function saveVoiceSettings() {
    try { root.localStorage.setItem(VOICE_SETTINGS_KEY, JSON.stringify(voiceSettings)); } catch(e) {}
  }
  loadVoiceSettings();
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

  /* 隨機預錄語音包：每種聲音一個 MP3 sprite，片段時間表在 VOICE_MANIFEST。
     已統一為女聲；比分用數字片段組合。載入失敗才退回裝置 TTS。 */
  var VOICE_PACKS = [
    { id: 'male', label: '男聲', file: 'assets/voice/male.mp3' },
    { id: 'female', label: '女聲', file: 'assets/voice/female.mp3' },
    { id: 'cartoon', label: '卡通聲', file: 'assets/voice/cartoon.mp3' },
    { id: 'kid', label: '活潑小孩聲', file: 'assets/voice/kid.mp3' },
    { id: 'robot', label: '機器人聲', file: 'assets/voice/robot.mp3' },
    { id: 'deep', label: '低沉男聲', file: 'assets/voice/deep.mp3' }
  ];
  var VOICE_MANIFEST = {"male":{"mode90":[0.0,1.355],"mode120":[1.355,1.404],"mode180":[2.759,1.504],"brushMode":[4.262,2.187],"ready":[6.45,0.481],"start":[6.931,0.726],"continue":[7.657,0.65],"blue":[8.307,0.8],"red":[9.107,0.666],"pause":[9.773,0.692],"remain60":[10.465,1.481],"remain30":[11.946,1.402],"timeUp":[13.348,0.99],"land":[14.338,2.263],"enterPenalty":[16.602,1.579],"penaltyFinal":[18.18,1.273],"blueGoal":[19.454,1.517],"redGoal":[20.97,1.281],"blueDeduct":[22.252,1.415],"redDeduct":[23.666,1.449],"goal":[25.116,0.925],"deduct":[26.041,0.634],"current":[26.676,0.699],"currentBlue":[27.374,1.45],"ratio":[28.825,0.446],"ball":[29.27,0.576],"brushEnd":[29.847,2.079],"blueWin":[31.925,1.098],"redWin":[33.024,1.099],"tie":[34.122,0.567],"penaltyBallEnd":[34.689,1.207],"ordinal":[35.896,0.466],"test":[36.363,1.341],"scoreRatio":[37.704,0.539],"n0":[38.242,0.554],"n1":[38.797,0.214],"n2":[39.011,0.313],"n3":[39.324,0.517],"n4":[39.841,0.436],"n5":[40.277,0.501],"n6":[40.778,0.336],"n7":[41.114,0.407],"n8":[41.521,0.478],"n9":[41.999,0.559],"n10":[42.558,0.533],"n20":[43.091,1.366],"n30":[44.457,0.814],"n40":[45.271,0.721],"n50":[45.992,0.722],"n60":[46.713,0.816],"n70":[47.53,0.715],"n80":[48.245,0.736],"n90":[48.981,0.898],"n100":[49.879,0.633]},"female":{"mode90":[0.0,1.47],"mode120":[1.47,1.281],"mode180":[2.751,1.864],"brushMode":[4.614,2.269],"ready":[6.883,0.434],"start":[7.317,0.736],"continue":[8.054,0.651],"blue":[8.705,0.867],"red":[9.572,0.754],"pause":[10.326,0.805],"remain60":[11.131,1.627],"remain30":[12.758,1.509],"timeUp":[14.267,1.229],"land":[15.495,2.353],"enterPenalty":[17.849,1.618],"penaltyFinal":[19.466,1.367],"blueGoal":[20.834,1.434],"redGoal":[22.267,1.46],"blueDeduct":[23.727,1.3],"redDeduct":[25.027,1.253],"goal":[26.28,0.847],"deduct":[27.128,0.664],"current":[27.791,0.806],"currentBlue":[28.597,1.706],"ratio":[30.304,0.403],"ball":[30.707,0.658],"brushEnd":[31.365,2.199],"blueWin":[33.564,1.3],"redWin":[34.864,1.323],"tie":[36.187,1.065],"penaltyBallEnd":[37.252,1.027],"ordinal":[38.278,0.67],"test":[38.949,1.5],"scoreRatio":[40.448,0.705],"n0":[41.153,0.613],"n1":[41.766,0.373],"n2":[42.139,0.249],"n3":[42.388,0.615],"n4":[43.002,0.471],"n5":[43.473,0.438],"n6":[43.911,0.341],"n7":[44.252,0.504],"n8":[44.756,0.361],"n9":[45.117,0.46],"n10":[45.577,0.627],"n20":[46.205,0.722],"n30":[46.926,0.897],"n40":[47.823,0.875],"n50":[48.698,0.692],"n60":[49.39,0.823],"n70":[50.213,0.767],"n80":[50.98,0.659],"n90":[51.639,0.86],"n100":[52.499,0.535]},"cartoon":{"mode90":[0.0,1.281],"mode120":[1.281,1.62],"mode180":[2.9,1.443],"brushMode":[4.343,2.388],"ready":[6.732,0.744],"start":[7.475,0.739],"continue":[8.215,0.566],"blue":[8.781,0.828],"red":[9.609,0.767],"pause":[10.376,0.754],"remain60":[11.13,1.592],"remain30":[12.721,1.63],"timeUp":[14.351,1.025],"land":[15.376,2.352],"enterPenalty":[17.728,1.47],"penaltyFinal":[19.199,1.341],"blueGoal":[20.54,1.556],"redGoal":[22.096,1.446],"blueDeduct":[23.543,1.491],"redDeduct":[25.033,1.388],"goal":[26.421,0.81],"deduct":[27.231,0.791],"current":[28.022,0.867],"currentBlue":[28.889,1.663],"ratio":[30.553,0.437],"ball":[30.99,0.554],"brushEnd":[31.544,2.503],"blueWin":[34.047,1.231],"redWin":[35.278,1.172],"tie":[36.45,0.721],"penaltyBallEnd":[37.171,1.296],"ordinal":[38.467,0.666],"test":[39.133,1.406],"scoreRatio":[40.539,0.722],"n0":[41.261,0.563],"n1":[41.824,0.563],"n2":[42.387,0.45],"n3":[42.837,0.492],"n4":[43.329,0.483],"n5":[43.812,0.429],"n6":[44.241,0.424],"n7":[44.665,0.638],"n8":[45.303,0.523],"n9":[45.827,0.493],"n10":[46.32,0.584],"n20":[46.904,0.701],"n30":[47.605,0.864],"n40":[48.469,0.685],"n50":[49.154,0.728],"n60":[49.882,0.84],"n70":[50.721,0.774],"n80":[51.495,0.673],"n90":[52.168,0.809],"n100":[52.978,0.665]},"kid":{"mode90":[0.0,1.296],"mode120":[1.296,1.64],"mode180":[2.935,1.837],"brushMode":[4.772,2.336],"ready":[7.109,0.565],"start":[7.674,0.768],"continue":[8.442,0.754],"blue":[9.196,0.79],"red":[9.986,0.732],"pause":[10.718,0.739],"remain60":[11.457,1.32],"remain30":[12.777,1.575],"timeUp":[14.352,1.016],"land":[15.368,2.564],"enterPenalty":[17.932,1.529],"penaltyFinal":[19.462,1.298],"blueGoal":[20.759,1.621],"redGoal":[22.381,1.393],"blueDeduct":[23.774,1.332],"redDeduct":[25.106,1.493],"goal":[26.599,0.81],"deduct":[27.409,0.918],"current":[28.327,0.778],"currentBlue":[29.105,1.422],"ratio":[30.528,0.413],"ball":[30.941,0.578],"brushEnd":[31.519,2.05],"blueWin":[33.568,1.409],"redWin":[34.977,1.207],"tie":[36.184,0.939],"penaltyBallEnd":[37.123,1.603],"ordinal":[38.726,0.326],"test":[39.052,1.288],"scoreRatio":[40.341,0.651],"n0":[40.992,0.561],"n1":[41.553,0.3],"n2":[41.853,0.321],"n3":[42.174,0.484],"n4":[42.658,0.405],"n5":[43.063,0.475],"n6":[43.538,0.433],"n7":[43.97,0.45],"n8":[44.42,0.308],"n9":[44.728,0.547],"n10":[45.276,0.546],"n20":[45.821,0.681],"n30":[46.502,0.794],"n40":[47.296,0.883],"n50":[48.179,0.623],"n60":[48.802,0.893],"n70":[49.695,0.927],"n80":[50.622,0.729],"n90":[51.351,0.929],"n100":[52.28,0.647]},"robot":{"mode90":[0.0,1.525],"mode120":[1.525,1.433],"mode180":[2.958,1.419],"brushMode":[4.377,2.325],"ready":[6.702,0.614],"start":[7.316,0.713],"continue":[8.029,0.672],"blue":[8.701,0.797],"red":[9.499,0.685],"pause":[10.184,0.783],"remain60":[10.967,1.372],"remain30":[12.34,1.481],"timeUp":[13.821,0.933],"land":[14.754,2.497],"enterPenalty":[17.251,1.289],"penaltyFinal":[18.539,1.22],"blueGoal":[19.759,1.594],"redGoal":[21.353,1.263],"blueDeduct":[22.615,1.46],"redDeduct":[24.076,1.225],"goal":[25.301,0.786],"deduct":[26.087,0.663],"current":[26.749,0.738],"currentBlue":[27.488,1.551],"ratio":[29.039,0.464],"ball":[29.504,0.536],"brushEnd":[30.039,2.314],"blueWin":[32.354,1.321],"redWin":[33.675,1.3],"tie":[34.976,0.94],"penaltyBallEnd":[35.916,1.185],"ordinal":[37.101,0.284],"test":[37.384,1.338],"scoreRatio":[38.722,0.75],"n0":[39.471,0.503],"n1":[39.975,0.279],"n2":[40.254,0.301],"n3":[40.555,0.524],"n4":[41.079,0.39],"n5":[41.469,0.454],"n6":[41.923,0.381],"n7":[42.304,0.398],"n8":[42.702,0.346],"n9":[43.048,0.493],"n10":[43.541,0.518],"n20":[44.059,0.652],"n30":[44.711,0.779],"n40":[45.49,0.822],"n50":[46.311,0.735],"n60":[47.047,0.826],"n70":[47.872,0.771],"n80":[48.644,0.782],"n90":[49.425,0.736],"n100":[50.161,0.717]},"deep":{"mode90":[0.0,1.338],"mode120":[1.338,1.523],"mode180":[2.861,1.54],"brushMode":[4.402,2.278],"ready":[6.679,0.505],"start":[7.184,0.758],"continue":[7.941,0.555],"blue":[8.497,0.771],"red":[9.268,0.66],"pause":[9.928,0.674],"remain60":[10.601,1.234],"remain30":[11.835,1.23],"timeUp":[13.066,1.008],"land":[14.073,2.171],"enterPenalty":[16.245,1.283],"penaltyFinal":[17.528,1.209],"blueGoal":[18.736,1.487],"redGoal":[20.223,1.363],"blueDeduct":[21.586,1.41],"redDeduct":[22.996,1.141],"goal":[24.137,0.681],"deduct":[24.818,0.675],"current":[25.493,0.803],"currentBlue":[26.297,1.518],"ratio":[27.815,0.327],"ball":[28.142,0.604],"brushEnd":[28.746,2.083],"blueWin":[30.829,1.197],"redWin":[32.025,1.176],"tie":[33.202,0.557],"penaltyBallEnd":[33.758,1.108],"ordinal":[34.867,0.345],"test":[35.211,1.051],"scoreRatio":[36.262,0.657],"n0":[36.919,0.449],"n1":[37.367,0.282],"n2":[37.649,0.37],"n3":[38.019,0.471],"n4":[38.49,0.439],"n5":[38.929,0.435],"n6":[39.364,0.358],"n7":[39.722,0.425],"n8":[40.147,0.337],"n9":[40.484,0.504],"n10":[40.987,0.598],"n20":[41.585,0.666],"n30":[42.251,0.743],"n40":[42.994,0.672],"n50":[43.666,0.701],"n60":[44.366,0.694],"n70":[45.06,0.784],"n80":[45.844,0.735],"n90":[46.579,0.721],"n100":[47.3,0.536]}};
  /* 統一使用同一種清楚的中文播報聲（女聲），不再隨機、也不提供換聲音按鈕 */
  var selectedVoicePack = VOICE_PACKS.filter(function (x) { return x.id === 'female'; })[0] || VOICE_PACKS[0];
  var voiceRawCache = {};      // pack.id -> 原始 ArrayBuffer（保留原檔，解碼時一律用複本）
  var voiceRawPromises = {};   // pack.id -> 下載中的 Promise
  var voiceDecodedCache = {};  // pack.id -> 已解碼 AudioBuffer
  var voiceDecodePromises = {};
  var voiceBuffer = null;      // 目前語音包已解碼的 AudioBuffer
  var voiceSources = [];
  var voicePlayToken = 0;
  var htmlVoiceEl = null;
  var htmlVoiceTimers = [];
  var audioGestureSeen = false;

  /* 先把 MP3 原始資料抓下來快取；與 AudioContext 狀態無關，頁面載入就能做 */
  function fetchVoiceRaw(pack) {
    if (voiceRawCache[pack.id]) return Promise.resolve(voiceRawCache[pack.id]);
    if (voiceRawPromises[pack.id]) return voiceRawPromises[pack.id];
    voiceRawPromises[pack.id] = fetch(pack.file).then(function (r) {
      if (!r.ok) throw new Error('voice fetch ' + r.status);
      return r.arrayBuffer();
    }).then(function (buf) {
      voiceRawCache[pack.id] = buf;
      delete voiceRawPromises[pack.id];
      return buf;
    }).catch(function () {
      delete voiceRawPromises[pack.id];
      return null;
    });
    return voiceRawPromises[pack.id];
  }

  /* decodeAudioData 會把傳入的 ArrayBuffer 轉走（detach），所以每次都解碼一份複本；
     同時相容 callback 與 Promise 兩種寫法，只結算一次，並加上逾時避免卡住。 */
  function decodeVoiceData(ctx, raw) {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = setTimeout(function () { finish(null); }, 3000);
      function finish(v) { if (settled) return; settled = true; clearTimeout(timer); resolve(v || null); }
      try {
        var copy = raw.slice(0);
        var ret = ctx.decodeAudioData(copy, function (d) { finish(d); }, function () { finish(null); });
        if (ret && typeof ret.then === 'function') ret.then(function (d) { finish(d); }, function () { finish(null); });
      } catch (e) { finish(null); }
    });
  }

  function decodeVoicePack(pack) {
    if (voiceDecodedCache[pack.id]) return Promise.resolve(voiceDecodedCache[pack.id]);
    if (voiceDecodePromises[pack.id]) return voiceDecodePromises[pack.id];
    var ctx = audioContext;
    // iOS Safari 在 AudioContext 尚未解鎖（suspended）時解碼可能一直不回來，等解鎖後再解碼
    if (!ctx || ctx.state !== 'running') return fetchVoiceRaw(pack).then(function () { return null; });
    voiceDecodePromises[pack.id] = fetchVoiceRaw(pack).then(function (raw) {
      if (!raw) return null;
      if (ctx.state !== 'running') return null;
      return decodeVoiceData(ctx, raw);
    }).then(function (decoded) {
      delete voiceDecodePromises[pack.id];
      if (decoded) {
        voiceDecodedCache[pack.id] = decoded;
        if (pack === selectedVoicePack) voiceBuffer = decoded;
      }
      return decoded || null;
    }).catch(function () { delete voiceDecodePromises[pack.id]; return null; });
    return voiceDecodePromises[pack.id];
  }

  function loadVoicePack() {
    var pack = selectedVoicePack;
    if (voiceDecodedCache[pack.id]) { voiceBuffer = voiceDecodedCache[pack.id]; return Promise.resolve(voiceBuffer); }
    fetchVoiceRaw(pack);
    return decodeVoicePack(pack);
  }

  /* 直接用網址播放時，若伺服器不支援 Range（GitHub Pages 實測回 200），
     <audio> 無法跳到片段位置（seekable 為 0），所以改用已下載的資料做成 Blob 網址。 */
  var voiceBlobUrls = {};
  function voiceBlobUrl(pack) {
    var raw = voiceRawCache[pack.id];
    if (!raw) return null;
    if (!voiceBlobUrls[pack.id]) {
      try { voiceBlobUrls[pack.id] = URL.createObjectURL(new Blob([raw], { type: 'audio/mpeg' })); } catch (e) { return null; }
    }
    return voiceBlobUrls[pack.id];
  }
  function setHtmlVoiceSrc(el, pack) {
    var url = voiceBlobUrl(pack) || pack.file;
    if (el.__pack === pack.id && el.__src === url) return;
    el.__pack = pack.id;
    el.__src = url;
    el.src = url;
    try { el.load(); } catch (e) {}
  }
  function getHtmlVoiceEl() {
    if (htmlVoiceEl) return htmlVoiceEl;
    try {
      htmlVoiceEl = new Audio();
      htmlVoiceEl.preload = 'auto';
      htmlVoiceEl.setAttribute('playsinline', '');
    } catch (e) { htmlVoiceEl = null; }
    return htmlVoiceEl;
  }

  /* 在使用者點擊當下先「靜音播一下」<audio>，之後非點擊時機（倒數每秒）也能用 <audio> 播放 */
  function primeHtmlVoice() {
    var el = getHtmlVoiceEl();
    if (!el || el.__primed) return;
    try {
      if (!el.getAttribute('src')) setHtmlVoiceSrc(el, selectedVoicePack);
      el.muted = true;
      var p = el.play();
      var done = function () {
        el.__primed = true;
        // 若正式播報已接手（muted 已關），不要把它暫停
        if (!el.muted) return;
        try { el.pause(); } catch (e) {}
        el.muted = false;
      };
      if (p && p.then) p.then(done, function () { el.muted = false; }); else done();
    } catch (e) { try { el.muted = false; } catch (e2) {} }
  }

  function stopHtmlVoice() {
    htmlVoiceTimers.forEach(function (t) { clearTimeout(t); });
    htmlVoiceTimers = [];
    if (htmlVoiceEl) { try { htmlVoiceEl.pause(); } catch (e) {} }
  }

  function stopVoiceClips() {
    voicePlayToken += 1;
    voiceSources.forEach(function (src) { try { src.stop(); } catch (e) {} });
    voiceSources = [];
    stopHtmlVoice();
    if (root.speechSynthesis) root.speechSynthesis.cancel();
  }

  function playDecodedSeq(buffer, segs, opts, token) {
    try {
      var ctx = audioContext;
      if (!ctx || ctx.state !== 'running') return false;
      var rate = (opts.rateFactor || 1.05) * voiceSettings.rate;
      var when = ctx.currentTime + 0.03;
      var sources = [];
      segs.forEach(function (seg, i) {
        var src = ctx.createBufferSource();
        src.buffer = buffer;
        src.playbackRate.value = rate;
        var gain = ctx.createGain();
        gain.gain.value = clampVoiceVolume(voiceSettings.voiceVolume);
        src.connect(gain); gain.connect(ctx.destination);
        src.start(when, seg[0], seg[1]);
        sources.push(src);
        when += seg[1] / rate + ((opts.gapMs == null ? 60 : opts.gapMs) / 1000);
        if (i === segs.length - 1) {
          src.onended = function () {
            if (token === voicePlayToken && opts.onDone) opts.onDone();
          };
        }
      });
      voiceSources = sources;
      if (opts.onStart) opts.onStart();
      return true;
    } catch (e) {
      return false;
    }
  }

  /* 備援：Web Audio 不可用或尚未解碼時，用 <audio> 依片段時間表播放預錄中文語音 */
  function playHtmlVoiceSeq(pack, segs, opts, token, allowTts) {
    var el = getHtmlVoiceEl();
    function giveUp() {
      if (token !== voicePlayToken) return;
      if (allowTts && opts.fallbackText) speakDeviceText(opts.fallbackText, opts.rateFactor);
      if (opts.onStart) opts.onStart();
      if (opts.onDone) htmlVoiceTimers.push(setTimeout(opts.onDone, 600));
    }
    if (!el) { giveUp(); return; }
    if (!voiceRawCache[pack.id]) {
      fetchVoiceRaw(pack).then(function () {
        if (token !== voicePlayToken) return;
        if (!voiceRawCache[pack.id]) { giveUp(); return; }
        playHtmlVoiceSeq(pack, segs, opts, token, allowTts);
      });
      return;
    }
    setHtmlVoiceSrc(el, pack);
    el.muted = false;
    var rate = (opts.rateFactor || 1.05) * voiceSettings.rate;
    if (!isFinite(rate) || rate <= 0) rate = 1;
    try { el.playbackRate = rate; } catch (e) {}
    try { el.volume = Math.min(1, clampVoiceVolume(voiceSettings.voiceVolume)); } catch (e) {}
    var gap = opts.gapMs == null ? 60 : opts.gapMs;
    var index = 0;
    var started = false;
    function playNext() {
      if (token !== voicePlayToken) return;
      if (index >= segs.length) { if (opts.onDone) opts.onDone(); return; }
      var seg = segs[index++];
      var begin = function () {
        if (token !== voicePlayToken) return;
        try { el.currentTime = seg[0]; } catch (e) {}
        var p;
        try { p = el.play(); } catch (e) { giveUp(); return; }
        var ok = function () {
          if (token !== voicePlayToken) { try { el.pause(); } catch (e) {} return; }
          if (!started) { started = true; if (opts.onStart) opts.onStart(); }
          htmlVoiceTimers.push(setTimeout(function () {
            if (token !== voicePlayToken) return;
            try { el.pause(); } catch (e) {}
            htmlVoiceTimers.push(setTimeout(playNext, gap));
          }, Math.max(80, seg[1] / rate * 1000)));
        };
        if (p && p.then) p.then(ok, function () { if (!started) giveUp(); }); else ok();
      };
      if (el.readyState >= 1) { begin(); return; }
      var onMeta = function () { el.removeEventListener('loadedmetadata', onMeta); begin(); };
      el.addEventListener('loadedmetadata', onMeta);
      htmlVoiceTimers.push(setTimeout(function () {
        if (!started && token === voicePlayToken && el.readyState < 1) {
          el.removeEventListener('loadedmetadata', onMeta);
          giveUp();
        }
      }, 2500));
    }
    playNext();
  }

  function numberParts(n) {
    n = Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
    if (n <= 10 || n === 100) return ['n' + n];
    var tens = Math.floor(n / 10) * 10, ones = n % 10;
    if (n < 20) return ones ? ['n10', 'n' + ones] : ['n10'];
    return ones ? ['n' + tens, 'n' + ones] : ['n' + tens];
  }
  function scoreParts() {
    return ['currentBlue'].concat(numberParts(blueScore), ['ratio', 'red'], numberParts(redScore));
  }
  function resultParts() {
    var head = blueScore > redScore ? 'blueWin' : (redScore > blueScore ? 'redWin' : 'tie');
    return [head].concat(scoreParts());
  }
  /* parts: 片段 key 陣列；opts: {rateFactor, gapMs, fallbackText, onStart, onDone} */
  function playClipSeq(parts, opts) {
    opts = opts || {};
    var token = ++voicePlayToken;
    var pack = selectedVoicePack;
    var manifest = VOICE_MANIFEST[pack.id] || {};
    var segs = (parts || []).map(function (k) { return manifest[k]; }).filter(Boolean);
    if (!segs.length) {
      if (opts.fallbackText) speakDeviceText(opts.fallbackText, opts.rateFactor);
      if (opts.onStart) opts.onStart();
      if (opts.onDone) opts.onDone();
      return;
    }
    var ctx = audioContext;
    var decoded = voiceDecodedCache[pack.id];
    if (decoded && ctx && ctx.state === 'running') {
      if (playDecodedSeq(decoded, segs, opts, token)) return;
    }
    // 尚未解碼：先嘗試解鎖並在短時間內解碼；來不及就直接用 <audio> 播預錄中文，
    // 不再等下載／解碼完成（舊版會被下一秒倒數的新 token 取消，聽起來整段沒聲音）。
    fetchVoiceRaw(pack);
    var unlockP = unlockAudio();
    var decided = false;
    function decide() {
      if (decided || token !== voicePlayToken) return;
      decided = true;
      var c = audioContext;
      var d = voiceDecodedCache[pack.id];
      if (d && c && c.state === 'running' && playDecodedSeq(d, segs, opts, token)) return;
      playHtmlVoiceSeq(pack, segs, opts, token, true);
    }
    Promise.resolve(unlockP).then(function () { return decodeVoicePack(pack); }).then(decide, decide);
    setTimeout(decide, 180);
  }
  function speakParts(parts, freq, fallbackText) {
    if (freq) playBeep(freq);
    stopVoiceClips();
    playClipSeq(parts, { fallbackText: fallbackText });
  }
  function rerollVoicePack() {
    var others = VOICE_PACKS.filter(function (x) { return x !== selectedVoicePack; });
    selectedVoicePack = others[Math.floor(Math.random() * others.length)];
    voiceBuffer = voiceDecodedCache[selectedVoicePack.id] || null;
    loadVoicePack();
    var el = getHtmlVoiceEl();
    if (el) { fetchVoiceRaw(selectedVoicePack).then(function () { try { setHtmlVoiceSrc(el, selectedVoicePack); } catch (e) {} }); }
    return selectedVoicePack;
  }

  function cleanName(value) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 16);
  }

  function escapeHtml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // 紀錄欄位來自試算表／本機暫存，一律當不可信資料：只顯示範圍內的整數
  function safeNum(value, max) {
    var n = Math.floor(Number(value));
    if (!isFinite(n) || n < 0) return 0;
    return Math.min(n, max);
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
      list.innerHTML = '<div class="record-empty">' + escapeHtml(emptyText) + '</div>';
    } else {
      list.innerHTML = items.map(function (item) {
        return '<div class="record-item">'
          + '<div><div class="text-xs font-black text-white">' + escapeHtml(cleanName(item.name) || '未命名') + '</div>'
          + '<div class="text-[11px] text-slate-300 mt-0.5">得分 <span class="text-emerald-300 font-black text-base">' + safeNum(item.score, 100) + '</span></div></div>'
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
          + '<div><div class="text-xs font-black text-white">第 ' + safeNum(item.round, 999) + ' 場 · ' + escapeHtml(item.note || '正規賽') + '</div>'
          + '<div class="text-[11px] text-slate-300 mt-0.5">' + blueName + ' <span class="text-sky-300 font-black">' + safeNum(item.blue, 50) + '</span> : <span class="text-rose-300 font-black">' + safeNum(item.red, 50) + '</span> ' + redName + '</div></div>'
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
    // A：嚴格只挑台灣腔；挑不到就不用指定語音（lang=zh-TW 交給系統），不用大陸腔
    chineseVoice = chinese.find(function (voice) {
      return /zh-tw|zh-hant-tw/i.test(voice.lang) || /hanhan|hsiao|yating|台灣|臺灣|taiwan/i.test(voice.name);
    }) || null;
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
      gain.gain.setValueAtTime(0.22 * voiceSettings.voiceVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.13);
    } catch (err) {}
  }

  var FIXED_CLIPS = {
    '一分半模式':'mode90','兩分鐘模式':'mode120','三分鐘模式':'mode180','刷球大賽，一分鐘':'brushMode',
    '預備':'ready','開始':'start','繼續':'continue','藍方':'blue','紅方':'red','暫停':'pause',
    '剩一分鐘':'remain60','剩三十秒':'remain30','時間到':'timeUp','進入點球':'enterPenalty',
    '五':'n5','四':'n4','三':'n3','二':'n2','一':'n1','六':'n6','七':'n7','八':'n8','九':'n9','十':'n10'
  };
  function speakText(text, freq) {
    if (FIXED_CLIPS[text]) { speakParts([FIXED_CLIPS[text]], freq, text); return; }
    if (freq) playBeep(freq);
    stopVoiceClips();
    speakDeviceText(text);
  }
  function speakDeviceText(text, rateFactor) {
    if (!root.speechSynthesis || !text) return;
    try {
      refreshVoices();
      var utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-TW';
      utter.rate = (rateFactor || 1.05) * voiceSettings.rate;
      utter.volume = Math.min(1, clampVoiceVolume(voiceSettings.voiceVolume));
      if (chineseVoice) utter.voice = chineseVoice;
      root.speechSynthesis.cancel();
      // 直接在呼叫當下 speak，不再延遲 40ms，避免 iOS Safari 視為非使用者操作而靜音
      try { root.speechSynthesis.resume(); } catch (e) {}
      root.speechSynthesis.speak(utter);
    } catch (err) {}
  }

  function clearSpeakChain() {
    stopVoiceClips();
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
    if (!parts || index >= parts.length) return;
    var part = parts[index];
    playClipSeq(part.clips, {
      rateFactor: 0.95, gapMs: 70, fallbackText: part.text,
      onDone: function () {
        var chainToken = voicePlayToken;
        var t = setTimeout(function () {
          if (chainToken === voicePlayToken) speakSequential(parts, index + 1);
        }, 350);
        speakChainTimers.push(t);
      }
    });
  }

  function scoreSpeech() { return '藍方 ' + blueScore + ' 比 紅方 ' + redScore; }
  function resultSpeech() {
    if (blueScore > redScore) return '藍方獲勝，' + scoreSpeech();
    if (redScore > blueScore) return '紅方獲勝，' + scoreSpeech();
    return '平手，' + scoreSpeech();
  }
  function speakTimeUpThenLand(extraAfter, resultClips, resultText) {
    var parts = [{ clips: ['timeUp'], text: '時間到' }];
    if (resultClips) parts.push({ clips: resultClips, text: resultText || '' });
    parts.push({ clips: ['land'], text: '降落，降落，降落' });
    if (extraAfter) parts.push({ clips: ['enterPenalty'], text: extraAfter });
    clearSpeakChain();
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
    if (audioContext.state === 'suspended' || audioContext.state === 'interrupted') {
      try { audioContext.resume(); } catch (e) {}
    }
    return audioContext;
  }

  function unlockAudio() {
    var ctx = getAudioCtx();
    if (!ctx) return Promise.resolve(null);
    try {
      var silent = ctx.createBuffer(1, 1, 22050);
      var src = ctx.createBufferSource();
      src.buffer = silent; src.connect(ctx.destination); src.start(0);
    } catch (e) {}
    var p;
    if (ctx.state !== 'running') {
      try { p = ctx.resume().then(function(){ return ctx; }).catch(function(){ return ctx; }); } catch (e) { p = Promise.resolve(ctx); }
    } else {
      p = Promise.resolve(ctx);
    }
    return p.then(function (c) {
      if (c && c.state === 'running') decodeVoicePack(selectedVoicePack);
      return c;
    });
  }

  /* 首次觸碰／按鍵就解鎖音訊並預熱語音；之後從背景回來若仍是 suspended／interrupted，下一次操作再喚醒 */
  function bindAudioLifecycle() {
    var events = ['pointerdown', 'touchstart', 'keydown'];
    function onGesture() {
      audioGestureSeen = true;
      primeHtmlVoice();
      unlockAudio();
      if (root.speechSynthesis) { try { root.speechSynthesis.resume(); } catch (e) {} }
    }
    events.forEach(function (name) {
      document.addEventListener(name, onGesture, { passive: true });
    });
    function onVisible() {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      var ctx = audioContext;
      if (ctx && ctx.state !== 'running' && audioGestureSeen) {
        unlockAudio();
      }
    }
    document.addEventListener('visibilitychange', onVisible);
    root.addEventListener('pageshow', onVisible);
    root.addEventListener('focus', onVisible);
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
      var duration = (loud ? 0.95 : 0.42) * voiceSettings.whistleLength;
      var volume = (loud ? 0.35 : 0.18) * voiceSettings.whistleVolume;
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
        gain.gain.linearRampToValueAtTime(0.28 * voiceSettings.voiceVolume, t0 + 0.02);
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
    speakParts([meta.clip], 820);
    requestForceOrientation();
  }

  function syncOrientGuide() {
    var brush = mode === 'brush';
    syncNamePhotoVisibility();
    syncNamePlaceholders();
    var orientModal = document.getElementById('orientGuideModal');
    if (orientModal) orientModal.remove();
    var brushBtn = document.getElementById('brushModeBtn');
    if (brushBtn) {
      brushBtn.textContent = brush ? '退出刷球' : '刷球';
      brushBtn.className = brush
        ? 'px-2.5 py-1 rounded-full bg-emerald-400 active:scale-95 text-xs text-slate-950 font-black border border-emerald-100/70'
        : 'px-2.5 py-1 rounded-full bg-emerald-500/30 active:scale-95 text-xs text-emerald-100 font-bold border border-emerald-300/35';
    }
    var orientBtn = document.getElementById('orientLockBtn');
    if (orientBtn) orientBtn.textContent = '⛶ 全螢幕';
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
    speakParts(['brushMode'], 880, '刷球大賽，一分鐘');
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
      speakWord: resuming ? 'continue' : 'start',
      phaseLabel: mode === 'brush'
        ? (resuming ? '刷球繼續' : '刷球準備')
        : (resuming ? '準備繼續' : '準備開賽'),
      hint: '先念預備，再從五倒數，結束後鳴哨',
      onDone: beginRunningTimer
    });
  }

  function beginPenaltyCountdown() {
    if (mode !== 'penalty' || penaltyRunning || !penaltyShooter) return;
    var sideName = penaltyShooter === 'blue' ? '藍方點球' : '紅方點球';
    var sideWord = penaltyShooter === 'blue' ? 'blue' : 'red';
    runCountdown5s({
      startWord: sideName,
      speakWord: sideWord,
      phaseLabel: '準備點球',
      hint: '先念預備，再從五倒數，結束後鳴哨',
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
    numberEl.textContent = '預備';
    document.getElementById('countdownPhaseLabel').textContent = options.phaseLabel;
    document.getElementById('countdownHint').textContent = options.hint;
    showCountdown(true);
    speakParts(['ready'], 750, '預備');
    countdownArmTimer = setTimeout(function () {
      countdownArmTimer = null;
      beginSpokenCountdown(options, numberEl);
    }, 1000);
  }

  function beginSpokenCountdown(options, numberEl) {
    numberEl.classList.remove('is-phrase');
    numberEl.textContent = '5';
    speakParts(['n5'], 750, '五');
    countdownInterval = setInterval(function () {
      countdownSec -= 1;
      if (countdownSec > 0) {
        numberEl.classList.remove('is-phrase');
        numberEl.textContent = String(countdownSec);
        speakParts(['n' + countdownSec], 750 + (5 - countdownSec) * 75, COUNT_WORDS[countdownSec]);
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
    var word = options.speakWord || 'start';
    var wordText = { start: '開始', continue: '繼續', blue: '藍方', red: '紅方' }[word] || '開始';
    stopVoiceClips();
    playClipSeq([word], { fallbackText: wordText, onStart: beginTogether });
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
    stopVoiceClips();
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
      if (remainingSeconds === 60 && MATCH_SECONDS > 60) speakParts(['remain60'], 920, '剩一分鐘');
      if (remainingSeconds === 30) speakParts(['remain30'], 920, '剩三十秒');
      if (remainingSeconds > 0 && remainingSeconds <= 10) {
        speakParts(['n' + remainingSeconds], 820 + (10 - remainingSeconds) * 40, COUNT_WORDS[remainingSeconds]);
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
          speakTimeUpThenLand(null, ['brushEnd'].concat(numberParts(blueScore), ['ball']), '刷球結束，總共 ' + blueScore + ' 球');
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
      speakParts(['pause'], 700, '暫停');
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
      speakParts(['enterPenalty'].concat(scoreParts()), null, '進入點球，目前' + scoreSpeech());
    } else {
      speakTimeUpThenLand('進入點球', resultParts(), resultSpeech());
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
    speakParts(['ordinal'].concat(numberParts(penaltyIndex), ['penaltyBallEnd'], scoreParts()), null, '第 ' + penaltyIndex + ' 球結束，目前' + scoreSpeech());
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
    speakParts(['penaltyFinal'].concat(resultParts()), null, '點球結算，' + resultSpeech());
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
    // C：進球/扣分報比分；最後10秒倒數中不打斷報數
    var inFinalCountdown = timerRunning && mode !== 'penalty' && remainingSeconds > 0 && remainingSeconds <= 10;
    if (!inFinalCountdown) {
      var msg, parts;
      if (mode === 'brush') {
        msg = delta > 0 ? '進球，目前 ' + blueScore + ' 球' : '扣分，目前 ' + blueScore + ' 球';
        parts = [delta > 0 ? 'goal' : 'deduct', 'current'].concat(numberParts(blueScore), ['ball']);
      } else {
        msg = (team === 'blue' ? '藍方' : '紅方') + (delta > 0 ? '進球，' : '扣分，') + scoreSpeech();
        parts = [(team === 'blue' ? 'blue' : 'red') + (delta > 0 ? 'Goal' : 'Deduct')].concat(scoreParts());
      }
      setTimeout(function(){ speakParts(parts, null, msg); }, 380);
    }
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
    // 橫式直式都適用：只進全螢幕，不鎖定方向
    Promise.resolve(pending).then(function () {
      if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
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


  function injectResponsiveLayout() {
    // iPhone 瀏海/動態島：沒有 viewport-fit=cover，env(safe-area-inset-*) 會是 0
    var vp = document.querySelector('meta[name="viewport"]');
    if (!vp) { vp = document.createElement('meta'); vp.name = 'viewport'; vp.content = 'width=device-width, initial-scale=1, viewport-fit=cover'; document.head.appendChild(vp); }
    else if (vp.content.indexOf('viewport-fit') < 0) vp.content += ', viewport-fit=cover';
    if (document.getElementById('responsiveLayoutStyle')) return;
    var style = document.createElement('style');
    style.id = 'responsiveLayoutStyle';
    style.textContent = [
      'html,body{height:100dvh!important;max-height:100dvh;overscroll-behavior:none}',
      ':root{--sat:env(safe-area-inset-top,0px);--sab:env(safe-area-inset-bottom,0px);--sal:env(safe-area-inset-left,0px);--sar:env(safe-area-inset-right,0px)}',
      '#topChrome{position:fixed!important;top:auto!important;bottom:calc(var(--sab) + 6px)!important;left:0!important;right:0!important;transform:none!important;width:100%!important;max-width:100vw!important;margin:0!important;display:flex!important;justify-content:center!important;align-items:flex-end!important;padding:0 calc(var(--sar) + 6px) 0 calc(var(--sal) + 6px)!important;box-sizing:border-box!important;z-index:10001!important;pointer-events:none!important}',
      '#topChrome header{pointer-events:auto!important}',
      '#orientGuideModal{display:none!important;visibility:hidden!important;pointer-events:none!important}',
      '#topChrome header{border-radius:20px!important;width:min(640px,100%)!important;max-width:100%!important;margin:0 auto!important;padding:8px!important;box-sizing:border-box!important;overflow:visible!important}',
      '#topChrome header nav,#topChrome header .toolbar,#topChrome header>div{display:flex!important;flex-wrap:wrap!important;justify-content:center!important;gap:6px!important}',
      
      'main{min-height:0!important;box-sizing:border-box!important}',
      '#blueCourt,#redCourt{box-sizing:border-box!important}',
      '.score-num{font-size:clamp(64px,18vmin,180px)!important;line-height:1!important}',
      '#mainTimer{font-size:clamp(34px,9vmin,64px)!important}',
      '#centerHud .hud-island{width:min(280px,72vw)!important;padding:12px!important}',
      '#topChrome header button,#topChrome header a{flex:0 1 auto!important;min-width:0!important;white-space:nowrap!important}',
      '.player-id-row{display:flex;flex-wrap:wrap;gap:6px;max-width:100%}',
      '.player-name-input,.player-name-select{max-width:100%;box-sizing:border-box}',
      /* 直式：上藍下紅 */
      '@media (orientation:portrait){',
      ' main{flex-direction:column!important}',
      ' #blueCourt,#redCourt{flex:1 1 50%!important;width:100%!important;height:auto!important;min-height:0!important;padding:calc(var(--sat) + 12px) calc(var(--sar) + 14px) 12px calc(var(--sal) + 14px)!important}',
      ' #redCourt{padding-top:12px!important}',
      ' .court-divider{width:100%!important;height:4px!important;top:50%!important;left:0!important;transform:translateY(-50%)}',
      ' #centerHud .hud-island{width:min(250px,68vw)!important;padding:10px!important}',
      ' #mainTimer{font-size:clamp(32px,11vw,48px)!important}',
      ' .score-num{font-size:clamp(56px,20vw,110px)!important}',
      ' #brandBar{display:none!important}',
      ' #redCourt{padding-bottom:calc(var(--sab) + 118px)!important}',
      '}',
      /* 橫式矮螢幕：壓縮 HUD 與頂欄 */
      '@media (orientation:landscape) and (max-height:500px){',
      ' #blueCourt{padding:calc(var(--sat) + 8px) 12px calc(var(--sab) + 62px) calc(var(--sal) + 12px)!important}',
      ' #redCourt{padding:calc(var(--sat) + 8px) calc(var(--sar) + 12px) calc(var(--sab) + 62px) 12px!important}',
      ' #centerHud .hud-island{width:min(230px,44vw)!important;padding:8px!important}',
      ' #mainTimer{font-size:clamp(28px,10vh,44px)!important}',
      ' .score-num{font-size:clamp(48px,24vh,120px)!important}',
      ' #brandBar{display:none!important}',
      ' #topChrome{bottom:calc(var(--sab) + 4px)!important}',
      ' #topChrome header{padding:5px!important;border-radius:16px!important}',
      '}',
      '@media (max-width:420px){#topChrome header{padding:6px!important}#topChrome header button,#topChrome header a{padding:5px 7px!important;font-size:11px!important}}',
      '@media (orientation:landscape) and (min-height:501px){#blueCourt{padding-bottom:calc(var(--sab) + 76px)!important}#redCourt{padding-bottom:calc(var(--sab) + 76px)!important}}',
      /* 桌機／平板：右下角重複的校名標誌會壓到紅方 +1，隱藏（倒數畫面仍有校名） */
      '@media (orientation:landscape) and (min-height:501px){#brandBar{display:none!important}}',
      /* 手機直式：藍方按鈕原本落在畫面正中央，被中央計時卡蓋住。改成藍方內容靠上、按鈕緊接分數下方 */
      '@media (orientation:portrait){',
      ' body:not(.mode-brush) #blueCourt{justify-content:flex-start!important;gap:6px!important}',
      ' body:not(.mode-brush) #blueCourt > .score-block-blue{margin-top:4px!important;margin-bottom:4px!important;flex:0 0 auto!important}',
      ' body:not(.mode-brush) #blueCourt > div:last-child{margin-bottom:0!important}',
      ' body:not(.mode-brush) #redCourt{justify-content:flex-start!important;gap:6px!important}',
      ' body:not(.mode-brush) #redCourt > .score-block-red{margin-top:auto!important;margin-bottom:4px!important;flex:0 0 auto!important}',
      ' body:not(.mode-brush) .score-btn{padding-top:10px!important;padding-bottom:10px!important}',
      '}',
      /* 刷球模式：選手／有刷無刷選單改靠左直排，避開中央（橫式為上方橫帶）計時卡 */
      'body.mode-brush #blueCourt > div:first-child{justify-content:flex-start!important}',
      'body.mode-brush #blueCourt > div:first-child > div{align-items:flex-start!important}',
      'body.mode-brush .player-id-row{justify-content:flex-start!important;flex-direction:column!important;align-items:flex-start!important;max-width:min(46vw,260px)!important}',
      'body.mode-brush #blueNameSelect,body.mode-brush #brushTypeSelect{width:min(44vw,220px)!important;max-width:100%!important}',
      '@media (orientation:portrait){body.mode-brush .player-id-row{max-width:70vw!important}body.mode-brush #blueNameSelect,body.mode-brush #brushTypeSelect{width:min(64vw,240px)!important}}',
      /* 紀錄視窗：永遠在底部功能列之上；卡片限制高度，標題列固定，「關閉」永遠看得到，內容在卡片內捲動 */
      '#recordModal{z-index:10050!important;padding:10px!important;box-sizing:border-box!important}',
      '#recordModal.is-open{align-items:center!important;justify-content:center!important}',
      '#recordModal > div{max-height:calc(100dvh - 20px)!important;display:flex!important;flex-direction:column!important;overflow-y:auto!important;overflow-x:hidden!important;-webkit-overflow-scrolling:touch;box-sizing:border-box!important}',
      '#recordModal > div > div:first-child{position:sticky!important;top:0!important;z-index:3!important;flex-shrink:0!important;background:rgba(15,23,42,.98)!important;margin:-4px -4px 12px!important;padding:4px!important;border-radius:14px!important}',
      '#recordModal .record-scroll{flex:0 0 auto!important;max-height:none!important;overflow:visible!important}',
      /* 刷球模式：底部 +1／-1 原本被下方功能列蓋住下半部，往上移到功能列上方 */
      'body.mode-brush #blueCourt > div:last-child{bottom:calc(var(--sab) + 54px)!important;margin-bottom:calc(var(--sab) + 50px)!important}',
      '@media (orientation:portrait){body.mode-brush #blueCourt > div:last-child{margin-bottom:calc(var(--sab) + 84px)!important}}',
      /* 手機橫式刷球：分數縮小並上移，避免被上移後的 +1／-1 蓋住 */
      '@media (orientation:landscape) and (max-height:500px){body.mode-brush .score-block-blue{transform:translateY(-87px)!important}body.mode-brush .score-num{font-size:clamp(44px,18vh,80px)!important}}',
      /* 紀錄視窗：隱藏 Google 試算表連線區塊（網址輸入、儲存網址、立即同步、說明），網址仍在背景使用預設值自動同步 */
      '#recordModal div:has(> #gasUrlInput){display:none!important}',
      /* 刷球模式計時卡：所有內容都收在白色卡片內 */
      'body.mode-brush #centerHud .hud-island{box-sizing:border-box!important;overflow:hidden!important}',
      'body.mode-brush #centerHud .hud-island *{box-sizing:border-box!important;max-width:100%!important}',
      'body.mode-brush #liveStatusText{white-space:nowrap!important;writing-mode:horizontal-tb!important}',
      'body.mode-brush .hud-island > .hud-status-row,body.mode-brush .hud-island > .hud-status-row > div{flex-wrap:nowrap!important;white-space:nowrap!important}',
      'body.mode-brush .hud-island > .hud-timer-row{max-width:100%!important}',
      'body.mode-brush #timerProgressTrack{width:100%!important;max-width:160px!important;margin-left:auto!important;margin-right:auto!important}',
      'body.mode-brush #timerToggleBtn{white-space:nowrap!important;flex-shrink:0!important}',
      /* 橫式（手機橫式／平板／桌機）：寬橫卡，左邊「● 刷球大賽／時間／進度條」直排，右邊開始鈕 */
      '@media (orientation:landscape){',
      ' body.mode-brush #centerHud .hud-island{width:min(500px,86vw)!important;display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;grid-template-rows:auto auto auto!important;align-items:center!important;justify-items:start!important;column-gap:18px!important;row-gap:2px!important;padding:10px 18px!important;text-align:left!important}',
      ' body.mode-brush .hud-island > .hud-status-row{grid-column:1!important;grid-row:1!important;flex:none!important;flex-direction:row!important;align-items:center!important;justify-content:flex-start!important;gap:8px!important;margin:0!important;width:auto!important;min-width:0!important}',
      ' body.mode-brush .hud-island > .hud-timer-row{grid-column:1!important;grid-row:2 / span 2!important;flex:none!important;flex-direction:column!important;align-items:flex-start!important;gap:4px!important;margin:0!important;width:100%!important}',
      ' body.mode-brush #mainTimer{font-size:clamp(30px,9vh,52px)!important;line-height:1!important}',
      ' body.mode-brush #timerProgressTrack{margin-left:0!important;margin-right:0!important;margin-top:0!important;height:5px!important}',
      ' body.mode-brush .hud-island > .hud-action-row{grid-column:2!important;grid-row:1 / span 3!important;align-self:center!important;justify-self:end!important;flex:none!important;width:auto!important;margin:0!important}',
      ' body.mode-brush #timerToggleBtn{width:auto!important;min-width:0!important;padding:10px 18px!important}',
      '}',
      /* 直式：直排卡片，進度條不超出卡片 */
      '@media (orientation:portrait){',
      ' body.mode-brush #centerHud .hud-island{width:min(320px,88vw)!important;padding:12px 16px 14px!important}',
      ' body.mode-brush .hud-island > .hud-timer-row{width:100%!important}',
      ' body.mode-brush #timerProgressTrack{max-width:220px!important}',
      '}',
    ].join('\n');
    document.head.appendChild(style);
    if (!document.getElementById('brushRedesignStyle')) {
      var brushLink = document.createElement('link');
      brushLink.id = 'brushRedesignStyle';
      brushLink.rel = 'stylesheet';
      brushLink.href = './css/brush-redesign.css';
      document.head.appendChild(brushLink);
    }
    var modal = document.getElementById('orientGuideModal');
    if (modal) modal.remove();
  }

  function init() {
    bindAudioLifecycle();
    loadVoicePack();
    if (root.navigator && root.navigator.serviceWorker) {
      root.navigator.serviceWorker.getRegistration().then(function (reg) { if (reg) reg.update(); }).catch(function () {});
      var reloadedForSW = false;
      root.navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (reloadedForSW) return; reloadedForSW = true;
        try { if (!root.sessionStorage.getItem('chsh-sw-reloaded-v49')) { root.sessionStorage.setItem('chsh-sw-reloaded-v49','1'); root.location.reload(); } } catch (e) {}
      });
    }
    injectResponsiveLayout();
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
        navigator.serviceWorker.register('./sw.js?v=49').then(function (reg) {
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
