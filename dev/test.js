// node dev/test.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const c = vm.createContext({ setTimeout, console });
vm.runInContext(read('gas-mock.js'), c);
vm.runInContext(read('../Code.gs'), c);
const plain = x => JSON.parse(JSON.stringify(x));

assert.equal(c.login('123456').code, 'SETUP');
assert.equal(c.api(undefined, 'state').code, 'AUTH');
c.setupSheets_();
const seats = c.mockSheets['ที่นั่ง'].cells, books = c.mockSheets['รายการจอง'].cells;
assert.equal(seats.length, 651);
c.mockProps.PIN = '123456'; c.mockProps.SECRET = 's';
assert.equal(c.login('000000').code, 'PIN');
const { token } = c.login('123456');
const call = (a, d) => plain(c.api(token, a, d));
assert.equal(c.api('x', 'state').code, 'AUTH');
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
// ใส่ PIN ผิดหลายครั้ง
for (let i = 0; i < 15; i++) c.login('9');
assert.equal(c.login('123456').code, 'LOCKED');
assert.equal(call('state').ok, true);
console.log('ผ่านทั้งหมด');
