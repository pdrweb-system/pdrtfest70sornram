/**
 * ระบบลงที่นั่ง งานนมัสการปิดทองหลวงพ่อนิล ๒๕๗๐ : ส่วนรับ-ส่งข้อมูลกับ Google Sheet
 *
 * วางไฟล์นี้ไฟล์เดียวใน Apps Script ของชีต (ส่วนขยาย > Apps Script) แล้ว Deploy เป็นเว็บแอป
 * หน้าเว็บอยู่ที่ index.html (แอดมิน) และ seats.html (ลูกค้าดูที่นั่งว่าง) บน GitHub Pages และเรียกมาที่ doPost ด้านล่าง
 */

// เพิ่มเลขทุกครั้งที่แก้ไฟล์นี้ เปิดลิงก์ /exec จะเห็นเลขนี้ ใช้ตรวจว่า Deploy ตัวใหม่แล้วจริง
var VERSION = 5;

var EVENT = {
  title: 'งานนมัสการปิดทองหลวงพ่อนิล ประจำปี ๒๕๗๐',
  place: 'วัดปรีดาราม (ยายส้ม)',
  show: 'คณะลิเก ศรราม น้ำเพชร',
  contact: '081-995-9535'
};

// left = จำนวนที่นั่งฝั่งซ้ายของทางเดินกลาง ในแต่ละแถว
var ZONES = [
  { id: '500', price: 500, rows: 2, perRow: 25, left: 13 },
  { id: '300', price: 300, rows: 4, perRow: 50, left: 25 },
  { id: '200', price: 200, rows: 4, perRow: 50, left: 25 },
  { id: '100', price: 100, rows: 4, perRow: 50, left: 25 }
];

var SEAT_SHEET = 'ที่นั่ง';
var BOOK_SHEET = 'รายการจอง';
var CANCEL_SHEET = 'ยกเลิกแล้ว';
var SUM_SHEET = 'สรุป';
var SLIP_HEAD = 'สลิป'; // คอลัมน์ลิงก์สลิป หาจากชื่อหัว เพราะชีตที่ใช้อยู่แล้วอาจมีคอลัมน์ที่เจ้าของจดเพิ่มไว้ก่อน
var FREE = 'ว่าง';
var SOLD = 'ขายแล้ว';
var ACTIVE = 'ใช้งาน';
var CANCELLED = 'ยกเลิก';

var SEAT_HEAD = ['รหัส', 'โซน', 'แถว', 'เลขที่นั่ง', 'ราคา', 'สถานะ', 'เลขที่จอง', 'ชื่อผู้จอง', 'เบอร์โทร', 'เวลาบันทึก'];
var BOOK_HEAD = ['เลขที่จอง', 'เวลาบันทึก', 'ชื่อผู้จอง', 'เบอร์โทร', 'ที่นั่ง', 'จำนวน', 'ยอดเงิน', 'หมายเหตุ', 'สถานะ', 'แก้ไขล่าสุด', 'รหัสคำขอ'];
// ตำแหน่งคอลัมน์ (เริ่มที่ 0)
var S = { id: 0, status: 5, booking: 6 };
var B = { id: 0, time: 1, name: 2, phone: 3, seats: 4, count: 5, amount: 6, note: 7, status: 8, edited: 9, req: 10 };

/* ---------- เมนูใน Google Sheet ---------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('ระบบที่นั่ง')
    .addItem('ติดตั้งระบบ', 'menuSetup')
    .addItem('เปลี่ยนรหัสผ่าน', 'menuChangePassword')
    .addToUi();
}

function menuSetup() {
  var ui = SpreadsheetApp.getUi();
  var busy = withLock_(function () {
    setupSheets_();
    archiveCancelled_();
    SpreadsheetApp.flush();
    return null;
  });
  if (busy) return ui.alert(busy.message);
  slipFolder_(props_().getProperties()); // ให้ Google ขอสิทธิ์ Drive ตั้งแต่ตอนติดตั้ง
  if (!props_().getProperty('PIN') && !askPassword_(ui)) return;
  ui.alert('ติดตั้งเรียบร้อย (เวอร์ชัน ' + VERSION + ') ขั้นต่อไปคือ Deploy ตามคู่มือ ถ้าเคย Deploy แล้ว ให้ Deploy เป็นเวอร์ชันใหม่ที่ลิงก์เดิม');
}

function menuChangePassword() {
  var ui = SpreadsheetApp.getUi();
  if (askPassword_(ui)) ui.alert('เปลี่ยนรหัสผ่านแล้ว ทุกเครื่องต้องเข้าสู่ระบบใหม่');
}

function askPassword_(ui) {
  var res = ui.prompt('ตั้งรหัสผ่าน', 'อย่างน้อย 6 ตัว ใช้ตัวเลขหรือตัวอักษรก็ได้ แอดมินทุกคนใช้รหัสเดียวกัน', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return false;
  var password = res.getResponseText().trim();
  if (isWeak_(password)) {
    ui.alert('รหัสผ่านต้องยาวอย่างน้อย 6 ตัว และไม่ใช่เลขเรียงหรือตัวซ้ำ เช่น 123456 กรุณาลองใหม่จากเมนู "เปลี่ยนรหัสผ่าน"');
    return false;
  }
  props_().setProperty('PIN', password); // ชื่อ PIN มาจากเวอร์ชันแรก คงไว้เพื่อให้ระบบที่ติดตั้งแล้วใช้ต่อได้
  if (!props_().getProperty('SECRET')) props_().setProperty('SECRET', Utilities.getUuid() + Utilities.getUuid());
  return true;
}

/** ใครก็เปิดหน้าเว็บได้ จึงไม่รับรหัสที่คนเดาเป็นอันดับแรก */
function isWeak_(password) {
  return password.length < 6 || /^(.)\1+$/.test(password) ||
    '01234567890'.indexOf(password) >= 0 || '09876543210'.indexOf(password) >= 0;
}

/** สร้างชีตที่ยังไม่มี เรียกซ้ำได้ ข้อมูลการจองเดิมไม่หาย */
function setupSheets_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone('Asia/Bangkok');

  if (!ss.getSheetByName(SEAT_SHEET)) {
    var rows = [];
    ZONES.forEach(function (z) {
      for (var n = 1; n <= z.rows * z.perRow; n++) {
        rows.push([z.id + '-' + n, z.price, Math.ceil(n / z.perRow), n, z.price, FREE, '', '', '', '']);
      }
    });
    var seat = ss.insertSheet(SEAT_SHEET);
    seat.getRange(1, 1, rows.length + 1, 1).setNumberFormat('@'); // กันรหัส 500-1 กลายเป็นวันที่
    seat.getRange(1, 1, 1, SEAT_HEAD.length).setValues([SEAT_HEAD]);
    seat.getRange(2, 1, rows.length, SEAT_HEAD.length).setValues(rows);
    seat.getRange(2, SEAT_HEAD.length, rows.length, 1).setNumberFormat('d/M/yyyy HH:mm');
    styleHead_(seat, SEAT_HEAD.length);
  }

  if (!ss.getSheetByName(BOOK_SHEET)) newBookSheet_(ss, BOOK_SHEET);

  if (!ss.getSheetByName(SUM_SHEET)) {
    var sum = ss.insertSheet(SUM_SHEET);
    var q = "'" + SEAT_SHEET + "'!";
    var out = [['โซน', 'ที่นั่งทั้งหมด', 'ขายแล้ว', 'กันไว้', 'คงเหลือ', 'ยอดเงิน']];
    ZONES.forEach(function (z, i) {
      var r = i + 2;
      var zone = q + 'B:B,A' + r;
      out.push([
        z.price,
        '=COUNTIFS(' + zone + ')',
        '=COUNTIFS(' + zone + ',' + q + 'G:G,"<>",' + q + 'F:F,"<>' + FREE + '")',
        '=COUNTIFS(' + zone + ',' + q + 'F:F,"<>",' + q + 'F:F,"<>' + FREE + '")-C' + r,
        '=B' + r + '-C' + r + '-D' + r,
        '=C' + r + '*A' + r
      ]);
    });
    var last = ZONES.length + 1;
    out.push(['รวม'].concat(['B', 'C', 'D', 'E', 'F'].map(function (c) {
      return '=SUM(' + c + '2:' + c + last + ')';
    })));
    sum.getRange(1, 1, out.length, 6).setValues(out);
    sum.getRange(2, 6, out.length - 1, 1).setNumberFormat('#,##0');
    styleHead_(sum, 6);
  }

  // เวอร์ชันแรกมีคอลัมน์ "แอดมิน" ซึ่งเลิกใช้แล้ว
  [SEAT_SHEET, BOOK_SHEET].forEach(function (name) {
    var sheet = ss.getSheetByName(name);
    var at = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].indexOf('แอดมิน');
    if (at >= 0) sheet.deleteColumn(at + 1);
  });
}

function newBookSheet_(ss, name) {
  var sheet = ss.insertSheet(name, ss.getNumSheets());
  sheet.getRange(1, 1, 1, BOOK_HEAD.length).setValues([BOOK_HEAD]);
  sheet.setColumnWidth(B.seats + 1, 260);
  sheet.hideColumns(B.req + 1);
  styleHead_(sheet, BOOK_HEAD.length);
  return sheet;
}

function styleHead_(sheet, cols) {
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, cols).setFontWeight('bold').setBackground('#6b0f1f').setFontColor('#ffffff');
}

/* ---------- รับคำสั่งจากหน้าเว็บ ---------- */

/** เปิดลิงก์ /exec ในเบราว์เซอร์เพื่อตรวจว่า Deploy ถูกต้อง */
function doGet() {
  return ContentService.createTextOutput('ระบบลงที่นั่งพร้อมใช้งาน (เวอร์ชัน ' + VERSION + ') นำลิงก์นี้ไปใส่ที่ API_URL ในไฟล์ index.html');
}

/** รับ JSON { action, token, pin, data } และตอบเป็น JSON เสมอ แม้เกิด error */
function doPost(e) {
  var res;
  try {
    var q = JSON.parse(e.postData.contents);
    if (q.action === 'seats') res = publicSeats_();
    else res = q.action === 'login' ? login_(q.pin) : api_(q.token, q.action, q.data);
  } catch (err) {
    res = fail_('ERROR', 'ระบบขัดข้อง: ' + err.message);
  }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

/** เข้าสู่ระบบด้วยรหัสผ่าน (ส่งมาในชื่อ pin) คืน token ซึ่งใช้ได้จนกว่าจะเปลี่ยนรหัส */
/**
 * คำสั่งเดียวที่ไม่ต้องใช้รหัสผ่าน สำหรับหน้า seats.html ที่ลูกค้าเปิดดู
 * ส่งแค่รหัสที่นั่งที่ไม่ว่าง ห้ามเพิ่มชื่อ เบอร์โทร เลขที่จอง หรือยอดเงิน
 * จำผลไว้ 10 วินาที คนดูพร้อมกันหลายคนจึงไม่ต้องอ่านชีตทุกครั้ง และไม่อ่าน Properties เพราะมีโควตาต่อวัน
 */
function publicSeats_() {
  var cache = CacheService.getScriptCache();
  var text = cache.get('publicSeats');
  if (!text) {
    try {
      text = JSON.stringify(table_(SEAT_SHEET).rows.filter(function (r) {
        return r[S.id] && isTaken_(r);
      }).map(function (r) { return String(r[S.id]); }));
    } catch (err) {
      return fail_('ERROR', 'ระบบขัดข้องชั่วคราว'); // ไม่บอกรายละเอียดของชีตกับคนนอก
    }
    cache.put('publicSeats', text, 10);
  }
  return { ok: true, taken: JSON.parse(text) };
}

function login_(pin) {
  var p = props_().getProperties();
  if (!p.PIN) return fail_('SETUP', 'ยังไม่ได้ติดตั้งระบบ: เปิด Google Sheet แล้วเลือกเมนู ระบบที่นั่ง > ติดตั้งระบบ');
  // ลิงก์ API เป็นสาธารณะ จึงตรวจรหัสผ่านทีละคำขอ ไม่ให้ยิงเดาพร้อมกันหลายคำขอเพื่อหลบการนับ
  var bad = withLock_(function () {
    var cache = CacheService.getScriptCache();
    var tries = Number(cache.get('loginFails') || 0);
    if (tries >= 10) return fail_('LOCKED', 'ใส่รหัสผ่านผิดหลายครั้ง กรุณารอ 15 นาทีแล้วลองใหม่');
    if (String(pin) === p.PIN) {
      cache.remove('loginFails');
      return null;
    }
    cache.put('loginFails', String(tries + 1), 900);
    return fail_('PIN', 'รหัสผ่านไม่ถูกต้อง');
  });
  return bad || { ok: true, token: token_(p), state: readState_() };
}

/** คำสั่งอื่นทั้งหมดต้องมี token */
function api_(token, action, data) {
  // อ่านค่าครั้งเดียวต่อคำสั่ง: บัญชี Gmail มีโควตา 50,000 ครั้งต่อวัน และทุกเครื่องเรียกทุก 20 วินาที
  var p = props_().getProperties();
  if (!p.PIN || token !== token_(p)) return fail_('AUTH', 'กรุณาเข้าสู่ระบบใหม่');
  if (action === 'state') return { ok: true, state: readState_() };
  if (action === 'slip') return addSlip_(p, data || {});
  if (action === 'slipView') return viewSlip_(data || {});

  var handlers = { save: save_, edit: edit_, release: release_ };
  if (!handlers.hasOwnProperty(action)) return fail_('BAD', 'ไม่รู้จักคำสั่งนี้');

  return withLock_(function () {
    var res = handlers[action](data || {});
    SpreadsheetApp.flush();
    CacheService.getScriptCache().remove('publicSeats'); // ให้หน้าลูกค้าเห็นผลทันที
    res.state = readState_();
    return res;
  });
}

/** ทำทีละคำขอ กันแอดมินสองคนลงที่นั่งเดียวกัน */
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return fail_('BUSY', 'ระบบกำลังบันทึกรายการอื่น กรุณาลองอีกครั้ง');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* ---------- คำสั่งบันทึก ---------- */

function save_(d) {
  var req = clean_(d.req, 60);
  var name = clean_(d.name, 100);
  var phone = clean_(d.phone, 30);
  var note = clean_(d.note, 300);
  if (!req || !name) return fail_('BAD', 'กรุณาใส่ชื่อผู้จอง');

  var books = table_(BOOK_SHEET);
  // เน็ตหลุดแล้วกดบันทึกซ้ำ: คืนรายการเดิม ไม่สร้างซ้ำ
  var same = books.rows.filter(function (r) { return String(r[B.req]) === req; })[0];
  if (same) return { ok: true, id: String(same[B.id]) };

  var seats = table_(SEAT_SHEET);
  var index = indexSeats_(seats.rows);
  var ids = uniqueIds_(d.seats);
  if (!ids.length) return fail_('BAD', 'ยังไม่ได้เลือกที่นั่ง');
  if (ids.some(function (id) { return !index.hasOwnProperty(id); })) return fail_('BAD', 'มีเลขที่นั่งที่ไม่อยู่ในผัง');
  var taken = ids.filter(function (id) { return isTaken_(seats.rows[index[id]]); });
  if (taken.length) return fail_('TAKEN', 'มีคนลงที่นั่งนี้ไปแล้ว: ' + describe_(taken));

  // เตรียมแถวให้พอก่อนเริ่มเขียน จะได้ไม่หยุดกลางทางหลังลงที่นั่งไปแล้ว
  var line = books.rows.length + 2;
  if (line > books.sheet.getMaxRows()) books.sheet.insertRowsAfter(line - 1, 200);

  var id = nextId_(books.rows, seats.rows);
  var now = new Date();
  ids.forEach(function (sid) {
    seats.sheet.getRange(index[sid] + 2, S.status + 1, 1, 5)
      .setValues([[SOLD, id, text_(name), text_(phone), now]]);
  });
  var row = [];
  row[B.id] = id; row[B.time] = now; row[B.name] = text_(name); row[B.phone] = text_(phone);
  row[B.seats] = describe_(ids); row[B.count] = ids.length; row[B.amount] = amount_(ids);
  row[B.note] = text_(note); row[B.status] = ACTIVE;
  row[B.edited] = ''; row[B.req] = text_(req);
  books.sheet.getRange(line, 1, 1, row.length).setValues([row]);
  return { ok: true, id: id };
}

function edit_(d) {
  var name = clean_(d.name, 100);
  if (!name) return fail_('BAD', 'กรุณาใส่ชื่อผู้จอง');
  var found = findBooking_(d.id);
  if (!found) return fail_('GONE', 'ไม่พบรายการนี้ อาจถูกยกเลิกไปแล้ว');
  var phone = clean_(d.phone, 30);
  found.sheet.getRange(found.line, B.name + 1, 1, 2).setValues([[text_(name), text_(phone)]]);
  found.sheet.getRange(found.line, B.note + 1).setValue(text_(clean_(d.note, 300)));
  found.sheet.getRange(found.line, B.edited + 1).setValue(stamp_('แก้ไขข้อมูล'));
  var seats = table_(SEAT_SHEET);
  seats.rows.forEach(function (r, i) {
    if (isTaken_(r) && String(r[S.booking]) === found.id) {
      seats.sheet.getRange(i + 2, S.booking + 2, 1, 2).setValues([[text_(name), text_(phone)]]);
    }
  });
  return { ok: true, id: found.id };
}

/** คืนที่นั่งบางส่วนหรือทั้งหมดของรายการ รายการที่คืนหมดจะย้ายไปชีต "ยกเลิกแล้ว" */
function release_(d) {
  var found = findBooking_(d.id);
  if (!found) return fail_('GONE', 'ไม่พบรายการนี้ อาจถูกยกเลิกไปแล้ว');
  var seats = table_(SEAT_SHEET);
  var index = indexSeats_(seats.rows);
  var own = Object.keys(index).filter(function (id) {
    var r = seats.rows[index[id]];
    return isTaken_(r) && String(r[S.booking]) === found.id;
  });
  var drop = uniqueIds_(d.seats);
  if (!drop.length || drop.some(function (id) { return own.indexOf(id) < 0; })) {
    return fail_('GONE', 'ที่นั่งในรายการนี้เปลี่ยนไปแล้ว กรุณาตรวจสอบอีกครั้ง');
  }
  drop.forEach(function (id) {
    seats.sheet.getRange(index[id] + 2, S.status + 1, 1, 5).setValues([[FREE, '', '', '', '']]);
  });
  var left = own.filter(function (id) { return drop.indexOf(id) < 0; });
  if (left.length) {
    found.sheet.getRange(found.line, B.seats + 1, 1, 3).setValues([[describe_(left), left.length, amount_(left)]]);
  } else {
    found.sheet.getRange(found.line, B.status + 1).setValue(CANCELLED);
  }
  found.sheet.getRange(found.line, B.edited + 1).setValue(stamp_('คืนที่นั่ง ' + describe_(drop)));
  if (!left.length) archiveCancelled_();
  return { ok: true, id: found.id };
}

/**
 * ย้ายรายการที่ยกเลิกออกจากชีต "รายการจอง" ไปเก็บในชีต "ยกเลิกแล้ว" เผื่อกดผิดหรือต้องคืนเงิน
 * รวมแถวที่ค้างจากเวอร์ชันก่อน (บางแถวคำว่า "ยกเลิก" อยู่ช่องแก้ไขล่าสุด) แต่ไม่แตะรายการที่ยังมีที่นั่ง
 */
function archiveCancelled_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var inUse = {};
  table_(SEAT_SHEET).rows.forEach(function (r) { if (isTaken_(r)) inUse[String(r[S.booking])] = true; });
  var books = table_(BOOK_SHEET);
  for (var i = books.rows.length - 1; i >= 0; i--) { // จากล่างขึ้นบน เลขแถวที่เหลือจะได้ไม่เลื่อน
    var r = books.rows[i];
    if ((r[B.status] !== CANCELLED && r[B.edited] !== CANCELLED) || inUse[String(r[B.id])]) continue;
    var bin = ss.getSheetByName(CANCEL_SHEET) || newBookSheet_(ss, CANCEL_SHEET);
    var line = bin.getLastRow() + 1;
    if (line > bin.getMaxRows()) bin.insertRowsAfter(line - 1, 200);
    books.sheet.getRange(i + 2, 1, 1, BOOK_HEAD.length).copyTo(bin.getRange(line, 1));
    if (books.slip >= 0 && r[books.slip]) bin.getRange(line, slipCol_(bin)).setValue(r[books.slip]);
    // Google ไม่ให้ลบแถวข้อมูลแถวสุดท้ายที่เหลืออยู่ จึงเพิ่มแถวว่างก่อน
    if (books.sheet.getMaxRows() <= 2) books.sheet.insertRowsAfter(2, 200);
    books.sheet.deleteRow(i + 2);
  }
}

/* ---------- อ่านข้อมูล ---------- */

/** สถานะในชีต "ที่นั่ง" เป็นตัวตัดสินว่าที่นั่งว่างหรือไม่ */
/**
 * แนบสลิปให้รายการที่บันทึกแล้ว แนบซ้ำ = แทนที่รูปเดิม
 * ไฟล์อยู่ใน Drive ของเจ้าของแบบส่วนตัว แอดมินดูผ่าน viewSlip_ เท่านั้น ห้ามแชร์ไฟล์เป็นสาธารณะ
 * สร้างไฟล์นอก lock เพราะช้า จะได้ไม่ทำให้แอดมินคนอื่นรอ
 */
function addSlip_(p, d) {
  var data = String(d.image || '');
  if (data.length > 4000000 || !/^\/9j\/[A-Za-z0-9+\/]+=*$/.test(data)) return fail_('BAD', 'ไฟล์สลิปต้องเป็นรูป JPEG ขนาดไม่เกิน 3 MB');
  if (!findBooking_(d.id)) return fail_('GONE', 'ไม่พบรายการนี้ อาจถูกยกเลิกไปแล้ว');
  var name = String(d.id) + ' ' + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HHmm') + '.jpg';
  var file = slipFolder_(p).createFile(Utilities.newBlob(Utilities.base64Decode(data), 'image/jpeg', name));
  var res;
  try {
    res = withLock_(function () {
      var found = findBooking_(d.id); // หาใหม่ อาจถูกยกเลิกหรือเลื่อนแถวระหว่างอัปโหลด
      if (!found) return fail_('GONE', 'ไม่พบรายการนี้ อาจถูกยกเลิกไปแล้ว');
      var cell = found.sheet.getRange(found.line, slipCol_(found.sheet));
      var old = slipId_(cell.getValues()[0][0]);
      cell.setValue(file.getUrl());
      SpreadsheetApp.flush();
      return { ok: true, id: found.id, old: old };
    });
  } finally {
    if (!res || !res.ok) file.setTrashed(true);
  }
  if (res.old) {
    try { DriveApp.getFileById(res.old).setTrashed(true); } catch (err) { /* ไฟล์เดิมถูกลบไปแล้ว */ }
  }
  delete res.old;
  return res;
}

function viewSlip_(d) {
  var t = table_(BOOK_SHEET);
  var row = t.rows.filter(function (r) { return String(r[B.id]) === String(d.id); })[0];
  var id = row && t.slip >= 0 && slipId_(row[t.slip]);
  if (!id) return fail_('GONE', 'รายการนี้ไม่มีสลิป');
  try {
    return { ok: true, image: Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes()) };
  } catch (err) {
    return fail_('GONE', 'เปิดไฟล์สลิปไม่ได้ อาจถูกลบออกจาก Google Drive');
  }
}

function slipId_(url) {
  var m = /[-\w]{25,}/.exec(String(url));
  return m ? m[0] : '';
}

/** โฟลเดอร์เก็บสลิป สร้างใหม่ให้ถ้ายังไม่มีหรือถูกลบ */
function slipFolder_(p) {
  if (p.SLIP_FOLDER) {
    try {
      var old = DriveApp.getFolderById(p.SLIP_FOLDER);
      if (!old.isTrashed()) return old;
    } catch (err) { /* ถูกลบถาวร */ }
  }
  var folder = DriveApp.createFolder('สลิปโอนเงิน ระบบลงที่นั่ง');
  props_().setProperty('SLIP_FOLDER', folder.getId());
  return folder;
}

/** เลขคอลัมน์สลิป ถ้ายังไม่มีให้เพิ่มทางขวาสุด */
function slipCol_(sheet) {
  var last = Math.max(sheet.getLastColumn(), BOOK_HEAD.length);
  var at = sheet.getRange(1, 1, 1, last).getValues()[0].indexOf(SLIP_HEAD);
  if (at >= 0) return at + 1;
  if (last + 1 > sheet.getMaxColumns()) sheet.insertColumnAfter(last);
  sheet.getRange(1, last + 1).setValue(SLIP_HEAD).setFontWeight('bold');
  return last + 1;
}

function readState_() {
  var taken = {};
  var byBooking = {};
  table_(SEAT_SHEET).rows.forEach(function (r) {
    if (!r[S.id] || !isTaken_(r)) return;
    var b = String(r[S.booking] || '');
    taken[String(r[S.id])] = b;
    if (b) (byBooking[b] = byBooking[b] || []).push(String(r[S.id]));
  });
  var books = table_(BOOK_SHEET);
  var bookings = books.rows.filter(function (r) {
    return byBooking[String(r[B.id])];
  }).map(function (r) {
    return {
      id: String(r[B.id]), time: time_(r[B.time]), name: String(r[B.name]), phone: String(r[B.phone]),
      note: String(r[B.note]), req: String(r[B.req]),
      slip: books.slip >= 0 && !!r[books.slip],
      seats: sortIds_(byBooking[String(r[B.id])])
    };
  });
  return { event: EVENT, zones: ZONES, slips: true, taken: taken, bookings: bookings };
}

function table_(name) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('ไม่พบชีต "' + name + '" กรุณาเลือกเมนู ระบบที่นั่ง > ติดตั้งระบบ');
  var head = name === SEAT_SHEET ? SEAT_HEAD : BOOK_HEAD;
  var rows = sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 1), Math.max(sheet.getLastColumn(), head.length)).getValues();
  var titles = rows.shift();
  // ถ้าคอลัมน์ถูกแทรกหรือสลับ ให้หยุดทันที ดีกว่าบันทึกผิดช่องโดยไม่มีใครรู้
  head.forEach(function (title, i) {
    if (titles[i] !== title) {
      throw new Error('ชีต "' + name + '" คอลัมน์ที่ ' + (i + 1) + ' ต้องเป็น "' + title +
        '" กรุณาแก้กลับ หรือเลือกเมนู ระบบที่นั่ง > ติดตั้งระบบ');
    }
  });
  return { sheet: sheet, rows: rows, slip: titles.indexOf(SLIP_HEAD) };
}

function findBooking_(id) {
  var t = table_(BOOK_SHEET);
  for (var i = 0; i < t.rows.length; i++) {
    if (String(t.rows[i][B.id]) === String(id) && t.rows[i][B.status] !== CANCELLED) {
      return { sheet: t.sheet, line: i + 2, id: String(id) };
    }
  }
  return null;
}

/* ---------- ตัวช่วย ---------- */

function props_() { return PropertiesService.getScriptProperties(); }
function fail_(code, message) { return { ok: false, code: code, message: message }; }

function token_(p) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(p.PIN, p.SECRET));
}

function isTaken_(row) {
  var s = String(row[S.status]).trim();
  return s !== '' && s !== FREE;
}

function indexSeats_(rows) {
  var map = {};
  rows.forEach(function (r, i) { if (r[S.id]) map[String(r[S.id])] = i; });
  return map;
}

function uniqueIds_(list) {
  var seen = {};
  return sortIds_((Array.isArray(list) ? list : []).map(String).filter(function (id) {
    if (seen[id]) return false;
    return (seen[id] = true);
  }));
}

function sortIds_(ids) {
  var order = {};
  ZONES.forEach(function (z, i) { order[z.id] = i; });
  return ids.slice().sort(function (a, b) {
    var x = a.split('-'), y = b.split('-');
    return (order[x[0]] - order[y[0]]) || (x[1] - y[1]);
  });
}

function amount_(ids) {
  var price = {};
  ZONES.forEach(function (z) { price[z.id] = z.price; });
  return ids.reduce(function (sum, id) { return sum + price[id.split('-')[0]]; }, 0);
}

/** ['300-45','300-46','300-50'] => 'โซน 300: 45-46, 50' */
function describe_(ids) {
  return ZONES.map(function (z) {
    var nums = sortIds_(ids).filter(function (id) { return id.split('-')[0] === z.id; })
      .map(function (id) { return Number(id.split('-')[1]); });
    if (!nums.length) return '';
    var runs = [];
    nums.forEach(function (n) {
      var r = runs[runs.length - 1];
      if (r && r[1] === n - 1) r[1] = n; else runs.push([n, n]);
    });
    return 'โซน ' + z.id + ': ' + runs.map(function (r) {
      return r[0] === r[1] ? r[0] : r[0] + '-' + r[1];
    }).join(', ');
  }).filter(String).join(' / ');
}

/** ไม่ใช้เลขซ้ำกับรายการที่ยกเลิกไปแล้ว เพราะลูกค้าอาจได้รับเลขนั้นไปแล้ว */
function nextId_(bookRows, seatRows) {
  var max = 0;
  var bin = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CANCEL_SHEET);
  function look(v) {
    var m = /^B(\d+)$/.exec(String(v));
    if (m) max = Math.max(max, Number(m[1]));
  }
  bookRows.forEach(function (r) { look(r[B.id]); });
  seatRows.forEach(function (r) { look(r[S.booking]); });
  if (bin) bin.getRange(1, 1, Math.max(bin.getLastRow(), 1), 1).getValues().forEach(function (r) { look(r[0]); });
  return 'B' + ('000' + (max + 1)).slice(-Math.max(4, String(max + 1).length));
}

function clean_(v, max) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}

/** ' นำหน้า = ให้ Sheet เก็บเป็นข้อความ (เบอร์โทรไม่เสียเลข 0 และไม่กลายเป็นสูตร) */
function text_(v) { return v === '' ? '' : "'" + v; }

function time_(v) {
  return Object.prototype.toString.call(v) === '[object Date]'
    ? Utilities.formatDate(v, 'Asia/Bangkok', 'd/M/yyyy HH:mm') : String(v);
}

function stamp_(what) {
  return text_(time_(new Date()) + ' ' + what);
}
