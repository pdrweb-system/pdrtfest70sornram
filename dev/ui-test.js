// node dev/ui-test.js [โฟลเดอร์เก็บภาพหน้าจอ]   (ต้องมี Playwright)
// ทดสอบ index.html บนจอมือถือ ต่อกับ Code.gs ตัวจริงที่รันบนบริการ Google จำลอง
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const assert = require('assert'), fs = require('fs'), http = require('http'), os = require('os'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const shots = process.argv[2];

const gas = vm.createContext({ console });
vm.runInContext(read('gas-mock.js'), gas);
vm.runInContext(read('../Code.gs'), gas);
gas.setupSheets_();
Object.assign(gas.mockProps, { PIN: '123456', SECRET: 'test' });
[['ลุงชัย', ['300-20', '300-21']], ['ป้าแดง', ['200-12', '200-13']]]
  .forEach(([name, seats], i) => gas.save_({ req: 'seed' + i, name, seats }));
const books = () => gas.mockSheets['รายการจอง'].cells;

// ตอบแบบเดียวกับเว็บแอปของ Apps Script: POST ได้ 302 ไปอีกโดเมนที่คืน JSON และไม่รองรับ OPTIONS
let slipDown = false;
let net = 'ok'; // offline = ต่อไม่ได้, lose = ทำงานแล้วแต่คำตอบหาย, private = Deploy แบบต้องล็อกอิน Google
let apiUrl = '';
const replies = [], servers = [];
const serve = handler => new Promise(ok => {
  const s = http.createServer((q, r) => { r.setHeader('Connection', 'close'); handler(q, r); });
  servers.push(s);
  s.listen(0, '127.0.0.1', () => ok('http://127.0.0.1:' + s.address().port));
});
async function start() {
  const cors = { 'Access-Control-Allow-Origin': '*' };
  const echo = await serve((q, r) => q.url === '/login' ? r.writeHead(200).end('<html>')
    : r.writeHead(200, { ...cors, 'Content-Type': 'application/json' }).end(replies[q.url.slice(1)]));
  apiUrl = await serve((q, r) => {
    let body = '';
    q.setEncoding('utf8').on('data', d => { body += d; }).on('end', () => {
      if (q.method !== 'POST') return r.writeHead(405).end();
      if (net === 'offline') return q.socket.destroy();
      if (net === 'private') return r.writeHead(302, { Location: echo + '/login' }).end();
      if (slipDown && JSON.parse(body).action === 'slip') return q.socket.destroy();
      const out = gas.doPost({ postData: { contents: body } }).text;
      if (net === 'lose' && JSON.parse(body).action !== 'state') { net = 'ok'; return q.socket.destroy(); }
      r.writeHead(302, { ...cors, Location: echo + '/' + (replies.push(out) - 1) }).end();
    });
  }) + '/exec';
  return serve((q, r) => r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    .end(read('../index.html').replace(/const API_URL = '[^']*'/, () => `const API_URL = '${apiUrl}'`)));
}

async function main(browser) {
  const url = await start();
  const context = await browser.newContext(devices['iPhone 13']);
  context.setDefaultTimeout(8000);
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));

  const shot = name => shots && p.screenshot({ path: path.join(shots, name + '.png'), animations: 'disabled' });
  const text = sel => p.textContent(sel);
  const seat = id => p.click(`.seat[data-id="${id}"]`);
  const zone = id => p.click(`.zones [data-z="${id}"]`);
  const tab = v => p.click(`#nav [data-v=${v}]`);
  const mode = m => p.click(`#mode [data-m=${m}]`);
  const typeRange = async (a, b) => { await p.fill('#from', a); await p.fill('#to', b); await p.click('#type .btn'); };
  const refresh = () => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const waitText = (id, re) => p.waitForFunction(([i, s]) => new RegExp(s).test(document.getElementById(i).textContent), [id, re.source]);
  const infoClosed = () => p.waitForSelector('#info', { state: 'hidden' });
  const scrolled = async () => { for (let a = -1, b; a !== (b = await p.evaluate(() => scrollY)); a = b) await p.waitForTimeout(120); }; // รอให้เลื่อนเสร็จ
  const uncovered = sel => p.waitForFunction(sel => { const n = document.querySelector(sel), r = n.getBoundingClientRect(); return [r.top + 2, r.bottom - 2].every(y => n.contains(document.elementFromPoint(r.left + r.width / 2, y))); }, sel);
  const mini = cls => p.$$eval('#mini i:not(.aisle)', (all, cls) => all.flatMap((n, i) => n.className === cls ? [i + 1] : []), cls); // เลขที่นั่งในผังรวมที่มีสถานะนั้น
  // ปุ่มและช่องกรอกทุกจุดที่เห็นอยู่ต้องแตะง่าย: กว้างและสูงอย่างน้อย 44px
  const easyTap = async where => assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('button, a.tile, input, textarea')]
    .map(n => n.closest('label') || n).filter(n => n.getClientRects().length)
    .map(n => [n.textContent.trim() || n.id, n.getBoundingClientRect()]).filter(([, r]) => r.width < 43.5 || r.height < 43.5)
    .map(([t, r]) => `${t} ${Math.round(r.width)}x${Math.round(r.height)}`)), [], where);

  // เข้าสู่ระบบ
  await p.goto(url);
  assert.equal(await p.locator('#login input').count(), 1); // ช่องรหัสผ่านช่องเดียว
  await p.fill('#password', '111111'); await p.click('#login .btn');
  await waitText('loginErr', /รหัสผ่านไม่ถูกต้อง/); await shot('0-login'); await easyTap('login');
  await p.click('#peek'); assert.equal(await p.getAttribute('#password', 'type'), 'text'); await p.click('#peek'); assert.equal(await p.getAttribute('#password', 'type'), 'password');
  net = 'private'; await p.click('#login .btn'); await waitText('loginErr', /Anyone/); net = 'ok';
  await p.fill('#password', '123456'); await p.click('#login .btn');
  await p.waitForSelector('#app:not([hidden])');

  // ทีละที่นั่ง
  assert.match(await text('#who'), /^อัปเดตอัตโนมัติ \d\d:\d\d:\d\d น\.$/);
  assert.equal(await text('#cartSum'), 'แตะที่นั่งที่ต้องการ'); assert.equal(await p.isVisible('#next'), false);
  await shot('1-start'); await easyTap('map');
  const cartTop = () => p.$eval('#dock', d => Math.round(d.getBoundingClientRect().top)), before = await cartTop();
  await seat('500-1'); await seat('500-2'); await seat('500-2');
  assert.equal(await text('#cartSeats'), 'โซน 500: 1');
  assert.equal(await cartTop(), before); // เลือกที่นั่งแรกแล้วผังต้องไม่ขยับ
  await shot('1-single');

  // เป็นช่วง: แถบล่างบอกขั้นต่อไป เริ่มผิดยกเลิกได้ มีที่นั่งไม่ว่างคั่นต้องไม่เลือกให้
  await zone('300'); await mode('range');
  await seat('300-9'); assert.match(await p.innerText('#cart'), /เริ่มที่เลข 9\s+แตะที่นั่งสุดท้าย/);
  assert.equal(await p.isVisible('#next'), false);
  await p.click('#clear'); assert.match(await text('#cartSeats'), /^โซน 500: 1$/);
  await seat('300-10'); await shot('2-range'); assert.deepEqual(await mini('start'), [10]); await seat('300-22');
  assert.match(await text('#toast'), /ไม่ว่าง: 20–21/);
  await seat('300-15');
  assert.match(await text('#cartSeats'), /300: 10–15$/);
  await seat('300-15'); await seat('300-15'); await seat('300-15'); // แตะที่เลือกแล้วเอาออก แตะซ้ำสองครั้งคือช่วงเดียวที่นั่งเดียว
  assert.match(await text('#cartSeats'), /300: 10–15$/);

  // ผังรวมของโซน: บอกว่าช่องไหนขายแล้วหรือเลือกอยู่ แตะแล้วไปที่ที่นั่งตรงนั้น แม้แตะโดนช่องว่างระหว่างแถวหรือทางเดิน
  assert.equal(await p.locator('#mini i:not(.aisle)').count(), 200);
  assert.deepEqual([await mini('sel'), await mini('sold'), await mini('start')], [[10, 11, 12, 13, 14, 15], [20, 21], []]);
  const rowNow = n => p.waitForFunction(n => document.querySelector('#rows [aria-current=true]').textContent.startsWith('แถว ' + n) && document.querySelector('#mini .at') === document.getElementById('mini').children[n - 1], n);
  await p.locator('#mini i:not(.aisle)').nth(139).click(); await uncovered('[data-id="300-140"]'); await rowNow(3);
  const m = await p.locator('#mini').boundingBox();
  await p.mouse.click(m.x + m.width / 2, m.y + m.height - 1); await uncovered('[data-id="300-176"], [data-id="300-175"]'); await rowNow(4); await scrolled(); await shot('2-map');
  await p.mouse.click(m.x + 1, m.y + 9); await uncovered('[data-id="300-1"], [data-id="300-51"]');

  // พิมพ์เลข: บอกข้อผิดพลาดใต้ช่อง ไม่ใช่ท้ายจอที่แป้นพิมพ์บัง
  await mode('type'); assert.equal(await p.evaluate(() => document.activeElement.id), 'from');
  await p.click('#type .btn'); assert.equal(await text('#typeErr'), 'ใส่เลขที่นั่งก่อน');
  await typeRange('18', '23'); assert.match(await text('#typeErr'), /ไม่ว่าง: 20–21/); assert.equal(await p.isVisible('#mini'), true); await shot('2-type'); await easyTap('type');
  await typeRange('20', ''); assert.equal(await text('#typeErr'), 'เลข 20 ไม่ว่าง');
  await typeRange('201', '202'); assert.match(await text('#typeErr'), /1–200/);
  assert.match(await text('#cartSeats'), /300: 10–15$/);
  await typeRange('28', '24');
  assert.match(await text('#toast'), /ทางเดินกลาง/); assert.equal(await text('#typeErr'), '');
  assert.match(await text('#cartSeats'), /10–15, 24–28$/);
  await p.fill('#from', '180'); await p.press('#from', 'Enter'); await p.press('#to', 'Enter');
  assert.match(await text('#cartSeats'), /24–28, 180$/);
  await p.waitForFunction(() => { const r = document.querySelector('[data-id="300-180"]').getBoundingClientRect(); return r.top > 200 && r.bottom < 540; });
  await seat('300-180');

  // ข้ามไปแถวที่ต้องการ แล้วแถวนั้นต้องไม่ถูกแถบบนบัง / จำวิธีเลือกที่ใช้ล่าสุด
  await mode('one'); await p.click('#rows button >> nth=2');
  await p.waitForFunction(() => document.querySelector('#rows [aria-current=true]').textContent.startsWith('แถว 3'));
  await p.waitForFunction(() => { const y = document.querySelector('#blocks .pair:nth-child(3)').getBoundingClientRect().top - document.getElementById('top').getBoundingClientRect().bottom; return y >= 0 && y < 40; });
  await shot('2-row3');
  assert.equal(await p.evaluate(() => localStorage.getItem('seat.mode')), 'one');

  // ล้างแล้วเลิกทำได้
  await p.click('#clear'); assert.equal(await p.isVisible('#next'), false); await shot('2-undo');
  await p.click('#toast button'); assert.match(await text('#cartSeats'), /^โซน 500: 1 \/ โซน 300: 10–15, 24–28$/);

  // แอดมินอีกคนลงที่นั่งที่กำลังเลือกอยู่
  gas.save_({ req: 'other1', name: 'อื่น', seats: ['300-28'] });
  await refresh(); await waitText('cartSeats', /24–27$/); assert.deepEqual(await mini('sold'), [20, 21, 28]);

  // ต้องมีชื่อ / ชนกันตอนบันทึก / ชีตมีปัญหา / คำตอบหายแล้วกดซ้ำต้องไม่เกิดรายการซ้ำ
  await p.click('#next'); await shot('3-form'); await easyTap('form'); await p.click('#formSave');
  assert.match(await text('#nameErr'), /ใส่ชื่อ/); await shot('3-form-error');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'name');
  const saves = books().length;
  await p.fill('#name', '<b>ทดสอบ</b>'); assert.equal(await text('#nameErr'), '');
  await p.press('#name', 'Enter'); assert.equal(await p.evaluate(() => document.activeElement.id), 'phone'); assert.equal(books().length, saves);
  await p.fill('#phone', '081555019'); await p.focus('#note'); assert.match(await text('#phoneTip'), /9 หลัก/);
  await p.fill('#phone', '0815550199'); await p.focus('#note'); assert.equal(await text('#phoneTip'), '');
  gas.save_({ req: 'other2', name: 'อื่น', seats: ['300-27'] });
  await p.click('#formSave'); await waitText('formErr', /ไปแล้ว/);
  assert.match(await text('#formPick'), /24–26/);
  const kept = gas.mockSheets['รายการจอง']; delete gas.mockSheets['รายการจอง'];
  await p.click('#formSave'); await waitText('formErr', /ไม่พบชีต/);
  gas.mockSheets['รายการจอง'] = kept; net = 'lose';
  await p.click('#formSave'); await waitText('formErr', /ยังไม่ได้รับคำตอบ/);
  const rows = books().length;
  await p.click('#formSave'); await p.waitForSelector('#info[open]');
  assert.equal(books().length, rows);
  assert.deepEqual(books()[rows - 1].slice(2, 9), ['<b>ทดสอบ</b>', '0815550199', 'โซน 500: 1 / โซน 300: 10-15, 24-26', 10, 3200, '', 'ใช้งาน']);
  assert.equal(await p.isVisible('#form'), false);
  assert.doesNotMatch(await p.innerText('#infoBody'), /null|undefined/);
  await shot('4-saved'); await easyTap('saved');

  // คัดลอก: เมื่อเบราว์เซอร์ไม่ให้ใช้ clipboard ต้องเลือกข้อความครบทั้งหมด
  const copied = await p.evaluate(async () => {
    let got = '';
    navigator.clipboard.writeText = () => Promise.reject(new Error('blocked'));
    document.execCommand = () => { const t = document.activeElement; got = t.value.slice(t.selectionStart, t.selectionEnd); return true; };
    [...document.querySelectorAll('#info button')].find(b => /คัดลอก/.test(b.textContent)).click();
    await new Promise(r => setTimeout(r, 50));
    return got;
  });
  assert.match(copied, /คณะลิเก[\s\S]*โซน 300: 10–15, 24–26[\s\S]*3,200 บาท[\s\S]*081-995-9535$/);
  await p.click('text=เสร็จสิ้น'); await infoClosed();
  assert.equal(await p.isVisible('#next'), false);

  // คำตอบหาย แต่รอบอัปเดตถัดไปเห็นว่าบันทึกแล้ว
  await zone('200'); await seat('200-50'); await p.click('#next');
  await p.fill('#name', 'โพล'); net = 'lose';
  await p.click('#formSave'); await waitText('formErr', /ยังไม่ได้รับคำตอบ/);
  await refresh(); await p.waitForSelector('#info[open]'); await p.click('text=เสร็จสิ้น');

  // สลิป (ไม่บังคับ): เลือก เอาออก ไฟล์ที่ไม่ใช่รูป ส่งไม่ผ่านแล้วส่งใหม่ ดูรูป และเปลี่ยนรูปในหน้าแก้ไข
  const pic = await p.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1500; c.height = 3000;
    const g = c.getContext('2d'); g.fillStyle = '#0b7a48'; g.fillRect(0, 0, 1500, 3000);
    return c.toDataURL('image/png').split(',')[1];
  });
  const png = { name: 'slip.png', mimeType: 'image/png', buffer: Buffer.from(pic, 'base64') };
  const slips = () => Object.values(gas.mockFiles).filter(f => !f.trashed);
  assert.equal(slips().length, 0);
  await seat('200-60'); await p.click('#next'); await p.fill('#name', 'มีสลิป');
  await p.setInputFiles('#slipFile', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await waitText('slipErr', /เปิดไฟล์นี้ไม่ได้/);
  await p.setInputFiles('#slipFile', png); await p.waitForSelector('#slipHas:not([hidden])');
  assert.equal(await text('#slipErr'), '');
  await p.click('#slipDel'); assert.equal(await p.isVisible('#slipPick'), true);
  await p.$eval('#slipFile', n => n.dispatchEvent(new Event('cancel', { bubbles: true }))); assert.equal(await p.isVisible('#form'), true); // ปิดหน้าเลือกไฟล์โดยไม่เลือก ฟอร์มต้องไม่ปิดตาม
  await p.setInputFiles('#slipFile', png); await p.waitForSelector('#slipHas:not([hidden])'); await shot('10-slip-form');
  slipDown = true;
  await p.click('#formSave'); await waitText('infoBody', /บันทึกการจองแล้ว แต่แนบสลิปไม่สำเร็จ/); await shot('11-slip-fail');
  assert.equal(books().some(r => r[2] === 'มีสลิป'), true);
  slipDown = false;
  await p.click('text=ส่งสลิปอีกครั้ง'); await p.click('text=ดูสลิป'); await p.waitForSelector('img.big');
  assert.deepEqual(await p.$eval('img.big', async i => { await i.decode(); return [i.naturalWidth, i.naturalHeight]; }), [800, 1600]);
  await shot('12-slip-view');
  assert.equal(slips().length, 1);
  await p.click('text=กลับ >> visible=true'); await p.click('text=แก้ไขข้อมูล');
  assert.match(await text('#slipNote'), /มีแล้ว/); assert.equal(await p.isVisible('#slipPick'), true);
  await p.setInputFiles('#slipFile', png); await p.waitForSelector('#slipHas:not([hidden])'); await p.click('#formSave');
  await p.waitForSelector('text=ดูสลิป'); await p.click('#info >> text=ปิด'); await infoClosed();
  assert.equal(slips().length, 1); assert.equal(Object.keys(gas.mockFiles).length, 2);
  // รูปต้องไม่ค้างไปติดรายการของคนถัดไป
  await seat('200-61'); await p.click('#next'); assert.equal(await p.isVisible('#slipHas'), false);
  await p.fill('#name', 'เปลี่ยนใจ'); await p.setInputFiles('#slipFile', png); await p.waitForSelector('#slipHas:not([hidden])'); await p.click('#formBack');
  await p.click('#next'); assert.equal(await p.inputValue('#name'), 'เปลี่ยนใจ'); await p.click('#formBack'); // กลับไปดูผังแล้วที่กรอกไว้ต้องอยู่
  await p.click('#clear'); await seat('200-62'); await p.click('#next');
  assert.equal(await p.inputValue('#name'), ''); assert.equal(await p.isVisible('#slipHas'), false);
  await p.click('#formBack'); await p.click('#clear');
  await tab('list'); await p.click('#toast button'); assert.equal(await text('#cartSeats'), 'โซน 200: 62'); assert.equal(await p.isVisible('#v-map'), true); // เลิกทำจากแท็บอื่นต้องพากลับมาเห็นที่นั่ง
  await p.click('#clear');

  // ค้นหา แก้ไข คืนบางที่นั่ง ยกเลิกทั้งหมด
  await tab('list'); await shot('5-list'); await easyTap('list');
  assert.match(await text('#listSum'), /^7 รายการ 18 ที่นั่ง 5,200 บาท$/);
  await p.fill('#q', 'โซน 300 เลข 20'); assert.deepEqual(await p.locator('.item b').allTextContents(), ['ลุงชัย']);
  await p.fill('#q', 'ไม่มีชื่อนี้'); await p.click('text=ล้างคำค้น'); assert.equal(await p.locator('.item').count(), 7);
  // กรองรายการที่ยังไม่มีสลิป แล้วแนบจากหน้ารายละเอียดได้เลย
  await p.click('#filters [data-f=bare]'); assert.equal(await p.locator('.item').count(), 6);
  await p.click('.item >> text=โพล'); await shot('5-detail'); await easyTap('detail');
  await p.setInputFiles('#slipTile input', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }); await waitText('slipLine', /เปิดไฟล์นี้ไม่ได้/);
  await p.setInputFiles('#slipTile input', png); await p.waitForSelector('#slipTile >> text=ดูสลิป'); assert.equal(await text('#slipLine'), '');
  await p.click('#info .x'); await infoClosed(); assert.equal(slips().length, 2);
  assert.equal(await p.locator('.item').count(), 5); assert.equal(await p.locator('.item >> text=โพล').count(), 0);
  await p.click('#filters [data-f=all]');
  await p.fill('#q', '<b>ทดสอบ</b>'); assert.equal(await p.locator('.item').count(), 1);
  await p.click('.item'); await p.click('text=แก้ไขข้อมูล');
  assert.equal(await p.inputValue('#phone'), '0815550199');
  await p.fill('#name', 'สมปอง'); await p.click('#formSave');
  await p.waitForSelector('#info[open] h2:text("สมปอง")');
  // เลือกที่นั่งอย่างเดียวต้องยังไม่คืน ต้องกดยืนยันก่อน
  await p.click('#info .danger');
  assert.equal(await p.isDisabled('text=เลือกที่นั่งที่จะคืนก่อน'), true);
  await p.click('.chips [data-id="500-1"]'); await shot('6-release'); await easyTap('release');
  assert.equal(gas.readState_().taken['500-1'] !== undefined, true);
  await p.click('text=ยืนยันคืน 1 ที่นั่ง'); await infoClosed();
  assert.equal(gas.readState_().taken['500-1'], undefined);
  await p.fill('#q', 'สมปอง'); assert.doesNotMatch(await text('.item'), /500/);
  await p.click('.item'); await p.click('#info .danger'); await p.click('text=เลือกทั้งหมด');
  assert.doesNotMatch(await p.innerText('#infoBody'), /null|undefined/);
  await p.click('text=ยืนยันยกเลิกการจองทั้งหมด'); await infoClosed();
  assert.equal(books().some(r => r[2] === 'สมปอง'), false);
  assert.equal(gas.mockSheets['ยกเลิกแล้ว'].cells.some(r => r[2] === 'สมปอง' && r[3] === '0815550199'), true);
  assert.equal(await p.locator('.item').count(), 0);

  // ยอดเงินบนหน้าจอต้องตรงกับชีต
  await tab('sum'); await shot('7-summary'); await easyTap('sum');
  const total = books().slice(1).filter(r => r[8] === 'ใช้งาน').reduce((t, r) => t + r[6], 0);
  assert.equal(await text('.total b'), total.toLocaleString('en-US') + ' บาท');
  assert.equal(await p.locator('#sum .mini .sold').count(), 650 - (await text('.total')).match(/เหลือ (\d+)/)[1]);

  // ปุ่มย้อนกลับของมือถือถอยทีละหน้า ไม่ออกจากเว็บ และที่นั่งที่เลือกไว้ยังอยู่
  await tab('map'); await zone('100'); await seat('100-5'); await p.click('#rows button >> nth=1');
  await p.waitForFunction(() => document.querySelector('#rows [aria-current=true]').textContent.startsWith('แถว 2'));
  await scrolled(); const at = await p.evaluate(() => scrollY);
  await tab('list'); await p.fill('#q', ''); await p.click('.item >> nth=0'); await p.click('#info .danger');
  // ระหว่างถอยต้องไม่เพิ่มประวัติใหม่ ไม่อย่างนั้นเบราว์เซอร์จะข้ามหน้านี้แล้วออกจากเว็บเลย
  await p.evaluate(() => { const push = history.pushState; window.pushes = 0; history.pushState = function (...a) { window.pushes++; return push.apply(this, a); }; });
  await p.goBack(); await p.waitForSelector('#info .danger'); // คืนที่นั่ง > รายละเอียด
  await p.goBack(); await infoClosed(); assert.equal(await p.isVisible('#v-list'), true);
  await p.goBack(); await p.waitForSelector('#v-map:not([hidden])');
  assert.deepEqual(await p.evaluate(() => [window.pushes, history.state]), [0, null]);
  assert.equal(await text('#cartSeats'), 'โซน 100: 5'); assert.equal(await p.evaluate(() => scrollY), at);
  await p.click('#next'); await p.goBack(); await p.waitForSelector('#form', { state: 'hidden' }); assert.equal(await p.isVisible('#v-map'), true);
  // Esc และปุ่มย้อนกลับของ Android ในหน้าต่างก็ถอยทีละหน้า ปิดด้วยปุ่มบนจอแล้วประวัติต้องกลับมาที่เดิม
  await tab('list'); await p.click('.item >> nth=0'); await p.click('text=แก้ไขข้อมูล'); await p.keyboard.press('Escape');
  await p.click('#info .danger'); await p.keyboard.press('Escape'); await p.waitForSelector('#info .danger');
  await p.keyboard.press('Escape'); await infoClosed(); assert.equal(await p.isVisible('#v-list'), true);
  await p.click('.item >> nth=0'); await p.click('#info .danger'); await p.click('#info .x'); await p.click('#info .x'); await infoClosed();
  await tab('map'); await p.waitForFunction(() => history.state === null);
  await p.goForward(); await p.waitForFunction(() => history.state === null); assert.equal(await p.isVisible('#v-map'), true); assert.equal(await p.isVisible('#info'), false);
  await p.click('#clear');

  // ไม่มีหน้าไหนล้นจอแนวนอน และเมนูอยู่ที่เดิมทุกแท็บ
  for (const [width, height] of [[320, 568], [360, 800], [750, 342], [760, 800], [1280, 800]]) {
    await p.setViewportSize({ width, height });
    const nav = new Set();
    for (const v of ['sum', 'list', 'map']) {
      await tab(v);
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), v + ' ล้นจอที่ ' + width);
      nav.add(await p.$eval('#nav', n => Math.round(n.getBoundingClientRect().left)));
    }
    assert.equal(nav.size, 1, 'เมนูขยับที่ ' + width);
    await shot('8-' + width);
  }
  // แป้นพิมพ์เปิดปิดแล้วจอเปลี่ยนขนาด: ที่นั่งที่พิมพ์เลือกและช่องที่กำลังพิมพ์ต้องไม่ถูกแถบที่ตรึงอยู่บัง
  await p.setViewportSize({ width: 360, height: 640 }); await tab('map'); await zone('100'); await mode('type');
  await p.setViewportSize({ width: 360, height: 300 }); await typeRange('88', '89'); await p.setViewportSize({ width: 360, height: 640 });
  await uncovered('[data-id="100-88"]'); await scrolled(); await uncovered('[data-id="100-88"]');
  await p.click('#next'); await p.setViewportSize({ width: 360, height: 300 });
  for (const i of ['#name', '#phone', '#note']) { await p.focus(i); await uncovered(i); }
  await p.setViewportSize({ width: 360, height: 640 }); await p.focus('#name'); await p.setViewportSize({ width: 360, height: 300 });
  await uncovered('#name'); await shot('8-keyboard');
  await p.click('#formBack'); await p.setViewportSize({ width: 360, height: 640 }); await p.click('#clear'); await mode('one');

  // มือถือแนวนอน: แถบบนไม่ตรึง ต้องเหลือที่ให้ผัง
  await p.setViewportSize({ width: 750, height: 342 });
  assert.equal(await p.$eval('#top', t => getComputedStyle(t).position), 'static');
  assert(await p.evaluate(() => innerHeight - document.getElementById('dock').offsetHeight >= 260));
  await p.setViewportSize({ width: 390, height: 664 });

  // ออกจากระบบระหว่างกำลังอัปเดต ผังต้องไม่เด้งกลับมา
  await tab('sum'); await p.click('#logout'); await shot('9-logout'); await easyTap('logout');
  await p.click('#info .x'); await infoClosed(); assert.equal(await p.isVisible('#app'), true); // เปลี่ยนใจได้
  await p.click('#logout');
  await p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); document.getElementById('logoutYes').click(); });
  await p.waitForTimeout(400);
  assert.equal(await p.isVisible('#app'), false);
  assert.equal(await p.isVisible('#login'), true);
  assert.equal(await p.evaluate(() => ['ลุงชัย', 'โพล'].some(n => document.body.innerHTML.includes(n) || document.getElementById('q').value.includes(n))), false); // ชื่อลูกค้าต้องไม่ค้างในหน้า

  // เปลี่ยนรหัสผ่านแล้วเครื่องที่ค้างอยู่ต้องเข้าใหม่
  await p.fill('#password', '123456'); await p.click('#login .btn'); await p.waitForSelector('#app:not([hidden])');
  gas.mockProps.PIN = '222222'; await refresh();
  await p.waitForSelector('#login:not([hidden])');
  gas.mockProps.PIN = '123456';
  await p.fill('#password', '123456'); await p.click('#login .btn'); await p.waitForSelector('#app:not([hidden])');

  // เปิดใหม่ตอนเน็ตหลุด: บอกสถานะ แล้วกลับมาใช้ต่อได้โดยไม่ต้องใส่รหัสผ่านซ้ำ
  net = 'offline';
  await p.reload(); await waitText('off', /กำลังลองใหม่/); await shot('9-offline'); assert.equal(await p.isVisible('#load'), true);
  net = 'ok'; await p.click('#refresh');
  await p.waitForSelector('#app:not([hidden])');
  assert.equal(await p.isVisible('#off'), false); assert.equal(await p.isVisible('#load'), false);
  // เน็ตหลุดระหว่างใช้: บอกว่าข้อมูลที่เห็นเป็นของเวลาใด และเห็นได้แม้เลื่อนลงไปแล้ว
  net = 'offline'; await p.click('#rows button >> nth=1'); await refresh(); await waitText('off', /ข้อมูลเมื่อ \d\d:\d\d:\d\d น\./);
  await scrolled(); await shot('9-offline-map');
  assert(await p.evaluate(() => scrollY > 50 && document.getElementById('off').getBoundingClientRect().top === 0 && document.getElementById('top').getBoundingClientRect().top === document.getElementById('off').offsetHeight));
  net = 'ok'; await refresh(); await p.waitForSelector('#off', { state: 'hidden' });

  // ยังไม่ได้ใส่ลิงก์ Apps Script: บอกวิธี ไม่ใช่หน้าใส่รหัสผ่านที่กดแล้วไม่ได้ผล
  for (apiUrl of ['', 'https://script.google.com/macros/s/x/dev']) {
    await p.reload();
    assert.equal(await p.isVisible('#setup'), true);
    assert.equal(await p.isVisible('#login'), false);
  }

  // หน้าทดลองไฟล์เดียวเปิดและลงที่นั่งได้
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'seat-')), demo = path.join(tmp, 'demo.html');
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'build-demo.js'), demo]);
    await p.goto('file://' + demo);
    await p.fill('#password', '123456'); await p.click('#login .btn');
    await seat('500-1'); await p.click('#next'); await p.fill('#name', 'ลอง'); await p.click('#formSave');
    await p.waitForSelector('#info[open]');
    assert.equal(await p.isVisible('#demo'), false);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }

  assert.deepEqual(errors, []);
}

(async () => {
  // ปิดเน็ตภายนอกด้วยวิธีนี้ ห้ามใช้ route(): Playwright จะตอบ preflight แทนเซิร์ฟเวอร์ ทำให้ไม่เห็นปัญหา CORS
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  try { await main(browser); console.log('หน้าจอผ่านทั้งหมด'); } finally {
    await browser.close();
    servers.forEach(s => s.close());
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
