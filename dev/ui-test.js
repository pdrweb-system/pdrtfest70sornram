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

  const shot = name => shots && p.screenshot({ path: path.join(shots, name + '.png') });
  const text = sel => p.textContent(sel);
  const seat = id => p.click(`.seat[data-id="${id}"]`);
  const zone = id => p.click(`.zones [data-z="${id}"]`);
  const tab = v => p.click(`#nav [data-v=${v}]`);
  const typeRange = async (a, b) => { await p.fill('#from', a); await p.fill('#to', b); await p.click('#range .btn'); };
  const refresh = () => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const waitText = (id, re) => p.waitForFunction(([i, s]) => new RegExp(s).test(document.getElementById(i).textContent), [id, re.source]);
  const infoClosed = () => p.waitForSelector('#info', { state: 'hidden' });

  // เข้าสู่ระบบ
  await p.goto(url);
  assert.equal(await p.locator('#login input').count(), 1); // ช่องรหัสผ่านช่องเดียว
  await p.fill('#password', '111111'); await p.click('#login .btn');
  await waitText('loginErr', /รหัสผ่านไม่ถูกต้อง/); await shot('0-login');
  net = 'private'; await p.click('#login .btn'); await waitText('loginErr', /Anyone/); net = 'ok';
  await p.fill('#password', '123456'); await p.click('#login .btn');
  await p.waitForSelector('#app:not([hidden])');

  // ทีละที่นั่ง
  await seat('500-1'); await seat('500-2'); await seat('500-2');
  assert.equal(await text('#cartSeats'), 'โซน 500: 1');
  await shot('1-single');

  // เป็นช่วง: แตะหัวท้าย / พิมพ์เลข / มีที่นั่งขายแล้วคั่น / ข้ามทางเดิน / เลขเกินโซน
  await zone('300'); await p.click('#m-range');
  await seat('300-10'); await shot('2-range'); await seat('300-15');
  assert.match(await text('#cartSeats'), /300: 10–15$/);
  await typeRange('18', '23');
  assert.match(await text('#toast'), /ขายแล้ว: 20–21/);
  assert.match(await text('#cartSeats'), /300: 10–15$/);
  await typeRange('28', '24');
  assert.match(await text('#toast'), /ทางเดินกลาง/);
  assert.match(await text('#cartSeats'), /10–15, 24–28$/);
  await typeRange('201', '202');
  assert.match(await text('#toast'), /1–200/);

  // แอดมินอีกคนลงที่นั่งที่กำลังเลือกอยู่
  gas.save_({ req: 'other1', name: 'อื่น', seats: ['300-28'] });
  await refresh(); await waitText('cartSeats', /24–27$/);

  // ต้องมีชื่อ / ชนกันตอนบันทึก / ชีตมีปัญหา / คำตอบหายแล้วกดซ้ำต้องไม่เกิดรายการซ้ำ
  await p.click('#next'); await p.click('#formSave');
  assert.match(await text('#formErr'), /ใส่ชื่อ/);
  await p.fill('#name', '<b>ทดสอบ</b>'); await p.fill('#phone', '0815550199'); await shot('3-form');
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
  await shot('4-saved');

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
  await p.click('text=เสร็จสิ้น');
  assert.equal(await p.isVisible('#cart'), false);

  // คำตอบหาย แต่รอบอัปเดตถัดไปเห็นว่าบันทึกแล้ว
  await zone('200'); await p.click('#m-one'); await seat('200-50'); await p.click('#next');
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
  await waitText('formErr', /เปิดไฟล์นี้ไม่ได้/);
  await p.setInputFiles('#slipFile', png); await p.waitForSelector('#slipHas:not([hidden])');
  assert.equal(await text('#formErr'), '');
  await p.click('#slipDel'); assert.equal(await p.isVisible('#slipPick'), true);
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
  await seat('200-61'); await p.click('#next'); assert.equal(await p.isVisible('#slipHas'), false); await p.click('#formBack');
  await p.click('#clear');

  // ค้นหา แก้ไข คืนบางที่นั่ง ยกเลิกทั้งหมด
  await tab('list'); await shot('5-list');
  await p.fill('#q', '<b>ทดสอบ</b>'); assert.equal(await p.locator('.item').count(), 1);
  await p.click('.item'); await p.click('text=แก้ไขข้อมูล');
  assert.equal(await p.inputValue('#phone'), '0815550199');
  await p.fill('#name', 'สมปอง'); await p.click('#formSave');
  await p.waitForSelector('#info[open] h2:text("สมปอง")');
  // เลือกที่นั่งอย่างเดียวต้องยังไม่คืน ต้องกดยืนยันก่อน
  await p.click('#info .danger');
  assert.equal(await p.isDisabled('text=เลือกที่นั่งที่จะคืนก่อน'), true);
  await p.click('.chips [data-id="500-1"]'); await shot('6-release');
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
  await tab('sum'); await shot('7-summary');
  const total = books().slice(1).filter(r => r[8] === 'ใช้งาน').reduce((t, r) => t + r[6], 0);
  assert.equal(await text('.total b'), total.toLocaleString('en-US') + ' บาท');

  // ไม่มีหน้าไหนล้นจอแนวนอน
  for (const width of [360, 760]) {
    await p.setViewportSize({ width, height: 800 });
    for (const v of ['sum', 'list', 'map']) {
      await tab(v);
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), v + ' ล้นจอที่ ' + width);
    }
  }
  await shot('8-wide');

  // ออกจากระบบระหว่างกำลังอัปเดต ผังต้องไม่เด้งกลับมา
  await p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); document.getElementById('logout').click(); });
  await p.waitForTimeout(400);
  assert.equal(await p.isVisible('#app'), false);
  assert.equal(await p.isVisible('#login'), true);

  // เปลี่ยนรหัสผ่านแล้วเครื่องที่ค้างอยู่ต้องเข้าใหม่
  await p.fill('#password', '123456'); await p.click('#login .btn'); await p.waitForSelector('#app:not([hidden])');
  gas.mockProps.PIN = '222222'; await refresh();
  await p.waitForSelector('#login:not([hidden])');
  gas.mockProps.PIN = '123456';
  await p.fill('#password', '123456'); await p.click('#login .btn'); await p.waitForSelector('#app:not([hidden])');

  // เปิดใหม่ตอนเน็ตหลุด: บอกสถานะ แล้วกลับมาใช้ต่อได้โดยไม่ต้องใส่รหัสผ่านซ้ำ
  net = 'offline';
  await p.reload(); await waitText('off', /กำลังลองใหม่/); await shot('9-offline');
  net = 'ok'; await refresh();
  await p.waitForSelector('#app:not([hidden])');
  assert.equal(await p.isVisible('#off'), false);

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
