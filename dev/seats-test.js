// node dev/seats-test.js [โฟลเดอร์เก็บภาพหน้าจอ]   (ต้องมี Playwright)
// ทดสอบ seats.html (หน้าลูกค้า) ทั้งจอมือถือและจอใหญ่ ต่อกับ Code.gs ตัวจริงบนบริการ Google จำลอง
const { chromium, devices } = require('playwright');
const assert = require('assert'), fs = require('fs'), http = require('http'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8'), shots = process.argv[2];
const api = f => /const API_URL = '([^']*)'/.exec(read(f))[1];
assert.equal(api('seats.html'), api('index.html')); // สองหน้าต้องต่อกับชีตเดียวกัน
// ลิงก์ที่พิมพ์ผิดบ่อยบน Cloudflare ต้องพาไปหน้าที่มีอยู่จริง
const rules = Object.fromEntries(read('_redirects').split('\n').filter(l => l[0] === '/').map(l => l.split(' ')));
assert.equal(rules['/seat'], '/seats');
for (const to of Object.values(rules)) assert(to === '/:splat' || fs.existsSync(path.join(root, (to === '/' ? 'index' : to) + '.html')), 'ไม่มีหน้า ' + to);
// ไฟล์ของหน้าเว็บต้องขึ้น Cloudflare ครบ และไฟล์อื่น (โดยเฉพาะ .git) ต้องไม่ขึ้น
const listed = read('.assetsignore').split('\n').filter(l => l && l[0] !== '#');
assert.equal(listed.shift(), '*');
assert.deepEqual(listed.map(l => l.slice(1)).sort(), fs.readdirSync(root).filter(f => /\.(html|webp|png|jpe?g|svg|ico|css|js)$/.test(f)).sort());

const gas = vm.createContext({ console });
for (const f of ['dev/gas-mock.js', 'Code.gs']) vm.runInContext(read(f), gas);
gas.setupSheets_();
Object.assign(gas.mockProps, { PIN: 'x', SECRET: 'y' });
const run = (action, data) => JSON.parse(gas.doPost({ postData: { contents: JSON.stringify({ action, token: gas.token_(gas.mockProps), data }) } }).text);
// มุมทุกมุมของผัง ใช้ดูว่าทับตรงช่องในภาพ
const corners = ['500-1', '500-13', '500-14', '500-25', '500-26', '500-50', ...['300', '200', '100'].flatMap(z => [1, 25, 26, 50, 151, 175, 176, 200].map(n => z + '-' + n))];
const first = run('save', { req: 'a', name: 'ชื่อลับ', phone: '0899999999', seats: corners });

let net = 'ok';
const listen = h => new Promise(ok => { const s = http.createServer(h).listen(0, '127.0.0.1', () => { s.unref(); ok('http://127.0.0.1:' + s.address().port); }); });
(async () => {
  const exec = await listen((q, r) => {
    let body = '';
    q.on('data', d => { body += d; }).on('end', () => {
      if (q.method !== 'POST') return r.writeHead(405).end();
      if (net === 'offline') return q.socket.destroy();
      const out = net === 'old' ? '{"ok":false,"code":"AUTH","message":"x"}' : gas.doPost({ postData: { contents: body } }).text;
      r.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }).end(out);
    });
  });
  const url = await listen((q, r) => q.url === '/poster.webp' ? r.writeHead(200, { 'Content-Type': 'image/webp' }).end(fs.readFileSync(path.join(root, 'poster.webp')))
    : r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(read('seats.html').replace(/const API_URL = '[^']*'/, `const API_URL = '${exec}'`)));
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  const open = async o => {
    const p = await (await browser.newContext(o)).newPage();
    p.setDefaultTimeout(8000); p.errors = []; p.on('pageerror', e => p.errors.push(e.message));
    await p.goto(url); return p;
  };
  const has = (p, id, s) => p.waitForFunction(([i, t]) => document.getElementById(i).textContent.includes(t), [id, s]);
  const refresh = p => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const shot = (p, n) => shots && p.screenshot({ path: path.join(shots, n + '.png') });

  // Code.gs เก่ายังไม่รู้จักคำสั่งนี้: ต้องไม่แสดงว่าว่างทั้งหมด
  net = 'old';
  const tv = await open({ viewport: { width: 1920, height: 1080 } });
  await has(tv, 'when', 'ยังโหลดข้อมูลไม่ได้');
  assert.equal(await tv.textContent('#sum'), 'กำลังโหลดที่นั่งว่าง…');
  net = 'ok'; await refresh(tv);
  await has(tv, 'sum', `ว่าง ${650 - corners.length} ที่นั่ง`); await shot(tv, 'seats-tv');
  assert.deepEqual((await tv.$$eval('#marks [data-id]', a => a.map(n => n.dataset.id))).sort(), [...corners].sort());
  assert.equal(await tv.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth), true); // เห็นครบในจอเดียว
  assert.doesNotMatch(await tv.content(), /ชื่อลับ|0899999999|B0001/);
  // ตำแหน่งทับ: กลางทุกช่องที่นั่งในภาพต้องเป็นช่องสีขาว และช่องว่างระหว่างที่นั่งต้องไม่ใช่
  const off = await tv.evaluate(async () => {
    const i = new Image(); i.src = 'poster.webp'; await i.decode();
    const c = new OffscreenCanvas(2000, 1125).getContext('2d'); c.drawImage(i, 0, 0);
    return [...document.querySelectorAll('#marks rect')].filter(n => {
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(k => +n.getAttribute(k));
      const white = (a, b) => Math.min(...c.getImageData(Math.round(a), Math.round(b), 1, 1).data.slice(0, 3)) > 170;
      return !white(x + 7, y + 7) || !white(x + w - 7, y + h - 7) || white(x - 2, y + h / 2) || white(x + w + 2, y + h / 2);
    }).map(n => n.dataset.id);
  });
  assert.deepEqual(off, []);

  const m = await open(devices['iPhone 13']);
  await has(m, 'sum', 'ว่าง'); await shot(m, 'seats-phone');
  assert.equal(await m.locator('#rows li').count(), 50);
  assert.equal(await m.locator('#rows li.no').count(), 6);
  await m.click('#zones [data-z="300"]');
  assert.equal(await m.locator('#rows li').count(), 200);
  assert.equal(await m.locator('#rows li.no').count(), 8); await shot(m, 'seats-phone-300');
  assert.equal(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  // แอดมินลงที่นั่งและคืนที่นั่ง หน้านี้ต้องเปลี่ยนตาม
  run('save', { req: 'b', name: 'ข', seats: ['300-60'] }); await refresh(m);
  await m.waitForFunction(() => document.querySelectorAll('#rows li.no').length === 9);
  run('release', { id: first.id, seats: corners }); await refresh(m); await has(m, 'sum', 'ว่าง 649 ที่นั่ง');
  // เน็ตหลุด: เก็บข้อมูลเดิมไว้และบอกว่าไม่ล่าสุด แล้วกลับมาเองได้
  net = 'offline'; await refresh(m); await has(m, 'when', 'เชื่อมต่อไม่ได้ ข้อมูลเมื่อ');
  assert.equal(await m.textContent('#sum'), 'ว่าง 649 ที่นั่ง');
  net = 'ok'; await refresh(m); await has(m, 'when', 'อัปเดต');
  assert.deepEqual([...tv.errors, ...m.errors], []);
  await browser.close(); console.log('หน้าลูกค้าผ่านทั้งหมด');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
