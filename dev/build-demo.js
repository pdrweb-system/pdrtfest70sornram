// node dev/build-demo.js <ไฟล์ปลายทาง>  รวม Index.html + Code.gs + ตัวจำลอง เป็นหน้าทดลองไฟล์เดียว
const fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const seed = `
setupSheets_(); mockProps.PIN='123456'; mockProps.SECRET='demo';
[['สมหญิง ใจดี','',['500-5','500-6','500-7','500-8']],['ลุงชัย','',['300-20','300-21']],
 ['ครูนก','โอน 10:15 น.',['300-76','300-77','300-78','300-79','300-80','300-81']],
 ['ป้าแดง','',['200-12','200-13','200-14']],['น้องฟ้า','',['100-30','100-31']]]
 .forEach((b,i)=>save_({req:'seed'+i,name:b[0],phone:'081-555-010'+i,note:b[1],admin:'ตัวอย่าง',seats:b[2]}));
try{localStorage.removeItem('seat.token')}catch(e){}`;
const note = '<p style="max-width:420px;margin:0 auto;padding:16px 20px 0">หน้าทดลอง ใช้ PIN <b>123456</b> ข้อมูลเป็นตัวอย่างและจะหายเมื่อปิดหน้านี้ ไม่ได้บันทึกลง Google Sheet</p>';
const meta = '<meta name="claude:search" content="หน้าทดลองระบบลงที่นั่งสำหรับแอดมินบนมือถือ เลือกที่นั่งทีละที่หรือเป็นช่วงจากผัง 4 โซน ลงชื่อผู้จอง ค้นหา แก้ไข คืนที่นั่ง และดูยอดรวม หัวสีแดงเข้มขอบทอง ข้อมูลเป็นตัวอย่าง">';
const html = read('../Index.html')
  .replace('</title>', () => '</title>\n' + meta)
  .replace('<title>ระบบลงที่นั่ง<', () => '<title>ทดลองระบบลงที่นั่ง<')
  .replace('<form id="login"', () => '<div id="demo">' + note + '</div>\n<form id="login"')
  .replace('<script>\n{', () => `<style>#login[hidden]{display:none}body:has(#app:not([hidden])) #demo{display:none}</style>
<script>\n${read('gas-mock.js')}\n${read('../Code.gs')}\n${seed}\n</script>\n<script>\n{`);
fs.writeFileSync(process.argv[2], html);
