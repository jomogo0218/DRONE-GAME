(function (root) {
  var STORAGE_KEY = 'chsh-drone-roster-v1';

  var DEFAULT_PLAYERS = [
    { name: '林嘉宸', brush: '有刷' },
    { name: '陳庠宇', brush: '有刷' },
    { name: '劉哲旭', brush: '' },
    { name: '陳重光', brush: '有刷' },
    { name: '吳祈佑', brush: '有刷' },
    { name: '謝元力', brush: '有刷' },
    { name: '李奇彥', brush: '' },
    { name: '張和基', brush: '' },
    { name: '張玲臻', brush: '' },
    { name: '楊順凱', brush: '無刷' },
    { name: '許聿研', brush: '無刷' },
    { name: '張易鴻', brush: '無刷' },
    { name: '黃唯翔', brush: '有刷' },
    { name: '陳羿辰', brush: '有刷' },
    { name: '張珉瑄', brush: '' },
    { name: '張庭碩', brush: '無刷' },
    { name: '黃翊華', brush: '無刷' },
    { name: '黃郁傑', brush: '無刷' },
    { name: '黃昱皓', brush: '無刷' },
    { name: '廖昱凱', brush: '無刷' },
    { name: '陳奕曄', brush: '無刷' },
    { name: '詹承叡', brush: '無刷' },
    { name: '黃鈺晟', brush: '無刷' },
    { name: '林軒宇', brush: '無刷' },
    { name: '王鵬圖', brush: '無刷' },
    { name: '許智博', brush: '無刷' },
    { name: '呂耘樂', brush: '無刷' },
    { name: '吳彥廷', brush: '有刷' },
    { name: '宋博鈞', brush: '有刷' },
    { name: '徐梓喬', brush: '有刷' },
    { name: '黃承曄', brush: '有刷' },
    { name: '鄭硯澤', brush: '有刷' },
    { name: '蕭宇希', brush: '有刷' },
    { name: '林明翰', brush: '無刷' },
    { name: '葛士鈞', brush: '有刷' },
    { name: '余文湞', brush: '有刷' },
    { name: '黃建鑫', brush: '有刷' },
    { name: '許祐勝', brush: '有刷' },
    { name: '謝柏鋒', brush: '有刷' }
  ];

  var players = [];
  var byName = {};

  function cleanRosterName(value) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 16);
  }

  function cleanBrushType(value) {
    var s = String(value || '').trim();
    return (s === '有刷' || s === '無刷') ? s : '';
  }

  function normalizePlayers(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    var seen = {};
    list.forEach(function (entry) {
      if (!entry) return;
      var name = cleanRosterName(typeof entry === 'string' ? entry : entry.name);
      if (!name) return;
      var brush = cleanBrushType(typeof entry === 'string' ? '' : entry.brush);
      if (Object.prototype.hasOwnProperty.call(seen, name)) {
        seen[name].brush = brush;
        return;
      }
      var item = { name: name, brush: brush };
      seen[name] = item;
      out.push(item);
    });
    return out;
  }

  function applyPlayers(list, persist) {
    var normalized = normalizePlayers(list);
    if (!normalized.length) return false;
    players = normalized;
    byName = {};
    players.forEach(function (player) {
      byName[player.name] = player;
    });
    root.DRONE_PLAYERS = players;
    root.DRONE_ROSTER = players.map(function (player) { return player.name; });
    if (persist) {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(players));
        }
      } catch (err) {}
    }
    return true;
  }

  function loadInitialPlayers() {
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (applyPlayers(parsed, false)) return;
        }
      }
    } catch (err) {}
    applyPlayers(DEFAULT_PLAYERS, true);
  }

  function rosterPlayer(value) {
    return byName[cleanRosterName(value)] || null;
  }

  function isRosterName(value) {
    return !!rosterPlayer(value);
  }

  function rosterBrushType(value) {
    var player = rosterPlayer(value);
    return player ? player.brush : '';
  }

  function canBrushRank(value) {
    var type = rosterBrushType(value);
    return type === '有刷' || type === '無刷';
  }

  function updateDroneRoster(list) {
    return applyPlayers(list, true);
  }

  function getDronePlayers() {
    return players.slice();
  }

  loadInitialPlayers();

  root.isRosterName = isRosterName;
  root.rosterBrushType = rosterBrushType;
  root.canBrushRank = canBrushRank;
  root.updateDroneRoster = updateDroneRoster;
  root.getDronePlayers = getDronePlayers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      DEFAULT_PLAYERS: DEFAULT_PLAYERS,
      normalizePlayers: normalizePlayers,
      updateDroneRoster: updateDroneRoster,
      getDronePlayers: getDronePlayers,
      isRosterName: isRosterName,
      rosterBrushType: rosterBrushType,
      canBrushRank: canBrushRank
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
