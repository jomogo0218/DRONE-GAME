// 語音修正檢查：純中文 zh-TW、倒數提示不再提英文、sw.js 快取升版、語法檢查
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let failed = 0;
function test(name, fn) {
  try { fn(); console.log('ok  ' + name); }
  catch (e) { failed += 1; console.error('FAIL ' + name); console.error(e); }
}

const sb = read('js/scoreboard.js');
const html = read('index.html');
const sw = read('sw.js');

test('scoreboard.js 語法通過 node --check', () => {
  execFileSync(process.execPath, ['--check', path.join(root, 'js/scoreboard.js')]);
});

test('語音只保留中文：沒有 englishVoice 或英文語音分支', () => {
  assert.doesNotMatch(sb, /englishVoice/);
  assert.doesNotMatch(sb, /['"]en(-US)?['"]/);
  assert.match(sb, /utter\.lang = 'zh-TW'/);
});

test('系統語音備援不再延遲 40ms 才 speak', () => {
  const fn = sb.slice(sb.indexOf('function speakDeviceText'), sb.indexOf('function clearSpeakChain'));
  assert.doesNotMatch(fn, /setTimeout/);
  assert.match(fn, /speechSynthesis\.speak\(utter\)/);
});

test('語音包保留原始 ArrayBuffer，解碼用複本，且未解鎖時不解碼', () => {
  assert.match(sb, /voiceRawCache/);
  assert.match(sb, /raw\.slice\(0\)/);
  assert.match(sb, /ctx\.state !== 'running'/);
  assert.match(sb, /new Audio\(\)/);
  assert.match(sb, /visibilitychange/);
  assert.match(sb, /pointerdown/);
});

test('index.html 倒數提示為中文，沒有 Ready／英文報數', () => {
  assert.doesNotMatch(html, /Ready/);
  assert.doesNotMatch(html, /英文報數/);
  assert.match(html, /先念「預備」，再從 5 倒數，結束後鳴哨/);
});

test('sw.js 快取升版為 drone-score-v52 或 v53', () => {
  assert.match(sw, /var CACHE = 'drone-score-v5[23]';/);
});

test('六個中文語音檔都存在', () => {
  ['male', 'female', 'cartoon', 'kid', 'robot', 'deep'].forEach((id) => {
    assert.ok(fs.existsSync(path.join(root, 'assets/voice/' + id + '.mp3')), id);
    assert.match(sw, new RegExp('assets/voice/' + id + '\\.mp3'));
  });
});


// 版面修正檢查
const css = read('css/scoreboard.css');
test('沒有語音／換聲音按鈕', () => {
  assert.doesNotMatch(sb, /voiceSettingsBtn|injectVoiceSettings|id = 'voiceSettingsPanel'/);
  assert.doesNotMatch(html, /voiceSettingsBtn|換聲/);
});
test('語音固定為女聲，不再隨機', () => {
  assert.match(sb, /x\.id === 'female'/);
  assert.doesNotMatch(sb, /selectedVoicePack = VOICE_PACKS\[Math\.floor/);
});
test('紀錄視窗層級高於底部功能列', () => {
  assert.match(sb, /#recordModal\{z-index:10050/);
});
if (failed) { console.error(failed + ' failed'); process.exit(1); }
