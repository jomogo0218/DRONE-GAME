/**
 * CHSH DRONE TEAM 計分器 — Google Apps Script 資料庫
 *
 * 用法：
 * 1. 新建或開啟既有 Google 試算表
 * 2. 擴充功能 → Apps Script，貼上本檔全部內容
 * 3. 先執行一次 setupSheet()，自動建立各工作表並匯入預設選手名單，並同意雲端硬碟權限
 * 4. 部署 → 管理部署 → 編輯 → 新版本，類型選「網頁應用程式」
 *    - 執行身分：我
 *    - 誰可以存取：任何人
 * 5. 複製網頁應用程式網址，貼到計分器「紀錄」面板的 GAS 網址欄
 *
 * 說明：
 * - 選手名單以「選手名單」工作表為單一來源，直接編輯試算表即可更新前端與刷球驗證。
 * - 為避免誤清雲端資料，已停用前端遠端清除試算表紀錄功能；如需清空請由管理員直接於試算表操作。
 * - 大頭貼會存到雲端硬碟資料夾 CHSH-DRONE-AVATARS，網址寫入「大頭貼」工作表。
 */

var MATCH_SHEET = '場次紀錄';
var BRUSH_SHEET = '刷球紀錄';
var ROSTER_SHEET = '選手名單';
var MATCH_RANK_SHEETS = {
  90: '場次排行-1.5分',
  120: '場次排行-2分',
  180: '場次排行-3分'
};
var BRUSH_RANK_SHEET = '刷球排行';
var BRUSH_RANK_SHEETS = {
  '無刷': '刷球排行-無刷',
  '有刷': '刷球排行-有刷'
};
var AVATAR_SHEET = '大頭貼';
var AVATAR_FOLDER = 'CHSH-DRONE-AVATARS';

var MATCH_HEADERS = ['id', '時間戳', '時間', '場次', '藍隊姓名', '紅隊姓名', '藍隊分數', '紅隊分數', '時長秒', '備註'];
var BRUSH_HEADERS = ['id', '時間戳', '時間', '選手姓名', '分數', '組別'];
var ROSTER_HEADERS = ['姓名', '組別'];
var RANK_HEADERS = ['排名', '姓名', '最高分', '達成時間戳', '達成時間'];
var AVATAR_HEADERS = ['姓名', '網址', '檔案ID', '更新時間戳', '更新時間'];

var LIST_CACHE_KEY = 'chsh-drone-list-v2';
var LIST_CACHE_TTL_SEC = 25;
var LIST_CACHE_MAX_CHARS = 90000;

var DEFAULT_ROSTER = [
  ['林嘉宸', '有刷'], ['陳庠宇', '有刷'], ['劉哲旭', ''], ['陳重光', '有刷'], ['吳祈佑', '有刷'],
  ['謝元力', '有刷'], ['李奇彥', ''], ['張和基', ''], ['張玲臻', ''], ['楊順凱', '無刷'],
  ['許聿研', '無刷'], ['張易鴻', '無刷'], ['黃唯翔', '有刷'], ['陳羿辰', '有刷'], ['張珉瑄', ''],
  ['張庭碩', '無刷'], ['黃翊華', '無刷'], ['黃郁傑', '無刷'],
  ['黃昱皓', '無刷'], ['廖昱凱', '無刷'], ['陳奕曄', '無刷'],
  ['詹承叡', '無刷'], ['黃鈺晟', '無刷'], ['林軒宇', '無刷'], ['王鵬圖', '無刷'],
  ['許智博', '無刷'], ['呂耘樂', '無刷'],
  ['吳彥廷', '有刷'], ['宋博鈞', '有刷'], ['徐梓喬', '有刷'],
  ['黃承曄', '有刷'], ['鄭硯澤', '有刷'], ['蕭宇希', '有刷'], ['林明翰', '無刷'],
  ['葛士鈞', '有刷'], ['余文湞', '有刷'], ['黃建鑫', '有刷'], ['許祐勝', '有刷'], ['謝柏鋒', '有刷']
];

function doGet(e) {
  return handleRequest_(e);
}

function doPost(e) {
  return handleRequest_(e);
}

/**
 * 初次安裝或手動修復工作表與排行榜時執行（不會在每次 API 查詢時自動重跑）
 */
function setupSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheet_(ss, MATCH_SHEET, MATCH_HEADERS);
  ensureSheet_(ss, BRUSH_SHEET, BRUSH_HEADERS);
  ensureRosterSheet_(ss);
  ensureSheet_(ss, MATCH_RANK_SHEETS[90], RANK_HEADERS);
  ensureSheet_(ss, MATCH_RANK_SHEETS[120], RANK_HEADERS);
  ensureSheet_(ss, MATCH_RANK_SHEETS[180], RANK_HEADERS);
  ensureSheet_(ss, BRUSH_RANK_SHEET, RANK_HEADERS);
  ensureSheet_(ss, BRUSH_RANK_SHEETS['無刷'], RANK_HEADERS);
  ensureSheet_(ss, BRUSH_RANK_SHEETS['有刷'], RANK_HEADERS);
  ensureSheet_(ss, AVATAR_SHEET, AVATAR_HEADERS);
  rebuildAllRanks_(ss);
  invalidateListCache_();
}

function handleRequest_(e) {
  try {
    var data = parsePayload_(e);
    var action = String(data.action || 'list');

    if (action === 'ping') {
      return json_({ ok: true, message: 'GAS 已連線' });
    }
    if (action === 'list') {
      return cachedListJson_();
    }
    if (action === 'clearMatch' || action === 'clearBrush') {
      return json_({ ok: false, error: '已停用遠端清空試算表功能，請由管理員直接於試算表操作' });
    }
    if (action === 'saveMatch') {
      return withWriteLock_(function () {
        return saveMatch_(data.record || data);
      });
    }
    if (action === 'saveBrush') {
      return withWriteLock_(function () {
        return saveBrush_(data.record || data);
      });
    }
    if (action === 'saveAvatar') {
      return withWriteLock_(function () {
        return saveAvatar_(data);
      });
    }

    return json_({ ok: false, error: '未知動作：' + action });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function withWriteLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return json_({ ok: false, error: '試算表忙碌中，請稍後再試' });
  }
  try {
    return json_(fn());
  } finally {
    lock.releaseLock();
  }
}

function cachedListJson_() {
  try {
    var cache = CacheService.getScriptCache();
    var cached = cache.get(LIST_CACHE_KEY);
    if (cached) {
      return ContentService
        .createTextOutput(cached)
        .setMimeType(ContentService.MimeType.JSON);
    }
  } catch (err) {}

  var payload = listAll_();
  var text = JSON.stringify(payload);
  writeListCache_(text);
  return ContentService
    .createTextOutput(text)
    .setMimeType(ContentService.MimeType.JSON);
}

function writeListCache_(serialized) {
  if (!serialized || serialized.length > LIST_CACHE_MAX_CHARS) return;
  try {
    CacheService.getScriptCache().put(LIST_CACHE_KEY, serialized, LIST_CACHE_TTL_SEC);
  } catch (err) {}
}

function invalidateListCache_() {
  try {
    CacheService.getScriptCache().remove(LIST_CACHE_KEY);
  } catch (err) {}
}

function parsePayload_(e) {
  var data = {};
  if (e && e.parameter) {
    Object.keys(e.parameter).forEach(function (key) {
      data[key] = e.parameter[key];
    });
  }
  if (e && e.postData && e.postData.contents) {
    try {
      var body = JSON.parse(e.postData.contents);
      Object.keys(body).forEach(function (key) {
        data[key] = body[key];
      });
    } catch (err) {}
  }
  if (typeof data.record === 'string') {
    try {
      data.record = JSON.parse(data.record);
    } catch (err) {}
  }
  return data;
}

function listAll_(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var roster = readRoster_(ss);
  return {
    ok: true,
    roster: roster.list,
    match: readMatchRecords_(ss),
    brush: readBrushRecords_(ss, roster.map),
    matchRanks: {
      90: readRankSheet_(ss, MATCH_RANK_SHEETS[90]),
      120: readRankSheet_(ss, MATCH_RANK_SHEETS[120]),
      180: readRankSheet_(ss, MATCH_RANK_SHEETS[180])
    },
    brushRanks: readRankSheet_(ss, BRUSH_RANK_SHEET),
    brushRanksByType: {
      '無刷': readRankSheet_(ss, BRUSH_RANK_SHEETS['無刷']),
      '有刷': readRankSheet_(ss, BRUSH_RANK_SHEETS['有刷'])
    },
    avatars: readAvatars_(ss)
  };
}

function saveMatch_(record) {
  record = record || {};
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheetIfMissing_(ss, MATCH_SHEET, MATCH_HEADERS);

  var id = String(record.id || (Date.now() + '-m'));
  var at = Number(record.at) || Date.now();
  var length = matchLengthOf_(record);
  var row = [
    id,
    at,
    formatTime_(at),
    Number(record.round) || 1,
    cleanName_(record.blueName),
    cleanName_(record.redName),
    toScore_(record.blue),
    toScore_(record.red),
    length,
    String(record.note || '正規賽')
  ];
  upsertRow_(ss, MATCH_SHEET, id, row);

  var records = readMatchRecords_(ss);
  var rankSheetName = MATCH_RANK_SHEETS[length];
  ensureSheetIfMissing_(ss, rankSheetName, RANK_HEADERS);
  writeRanks_(ss, rankSheetName, buildMatchRanks_(records, length));

  invalidateListCache_();
  var payload = listAll_(ss);
  writeListCache_(JSON.stringify(payload));
  return payload;
}

function saveBrush_(record) {
  record = record || {};
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureRosterSheet_(ss);
  ensureSheetIfMissing_(ss, BRUSH_SHEET, BRUSH_HEADERS);

  var brushName = cleanName_(record.name);
  if (!brushName) {
    return { ok: false, error: '刷球必須填寫姓名' };
  }
  var roster = readRoster_(ss);
  if (!Object.prototype.hasOwnProperty.call(roster.map, brushName)) {
    return { ok: false, error: '刷球賽只有名單內的學生可以排名' };
  }
  var brushType = String(record.brushType || '');
  if (brushType !== '有刷' && brushType !== '無刷') {
    return { ok: false, error: '請選擇這一局是有刷還是無刷' };
  }

  var id = String(record.id || (Date.now() + '-b'));
  var at = Number(record.at) || Date.now();
  var row = [
    id,
    at,
    formatTime_(at),
    brushName,
    toScore_(record.score),
    brushType
  ];
  upsertRow_(ss, BRUSH_SHEET, id, row);

  rebuildBrushRanks_(ss, roster.map);

  invalidateListCache_();
  var payload = listAll_(ss);
  writeListCache_(JSON.stringify(payload));
  return payload;
}

function readRoster_(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(ROSTER_SHEET);
  var sourceRows;
  if (!sheet || sheet.getLastRow() < 2) {
    sourceRows = DEFAULT_ROSTER;
  } else {
    sourceRows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
  }

  var list = [];
  var map = {};
  sourceRows.forEach(function (row) {
    var name = cleanName_(row[0]);
    if (!name) return;
    var rawBrush = String(row[1] || '').trim();
    var brush = (rawBrush === '有刷' || rawBrush === '無刷') ? rawBrush : '';
    if (Object.prototype.hasOwnProperty.call(map, name)) {
      map[name] = brush;
      for (var i = 0; i < list.length; i += 1) {
        if (list[i].name === name) {
          list[i].brush = brush;
          break;
        }
      }
      return;
    }
    map[name] = brush;
    list.push({ name: name, brush: brush });
  });
  return { list: list, map: map };
}

function readMatchRecords_(ss) {
  var values = readBody_(ss, MATCH_SHEET);
  return values.map(function (row) {
    return {
      id: String(row[0] || ''),
      at: Number(row[1]) || 0,
      round: Number(row[3]) || 1,
      blueName: String(row[4] || ''),
      redName: String(row[5] || ''),
      blue: toScore_(row[6]),
      red: toScore_(row[7]),
      length: Number(row[8]) || 180,
      note: String(row[9] || '正規賽')
    };
  }).filter(function (item) {
    return item.id;
  }).sort(function (a, b) {
    return (b.at || 0) - (a.at || 0);
  });
}

function readBrushRecords_(ss, rosterMap) {
  var map = rosterMap || readRoster_(ss).map;
  var values = readBody_(ss, BRUSH_SHEET);
  return values.map(function (row) {
    var name = cleanName_(row[3]);
    return {
      id: String(row[0] || ''),
      at: Number(row[1]) || 0,
      name: name,
      score: toScore_(row[4]),
      brushType: String(row[5] || map[name] || '')
    };
  }).filter(function (item) {
    return item.id;
  }).sort(function (a, b) {
    return (b.at || 0) - (a.at || 0);
  });
}

function matchLengthOf_(item) {
  var seconds = Number(item && item.length);
  if (seconds === 90 || seconds === 120 || seconds === 180) return seconds;
  return 180;
}

function rebuildAllRanks_(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var records = readMatchRecords_(ss);
  writeRanks_(ss, MATCH_RANK_SHEETS[90], buildMatchRanks_(records, 90));
  writeRanks_(ss, MATCH_RANK_SHEETS[120], buildMatchRanks_(records, 120));
  writeRanks_(ss, MATCH_RANK_SHEETS[180], buildMatchRanks_(records, 180));
  var roster = readRoster_(ss);
  rebuildBrushRanks_(ss, roster.map);
}

function rebuildBrushRanks_(ss, rosterMap) {
  ensureSheetIfMissing_(ss, BRUSH_RANK_SHEET, RANK_HEADERS);
  ensureSheetIfMissing_(ss, BRUSH_RANK_SHEETS['無刷'], RANK_HEADERS);
  ensureSheetIfMissing_(ss, BRUSH_RANK_SHEETS['有刷'], RANK_HEADERS);
  var brushRecords = readBrushRecords_(ss, rosterMap);
  writeRanks_(ss, BRUSH_RANK_SHEETS['無刷'], buildBrushRanks_(brushRecords, '無刷', rosterMap));
  writeRanks_(ss, BRUSH_RANK_SHEETS['有刷'], buildBrushRanks_(brushRecords, '有刷', rosterMap));
  writeRanks_(ss, BRUSH_RANK_SHEET, buildBrushRanks_(brushRecords, '', rosterMap));
}

function buildMatchRanks_(records, lengthSeconds) {
  var best = {};
  records.forEach(function (item) {
    if (matchLengthOf_(item) !== lengthSeconds) return;
    [
      { name: cleanName_(item.blueName), score: toScore_(item.blue), at: item.at },
      { name: cleanName_(item.redName), score: toScore_(item.red), at: item.at }
    ].forEach(function (side) {
      if (!side.name) return;
      var current = best[side.name];
      if (!current || side.score > current.score || (side.score === current.score && side.at > current.at)) {
        best[side.name] = side;
      }
    });
  });
  return rankRows_(Object.keys(best).map(function (key) { return best[key]; }));
}

function brushTypeOf_(item, rosterMap) {
  var saved = String(item && item.brushType || '');
  if (saved === '有刷' || saved === '無刷') return saved;
  var name = cleanName_(item && item.name);
  return (rosterMap && rosterMap[name]) || '';
}

function buildBrushRanks_(records, brushType, rosterMap) {
  var best = {};
  records.forEach(function (item) {
    var name = cleanName_(item.name);
    if (!name || !rosterMap || !Object.prototype.hasOwnProperty.call(rosterMap, name)) return;
    var type = brushTypeOf_(item, rosterMap);
    if (type !== '有刷' && type !== '無刷') return;
    if (brushType && type !== brushType) return;
    var score = toScore_(item.score);
    var current = best[name];
    if (!current || score > current.score || (score === current.score && item.at > current.at)) {
      best[name] = { name: name, score: score, at: item.at };
    }
  });
  return rankRows_(Object.keys(best).map(function (key) { return best[key]; }));
}

function rankRows_(rows) {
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

function writeRanks_(ss, name, rows) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) return;
  sheet.clearContents();
  sheet.getRange(1, 1, 1, RANK_HEADERS.length).setValues([RANK_HEADERS]);
  if (!rows.length) return;
  var values = rows.map(function (row) {
    return [row.rank, row.name, row.score, row.at, formatTime_(row.at)];
  });
  sheet.getRange(2, 1, values.length, RANK_HEADERS.length).setValues(values);
}

function readRankSheet_(ss, name) {
  return readBody_(ss, name).map(function (row) {
    return {
      rank: Number(row[0]) || 0,
      name: String(row[1] || ''),
      score: toScore_(row[2]),
      at: Number(row[3]) || 0
    };
  }).filter(function (row) {
    return row.name;
  });
}

function upsertRow_(ss, sheetName, id, row) {
  var sheet = ss.getSheetByName(sheetName);
  var lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < ids.length; i += 1) {
      if (String(ids[i][0]) === String(id)) {
        sheet.getRange(i + 2, 1, 1, row.length).setValues([row]);
        return;
      }
    }
  }
  sheet.appendRow(row);
}

function ensureSheetIfMissing_(ss, name, headers) {
  if (ss.getSheetByName(name)) return;
  ensureSheet_(ss, name, headers);
}

function ensureRosterSheet_(ss) {
  var sheet = ss.getSheetByName(ROSTER_SHEET);
  if (!sheet) {
    sheet = ensureSheet_(ss, ROSTER_SHEET, ROSTER_HEADERS);
  }
  if (sheet.getLastRow() < 2 && DEFAULT_ROSTER.length) {
    sheet.getRange(2, 1, DEFAULT_ROSTER.length, 2).setValues(DEFAULT_ROSTER);
  }
  return sheet;
}

function ensureSheet_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  var first = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  var missing = headers.some(function (header, index) {
    return String(first[index] || '') !== header;
  });
  if (missing) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  sheet.setFrozenRows(1);
  return sheet;
}

function readBody_(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  return sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
}

function cleanName_(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 16);
}

function toScore_(value) {
  var n = Number(value);
  if (!isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

function formatTime_(ts) {
  return Utilities.formatDate(new Date(Number(ts) || Date.now()), 'Asia/Taipei', 'yyyy/MM/dd HH:mm:ss');
}

function avatarFolder_() {
  var folders = DriveApp.getFoldersByName(AVATAR_FOLDER);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(AVATAR_FOLDER);
}

function readAvatars_(ss) {
  var map = {};
  readBody_(ss, AVATAR_SHEET).forEach(function (row) {
    var name = cleanName_(row[0]);
    var url = String(row[1] || '');
    if (name && url) map[name] = url;
  });
  return map;
}

function saveAvatar_(data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheetIfMissing_(ss, AVATAR_SHEET, AVATAR_HEADERS);

  var name = cleanName_(data && data.name);
  var dataUrl = String((data && data.dataUrl) || '');
  if (!name) return { ok: false, error: '請先填寫姓名' };
  var match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return { ok: false, error: '大頭貼格式不正確' };

  var bytes = Utilities.base64Decode(match[2]);
  if (bytes.length > 350000) return { ok: false, error: '大頭貼太大' };

  var blob = Utilities.newBlob(bytes, match[1], name + '.jpg');
  var file = avatarFolder_().createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {}
  var url = 'https://lh3.googleusercontent.com/d/' + file.getId();
  var at = Date.now();
  trashOldAvatarFile_(ss, name);
  upsertAvatarRow_(ss, name, [name, url, file.getId(), at, formatTime_(at)]);

  invalidateListCache_();
  var result = listAll_(ss);
  writeListCache_(JSON.stringify(result));
  result.url = url;
  return result;
}

function trashOldAvatarFile_(ss, name) {
  var sheet = ss.getSheetByName(AVATAR_SHEET);
  if (!sheet) return;
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  var values = sheet.getRange(2, 1, lastRow - 1, 3).getValues();
  for (var i = 0; i < values.length; i += 1) {
    if (cleanName_(values[i][0]) !== name) continue;
    var fileId = String(values[i][2] || '');
    if (!fileId) continue;
    try {
      DriveApp.getFileById(fileId).setTrashed(true);
    } catch (err) {}
    return;
  }
}

function upsertAvatarRow_(ss, name, row) {
  var sheet = ss.getSheetByName(AVATAR_SHEET);
  var lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    var names = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < names.length; i += 1) {
      if (cleanName_(names[i][0]) === name) {
        sheet.getRange(i + 2, 1, 1, row.length).setValues([row]);
        return;
      }
    }
  }
  sheet.appendRow(row);
}

function json_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
