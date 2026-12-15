/* 修復版安全模組：在 scoreboard.js 之前載入。
   提供老師權杖（sessionStorage）、GAS 網址白名單、跳脫、安全圖片網址、清除全部本機資料。 */
(function (root) {
  'use strict';
  var TOKEN_KEY = 'chsh-drone-teacher-token';
  var GAS_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

  root.DroneSecurity = {
    isValidGasUrl: function (url) { return GAS_RE.test(String(url || '').trim()); },
    getToken: function () { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } },
    setToken: function (t) { try { t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY); } catch (e) {} },
    escapeHtml: function (v) {
      return String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },
    safeAvatarUrl: function (url) {
      var s = String(url || '');
      if (/^https:\/\/lh3\.googleusercontent\.com\//.test(s)) return s;
      if (/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(s)) return s;
      return '';
    },
    num: function (v, max) {
      var n = Math.floor(Number(v));
      if (!isFinite(n) || n < 0) return 0;
      return Math.min(n, max || 100);
    },
    clearAllLocal: function () {
      ['chsh-drone-score-records-v1', 'chsh-drone-player-names-v1', 'chsh-drone-avatars-v1',
       'chsh-drone-gas-url-v1', 'chsh-drone-roster-v1'].forEach(function (k) {
        try { localStorage.removeItem(k); } catch (e) {}
      });
      this.setToken('');
      if ('caches' in root) caches.keys().then(function (ks) { ks.forEach(function (k) { caches.delete(k); }); });
    }
  };
})(window);
