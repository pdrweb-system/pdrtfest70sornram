// node dev/test.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const c = vm.createContext({ setTimeout, console });
vm.runInContext(read('gas-mock.js'), c);
vm.runInContext(read('../Code.gs'), c);
// ทุกคำสั่งผ่าน doPost เหมือนที่หน้าเว็บเรียกจริง
const post = body => {
  const out = c.doPost({ postData: { contents: JSON.stringify(body) } });
  assert.equal(out.type, 'application/json');
  assert.equal(c.mockLocked, false);
  return JSON.parse(out.text);
};
const login = pin => post({ action: 'login', pin });

assert.equal(login('123456').code, 'SETUP');
assert.equal(post({ action: 'state' }).code, 'AUTH');
assert.match(c.doGet().text, /พร้อมใช้งาน \(เวอร์ชัน \d+\)/);

// ติดตั้งและตั้งรหัสผ่านจากเมนูในชีต
let typed, alerts = [];
c.mockUi = {
  ButtonSet: {}, Button: { OK: 'ok' }, alert: m => alerts.push(m),
  prompt: () => ({ getSelectedButton: () => (typed === null ? 'cancel' : 'ok'), getResponseText: () => typed }),
};
typed = null; c.menuSetup();
typed = '123456'; c.menuSetup();
assert.equal(login('123456').code, 'SETUP');
assert.match(alerts.join(), /^รหัสผ่านต้องยาวอย่างน้อย 6 ตัว/);
typed = ' test-secret '; c.menuSetup();
assert.match(alerts.pop(), /ติดตั้งเรียบร้อย/);
const seats = c.mockSheets['ที่นั่ง'].cells, books = c.mockSheets['รายการจอง'].cells;
assert.equal(seats.length, 651);
assert.equal(login('000000').code, 'PIN');
const { token } = login('test-secret');
const call = (action, data) => post({ action, token, data });
for (const action of ['state', 'save', 'edit', 'release', 'slip', 'slipView', 'x']) assert.equal(post({ action, token: 'x', data: {} }).code, 'AUTH');
assert.equal(call('hasOwnProperty').code, 'BAD');
assert.equal(JSON.parse(c.doPost({ postData: { contents: 'ไม่ใช่ JSON' } }).text).code, 'ERROR');
assert.equal(JSON.parse(c.doPost({}).text).code, 'ERROR');

let r = call('save', { req: 'r1', name: '=HYPER()', phone: '0812345678', seats: ['300-46', '300-45', '500-1', '300-45'] });
assert.equal(r.id, 'B0001');
assert.deepEqual(books[1].slice(4, 7), ['โซน 500: 1 / โซน 300: 45-46', 3, 1100]);
assert.equal(books[1][3], '0812345678');
assert.deepEqual(r.state.bookings[0].seats, ['500-1', '300-45', '300-46']);
// กดบันทึกซ้ำด้วยคำขอเดิม
assert.equal(call('save', { req: 'r1', name: 'x', seats: ['300-45'] }).id, 'B0001');
assert.equal(books.length, 2);
// ที่นั่งซ้ำต้องไม่ถูกบันทึกแม้แต่ที่เดียว และเลขเดียวกันคนละโซนต้องไม่ชนกัน
r = call('save', { req: 'r2', name: 'ข', seats: ['300-44', '300-45'] });
assert.equal(r.code, 'TAKEN'); assert.equal(r.state.taken['300-44'], undefined);
assert.equal(call('save', { req: 'r3', name: 'ข', seats: ['200-45'] }).id, 'B0002');
assert.equal(call('save', { req: 'r4', name: 'ข', seats: ['200-201'] }).code, 'BAD');
assert.equal(call('save', { req: 'r4', name: 'ข', seats: [] }).code, 'BAD');
assert.equal(call('save', { req: 'r4', name: ' ', seats: ['200-1'] }).code, 'BAD');
// หน้าลูกค้า: ไม่ต้องมีรหัสผ่าน เห็นแค่เลขที่นั่ง อัปเดตทันทีหลังบันทึก และไม่ใช้โควตา Properties
c.mockPropCalls = 0;
const pub = () => post({ action: 'seats' });
assert.deepEqual(pub(), { ok: true, taken: ['500-1', '300-45', '300-46', '200-45'] });
assert.equal(c.mockPropCalls, 0);
r = call('save', { req: 'p1', name: 'ชื่อลับ', phone: '0899999999', seats: ['100-9'] });
assert.deepEqual(pub().taken, ['500-1', '300-45', '300-46', '200-45', '100-9']);
assert.doesNotMatch(JSON.stringify(pub()), /ชื่อลับ|0899999999|B000/);
call('release', { id: r.id, seats: ['100-9'] });
assert.equal(pub().taken.includes('100-9'), false);
delete c.mockSheets['ยกเลิกแล้ว'];
{ // ชีตมีปัญหา: คนนอกต้องไม่เห็นรายละเอียด
  const s = c.mockSheets['ที่นั่ง']; delete c.mockSheets['ที่นั่ง']; c.CacheService.getScriptCache().remove('publicSeats');
  assert.deepEqual(pub(), { ok: false, code: 'ERROR', message: 'ระบบขัดข้องชั่วคราว' });
  c.mockSheets['ที่นั่ง'] = s;
}
// แก้ไข
call('edit', { id: 'B0001', name: 'สมชาย', phone: '0999', note: 'n' });
assert.equal(books[1][2], 'สมชาย');
assert.deepEqual(seats[1].slice(5, 9), ['ขายแล้ว', 'B0001', 'สมชาย', '0999']);
// คืนที่นั่งของคนอื่นไม่ได้ / คืนบางส่วน / คืนทั้งหมด
assert.equal(call('release', { id: 'B0001', seats: ['200-45'] }).code, 'GONE');
call('release', { id: 'B0001', seats: ['300-45'] });
assert.deepEqual(books[1].slice(4, 7), ['โซน 500: 1 / โซน 300: 46', 2, 800]);
r = call('release', { id: 'B0001', seats: ['300-46', '500-1'] });
// คืนครบแล้ว: หายจาก "รายการจอง" ไปอยู่ใน "ยกเลิกแล้ว" โดยข้อมูลครบ และที่นั่งกลับมาว่าง
const bin = c.mockSheets['ยกเลิกแล้ว'].cells;
assert.deepEqual(books.slice(1).map(x => x[0]), ['B0002']);
assert.deepEqual([bin.length, bin[1][0], ...bin[1].slice(2, 9)], [2, 'B0001', 'สมชาย', '0999', 'โซน 500: 1 / โซน 300: 46', 2, 800, 'n', 'ยกเลิก']);
assert.match(bin[1][9], /คืนที่นั่ง โซน 500: 1 \/ โซน 300: 46/);
assert.deepEqual(seats[1].slice(5), ['ว่าง', '', '', '', '']);
assert.deepEqual(r.state.taken, { '200-45': 'B0002' });
assert.equal(call('release', { id: 'B0001', seats: ['500-1'] }).code, 'GONE');
// กันที่นั่งเองในชีต และเรียงแถวใหม่ได้
seats[10][5] = 'กันไว้';
const head = seats.shift(); seats.reverse(); seats.unshift(head);
assert.equal(call('state').state.taken['500-10'], '');
assert.equal(call('save', { req: 'r5', name: 'ค', seats: ['500-10'] }).code, 'TAKEN');
assert.equal(call('save', { req: 'r6', name: 'ค', seats: ['100-200'] }).id, 'B0003');
assert.equal(seats[1][0], '100-200'); assert.equal(seats[1][6], 'B0003');
// โควตา: อ่านค่าที่ตั้งไว้แค่ครั้งเดียวต่อคำสั่ง
c.mockPropCalls = 0; call('state'); assert.equal(c.mockPropCalls, 1);
// ชีตรายการจองเต็มทุกแถว ต้องเพิ่มแถวเองได้
const full = c.mockSheets['รายการจอง'].max;
while (books.length < full) books.push(['B0001', '', 'เก่า', '', '', 1, 100, '', 'ใช้งาน', '', 'x']);
assert.equal(call('save', { req: 'r7', name: 'ง', seats: ['100-1'] }).id, 'B0004');
assert.equal(books[full][0], 'B0004');
// ชีตหาย: แอดมินต้องเห็นสาเหตุจริง และต้องไม่มีอะไรถูกบันทึก
const kept = c.mockSheets['รายการจอง']; delete c.mockSheets['รายการจอง'];
r = call('save', { req: 'r8', name: 'จ', seats: ['100-2'] });
assert.equal(r.code, 'ERROR'); assert.match(r.message, /ไม่พบชีต "รายการจอง"/);
c.mockSheets['รายการจอง'] = kept;
assert.equal(call('state').state.taken['100-2'], undefined);
assert.equal(call('save', { req: 'r8', name: 'จ', seats: ['100-2'] }).id, 'B0005');
// ชีตจากเวอร์ชันแรกที่มีคอลัมน์ "แอดมิน": ต้องหยุดก่อนเขียนผิดช่อง แล้วกดติดตั้งซ้ำเพื่อแก้ได้โดยข้อมูลไม่หาย
const before = JSON.stringify([seats, books]), stateBefore = call('state').state;
seats.forEach((row, i) => row.splice(9, 0, i ? 'เอ' : 'แอดมิน'));
books.forEach((row, i) => row.splice(8, 0, i ? 'เอ' : 'แอดมิน'));
r = call('save', { req: 'r9', name: 'ฉ', seats: ['100-3'] });
assert.equal(r.code, 'ERROR'); assert.match(r.message, /คอลัมน์ที่ 9 ต้องเป็น "สถานะ"/);
c.setupSheets_();
assert.equal(JSON.stringify([seats, books]), before);
assert.deepEqual(call('state').state, stateBefore);
c.setupSheets_();
assert.equal(JSON.stringify([seats, books]), before);
// เลขที่จองที่ยกเลิกแล้วต้องไม่ถูกใช้ซ้ำ
assert.equal(call('save', { req: 'n1', name: 'ช', seats: ['100-5', '100-6'] }).id, 'B0006');
call('release', { id: 'B0006', seats: ['100-5', '100-6'] });
assert.equal(call('save', { req: 'n2', name: 'ซ', seats: ['100-5'] }).id, 'B0007');
// แถวยกเลิกที่ค้างจากเวอร์ชันก่อน เมนูติดตั้งย้ายให้ แต่รายการที่ยังมีที่นั่งต้องอยู่ แม้มีคำว่า "ยกเลิก" ในแถว
call('edit', { id: 'B0007', name: 'ยกเลิก', note: 'ยกเลิก' });
books.find(x => x[0] === 'B0007')[8] = 'ยกเลิก';
books.push(['B0800', '', 'เก่า', '', '', 1, 100, '', 'ยกเลิก', '', 'o1'], ['B0801', '', 'เก่าเลื่อนช่อง', '', '', 1, 100, '', '', 'ยกเลิก', 'o2']);
const kept2 = books.filter(x => !/^B080/.test(x[0])).length;
c.menuSetup();
assert.equal(books.length, kept2);
assert.equal(books.some(x => x[0] === 'B0007'), true);
assert.deepEqual(bin.slice(1).map(x => x[0]).sort(), ['B0001', 'B0006', 'B0800', 'B0801']);
assert.equal(call('state').state.bookings.some(b => b.id === 'B0007'), true);
// เจ้าของลบแถวว่างจนเหลือแถวข้อมูลแถวเดียว ก็ยังต้องยกเลิกรายการนั้นได้
{
  const d = vm.createContext({ console });
  vm.runInContext(read('gas-mock.js'), d); vm.runInContext(read('../Code.gs'), d);
  d.setupSheets_(); d.mockSheets['รายการจอง'].max = 2;
  const { id } = d.save_({ req: 'z', name: 'ฌ', seats: ['500-1'] });
  assert.equal(d.release_({ id, seats: ['500-1'] }).ok, true);
  assert.equal(d.mockSheets['รายการจอง'].cells.length, 1);
  assert.equal(d.mockSheets['ยกเลิกแล้ว'].cells.length, 2);
}
// สลิป: ไม่บังคับ แนบทีหลังได้ แนบซ้ำแทนที่ของเดิม ตามไปกับรายการที่ยกเลิก และไม่ทับคอลัมน์ที่เจ้าของจดเอง
{
  const A = '/9j/AAAA', Z = '/9j/ZZZZ', live = () => Object.values(c.mockFiles).filter(f => !f.trashed);
  assert.equal(Object.keys(c.mockFolders).length, 1);
  books[0][11] = 'เจ้าของจดเอง';
  const id = call('save', { req: 's1', name: 'สลิป', seats: ['100-20', '100-21'] }).id;
  const has = () => call('state').state.bookings.find(b => b.id === id).slip;
  assert.equal(has(), false); assert.equal(call('slipView', { id }).code, 'GONE');
  for (const image of ['', 'PHNjcmlwdD4=', '/9j/<b>', '/9j/' + 'A'.repeat(4e6)]) assert.equal(call('slip', { id, image }).code, 'BAD');
  assert.equal(call('slip', { id: 'B9999', image: A }).code, 'GONE'); assert.equal(live().length, 0);
  assert.deepEqual(call('slip', { id, image: A }), { ok: true, id });
  assert.deepEqual([books[0][11], books[0][12]], ['เจ้าของจดเอง', 'สลิป']);
  assert.equal(has(), true); assert.equal(call('slipView', { id }).image, A);
  call('slip', { id, image: Z });
  assert.equal(live().length, 1); assert.equal(call('slipView', { id }).image, Z);
  // ถูกยกเลิกระหว่างอัปโหลด: ต้องไม่ทิ้งไฟล์ค้าง
  const find = c.findBooking_; let n = 0; c.findBooking_ = x => n++ ? null : find(x);
  assert.equal(call('slip', { id, image: A }).code, 'GONE'); c.findBooking_ = find;
  assert.equal(live().length, 1);
  call('release', { id, seats: ['100-20'] }); assert.equal(has(), true);
  call('release', { id, seats: ['100-21'] });
  assert.match(bin.find(x => x[0] === id)[bin[0].indexOf('สลิป')], /^https:\/\/drive/);
  assert.equal(live().length, 1);
  // โฟลเดอร์ถูกลบ: สร้างใหม่ให้
  Object.values(c.mockFolders)[0].trashed = true;
  const id2 = call('save', { req: 's2', name: 'ส', seats: ['100-22'] }).id;
  assert.equal(call('slip', { id: id2, image: A }).ok, true); assert.equal(Object.keys(c.mockFolders).length, 2);
  assert.doesNotMatch(JSON.stringify(post({ action: 'seats' })), /drive|สลิป/);
}
// รหัสผ่านที่เดาง่ายต้องตั้งไม่ได้
for (const p of ['', '12345', '123456', '1234567890', '987654', '000000', 'aaaaaaa']) assert.equal(c.isWeak_(p), true, p);
for (const p of ['482915', 'test-secret', 'รหัสทดสอบ', '12345678a']) assert.equal(c.isWeak_(p), false, p);
// ใส่รหัสผ่านผิด: เข้าได้สำเร็จแล้วเริ่มนับใหม่ ผิดครบ 10 ครั้งถูกล็อก แต่คนที่เข้าอยู่แล้วใช้ต่อได้
for (let i = 0; i < 9; i++) assert.equal(login('9').code, 'PIN');
assert.equal(login('test-secret').ok, true);
for (let i = 0; i < 10; i++) assert.equal(login('9').code, 'PIN');
assert.equal(login('test-secret').code, 'LOCKED');
assert.equal(call('state').ok, true);
// เปลี่ยนรหัสผ่านแล้ว เครื่องที่เข้าอยู่ต้องเข้าใหม่
typed = 'new-secret'; c.menuChangePassword();
assert.equal(call('state').code, 'AUTH');
c.CacheService.getScriptCache().remove('loginFails');
assert.equal(login('test-secret').code, 'PIN');
assert.equal(login('new-secret').ok, true);
console.log('ผ่านทั้งหมด');
