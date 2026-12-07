/**
 * CHSH DRONE TEAM 計分器 — Google Apps Script 資料庫
 *
 * 用法：
 * 1. 新建一份 Google 試算表
 * 2. 擴充功能 → Apps Script，貼上本檔全部內容
 * 3. 先執行一次 setupSheet()
 * 4. 部署 → 新增部署 → 類型選「網頁應用程式」
 *    - 執行身分：我
 *    - 誰可以存取：任何人
 * 5. 複製網頁應用程式網址，貼到計分器「紀錄」面板的 GAS 網址欄
 */

var MATCH_SHEET = '場次紀錄';
var BRUSH_SHEET = '刷球紀錄';
var MATCH_RANK_SHEETS = {
  90: '場次排行-1:30',
  120: '場次排行-2分',
  180: '場次排行-3分'
};
var BRUSH_RANK_SHEET = '刷球排行';

var MATCH_HEADERS = ['id', '時間戳', '時間', '場次', '藍隊姓名', '紅隊姓名', '藍隊分數', '紅隊分數', '時長秒', '備註'];
var BRUSH_HEADERS = ['id', '時間戳', '時間', '選手姓名', '分數'];
var RANK_HEADERS = ['排名', '姓名', '最高分', '達成時間戳', '達成時間'];

function doGet(e) {
  return handleRequest_(e);
}

function doPost(e) {
  return handleRequest_(e);
}

function setupSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheet_(ss, MATCH_SHEET, MATCH_HEADERS);
  ensureSheet_(ss, BRUSH_SHEET, BRUSH_HEADERS);
  ensureSheet_(ss, MATCH_RANK_SHEETS[90], RANK_HEADERS);
  ensureSheet_(ss, MATCH_RANK_SHEETS[120], RANK_HEADERS);
  ensureSheet_(ss, MATCH_RANK_SHEETS[180], RANK_HEADERS);
  ensureSheet_(ss, BRUSH_RANK_SHEET, RANK_HEADERS);
  rebuildRanks_();
}

function handleRequest_(e) {
  try {
    setupSheet();
    var data = parsePayload_(e);
    var action = String(data.action || 'list');
    var result;

    if (action === 'ping') {
      result = { ok: true, message: 'GAS 已連線' };
    } else if (action === 'list') {
      result = listAll_();
    } else if (action === 'saveMatch') {
      result = saveMatch_(data.record || data);
    } else if (action === 'saveBrush') {
      result = saveBrush_(data.record || data);
    } else if (action === 'clearMatch') {
      result = clearSheet_(MATCH_SHEET, MATCH_HEADERS);
    } else if (action === 'clearBrush') {
      result = clearSheet_(BRUSH_SHEET, BRUSH_HEADERS);
    } else {
      result = { ok: false, error: '未知動作：' + action };
    }

    return json_(result);
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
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

function listAll_() {
  return {
    ok: true,
    match: readMatchRecords_(),
    brush: readBrushRecords_(),
    matchRanks: {
      90: readRankSheet_(MATCH_RANK_SHEETS[90]),
      120: readRankSheet_(MATCH_RANK_SHEETS[120]),
      180: readRankSheet_(MATCH_RANK_SHEETS[180])
    },
    brushRanks: readRankSheet_(BRUSH_RANK_SHEET)
  };
}

function saveMatch_(record) {
  record = record || {};
  var id = String(record.id || (Date.now() + '-m'));
  var at = Number(record.at) || Date.now();
  var row = [
    id,
    at,
    formatTime_(at),
    Number(record.round) || 1,
    cleanName_(record.blueName),
    cleanName_(record.redName),
    toScore_(record.blue),
    toScore_(record.red),
    Number(record.length) || 180,
    String(record.note || '正規賽')
  ];
  upsertRow_(MATCH_SHEET, MATCH_HEADERS, id, row);
  rebuildRanks_();
  return listAll_();
}

function saveBrush_(record) {
  record = record || {};
  if (!cleanName_(record.name)) {
    return { ok: false, error: '刷球必須填寫姓名' };
  }
  var id = String(record.id || (Date.now() + '-b'));
  var at = Number(record.at) || Date.now();
  var row = [
    id,
    at,
    formatTime_(at),
    cleanName_(record.name),
    toScore_(record.score)
  ];
  upsertRow_(BRUSH_SHEET, BRUSH_HEADERS, id, row);
  rebuildRanks_();
  return listAll_();
}

function clearSheet_(name, headers) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  sheet.clearContents();
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  rebuildRanks_();
  return listAll_();
}

function readMatchRecords_() {
  var values = readBody_(MATCH_SHEET);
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

function readBrushRecords_() {
  var values = readBody_(BRUSH_SHEET);
  return values.map(function (row) {
    return {
      id: String(row[0] || ''),
      at: Number(row[1]) || 0,
      name: String(row[3] || ''),
      score: toScore_(row[4])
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

function rebuildRanks_() {
  var records = readMatchRecords_();
  writeRanks_(MATCH_RANK_SHEETS[90], buildMatchRanks_(records, 90));
  writeRanks_(MATCH_RANK_SHEETS[120], buildMatchRanks_(records, 120));
  writeRanks_(MATCH_RANK_SHEETS[180], buildMatchRanks_(records, 180));
  writeRanks_(BRUSH_RANK_SHEET, buildBrushRanks_(readBrushRecords_()));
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

function buildBrushRanks_(records) {
  var best = {};
  records.forEach(function (item) {
    var name = cleanName_(item.name);
    if (!name) return;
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

function writeRanks_(name, rows) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  sheet.clearContents();
  sheet.getRange(1, 1, 1, RANK_HEADERS.length).setValues([RANK_HEADERS]);
  if (!rows.length) return;
  var values = rows.map(function (row) {
    return [row.rank, row.name, row.score, row.at, formatTime_(row.at)];
  });
  sheet.getRange(2, 1, values.length, RANK_HEADERS.length).setValues(values);
}

function readRankSheet_(name) {
  return readBody_(name).map(function (row) {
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

function upsertRow_(sheetName, headers, id, row) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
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
}

function readBody_(sheetName) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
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

function json_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
