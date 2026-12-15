/* 修復版名單模組：公開 repo 不再內含學生姓名。
   名單只在老師輸入密碼、向 GAS 取得完整資料後載入（記憶體，不寫 localStorage）。 */
(function (root) {
  'use strict';
  var players = [], byName = {};
  function clean(v) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 16); }
  function apply(list) {
    if (!Array.isArray(list) || !list.length) return false;
    players = []; byName = {};
    list.forEach(function (e) {
      var name = clean(e && e.name); if (!name || byName[name]) return;
      var brush = (e.brush === '有刷' || e.brush === '無刷') ? e.brush : '';
      var p = { name: name, brush: brush };
      players.push(p); byName[name] = p;
    });
    root.DRONE_PLAYERS = players;
    root.DRONE_ROSTER = players.map(function (p) { return p.name; });
    return players.length > 0;
  }
  root.DRONE_PLAYERS = []; root.DRONE_ROSTER = [];
  root.isRosterName = function (v) { return !!byName[clean(v)]; };
  root.rosterBrushType = function (v) { var p = byName[clean(v)]; return p ? p.brush : ''; };
  root.canBrushRank = function (v) { var t = root.rosterBrushType(v); return t === '有刷' || t === '無刷'; };
  root.updateDroneRoster = apply;
  root.getDronePlayers = function () { return players.slice(); };
})(window);
