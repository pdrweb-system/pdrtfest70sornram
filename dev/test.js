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
assert.match(c.doGet().text, /พร้อมใช้งาน/);
c.setupSheets_();
const seats = c.mockSheets['ที่นั่ง'].cells, books = c.mockSheets['รายการจอง'].cells;
assert.equal(seats.length, 651);
c.mockProps.PIN = '123456'; c.mockProps.SECRET = 's';
assert.equal(login('000000').code, 'PIN');
const { token } = login('123456');
const call = (action, data) => post({ action, token, data });
for (const action of ['state', 'save', 'edit', 'release', 'x']) assert.equal(post({ action, token: 'x', data: {} }).code, 'AUTH');
assert.equal(call('hasOwnProperty').code, 'BAD');
assert.equal(JSON.parse(c.doPost({ postData: { contents: 'ไม่ใช่ JSON' } }).text).code, 'ERROR');
assert.equal(JSON.parse(c.doPost({}).text).code, 'ERROR');
assert.throws(() => c.menuSetup());
assert.throws(() => c.menuChangePin());

let r = call('save', { req: 'r1', name: '=HYPER()', phone: '0812345678', admin: 'เอ', seats: ['300-46', '300-45', '500-1', '300-45'] });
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
// แก้ไข
call('edit', { id: 'B0001', name: 'สมชาย', phone: '0999', note: 'n', admin: 'บี' });
assert.equal(books[1][2], 'สมชาย');
assert.deepEqual(seats[1].slice(5, 9), ['ขายแล้ว', 'B0001', 'สมชาย', '0999']);
// คืนที่นั่งของคนอื่นไม่ได้ / คืนบางส่วน / คืนทั้งหมด
assert.equal(call('release', { id: 'B0001', seats: ['200-45'] }).code, 'GONE');
call('release', { id: 'B0001', seats: ['300-45'] });
assert.deepEqual(books[1].slice(4, 7), ['โซน 500: 1 / โซน 300: 46', 2, 800]);
r = call('release', { id: 'B0001', seats: ['300-46', '500-1'] });
assert.equal(books[1][9], 'ยกเลิก');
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
// ชีตรายการจองเต็ม 1,000 แถว ต้องเพิ่มแถวเองได้
while (books.length < 1000) books.push(['B0001', '', 'เก่า', '', '', 1, 100, '', '', 'ยกเลิก', '', 'x']);
assert.equal(call('save', { req: 'r7', name: 'ง', seats: ['100-1'] }).id, 'B0004');
assert.equal(books[1000][0], 'B0004');
// ชีตหาย: แอดมินต้องเห็นสาเหตุจริง และต้องไม่มีอะไรถูกบันทึก
const kept = c.mockSheets['รายการจอง']; delete c.mockSheets['รายการจอง'];
r = call('save', { req: 'r8', name: 'จ', seats: ['100-2'] });
assert.equal(r.code, 'ERROR'); assert.match(r.message, /ไม่พบชีต "รายการจอง"/);
c.mockSheets['รายการจอง'] = kept;
assert.equal(call('state').state.taken['100-2'], undefined);
assert.equal(call('save', { req: 'r8', name: 'จ', seats: ['100-2'] }).id, 'B0005');
// ใส่ PIN ผิด: เข้าได้สำเร็จแล้วเริ่มนับใหม่ ผิดครบ 10 ครั้งถูกล็อก แต่คนที่เข้าอยู่แล้วใช้ต่อได้
for (let i = 0; i < 9; i++) assert.equal(login('9').code, 'PIN');
assert.equal(login('123456').ok, true);
for (let i = 0; i < 10; i++) assert.equal(login('9').code, 'PIN');
assert.equal(login('123456').code, 'LOCKED');
assert.equal(call('state').ok, true);
console.log('ผ่านทั้งหมด');
