// จำลองบริการของ Google เท่าที่ Code.gs ใช้ สำหรับทดสอบและทำหน้าตัวอย่าง (ไม่ต้องนำไปใส่ใน Apps Script)
(function (g) {
  function Sheet() { this.cells = []; this.max = 1000; }
  const parse = v => typeof v === 'string' && v[0] === "'" ? v.slice(1) : v;
  Sheet.prototype = {
    getLastRow() { return this.cells.length; },
    getMaxColumns() { return 26; },
    getMaxRows() { return this.max; },
    getLastColumn() { return Math.max(0, ...this.cells.map(r => r.length)); },
    deleteRow(r) {
      if (this.max <= 2) throw new Error('Sorry, it is not possible to delete all non-frozen rows.');
      this.cells.splice(r - 1, 1); this.max--;
    },
    deleteColumn(c) { this.cells.forEach(r => r.splice(c - 1, 1)); },
    insertRowsAfter(at, n) { this.max += n; },
    setFrozenRows() {}, hideColumns() {}, setColumnWidth() {},
    getRange(r, c, nr = 1, nc = 1) {
      if (r + nr - 1 > this.max) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
      const cells = this.cells;
      const range = {
        getValues: () => Array.from({ length: nr }, (_, i) =>
          Array.from({ length: nc }, (_, j) => (cells[r - 1 + i] || [])[c - 1 + j] ?? '')),
        setValues(v) {
          if (v.length !== nr || v.some(x => x.length !== nc)) throw new Error('range size mismatch');
          v.forEach((row, i) => row.forEach((x, j) => {
            while (cells.length < r + i) cells.push([]);
            cells[r - 1 + i][c - 1 + j] = parse(x);
          }));
          return range;
        },
        setValue: v => range.setValues([[v]]),
        copyTo: to => to.paste(range.getValues()), // คัดลอกค่าตรงๆ ไม่ตีความใหม่ เริ่มที่มุมซ้ายบนของปลายทาง
        paste: v => v.forEach((row, i) => {
          while (cells.length < r + i) cells.push([]);
          row.forEach((x, j) => { cells[r - 1 + i][c - 1 + j] = x; });
        }),
      };
      ['setNumberFormat', 'setFontWeight', 'setBackground', 'setFontColor'].forEach(k => { range[k] = () => range; });
      return range;
    },
  };
  const sheets = {}, props = {}, cache = {};
  g.mockSheets = sheets; g.mockProps = props; g.mockPropCalls = 0; g.mockLocked = false;
  g.SpreadsheetApp = {
    getActiveSpreadsheet: () => ({
      setSpreadsheetTimeZone() {},
      getSheetByName: n => sheets[n] || null,
      getNumSheets: () => Object.keys(sheets).length,
      insertSheet: n => (sheets[n] = new Sheet()),
    }),
    getUi: () => g.mockUi,
    flush() {},
  };
  g.PropertiesService = { getScriptProperties: () => ({
    getProperty: k => (g.mockPropCalls++, props[k] ?? null),
    getProperties: () => (g.mockPropCalls++, { ...props }),
    setProperty: (k, v) => { g.mockPropCalls++; props[k] = v; },
  }) };
  g.CacheService = { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) };
  g.LockService = { getScriptLock: () => ({ tryLock: () => !g.mockLocked && (g.mockLocked = true), releaseLock() { g.mockLocked = false; } }) };
  g.Utilities = {
    base64Decode: s => s, base64Encode: s => s, // จำลองไบต์ด้วยข้อความ base64 ตรงๆ
    newBlob: (bytes, type, name) => ({ type, name, getBytes: () => bytes }),
    getUuid: () => 'uuid' + Math.random(),
    computeHmacSha256Signature: (v, k) => 'mock:' + v + ':' + k,
    base64EncodeWebSafe: s => s,
    formatDate(d) {
      const p = n => String(n).padStart(2, '0');
      const t = new Date(d.getTime() + 7 * 3600e3);
      return `${t.getUTCDate()}/${t.getUTCMonth() + 1}/${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`;
    },
  };
  const files = {}, folders = {};
  g.mockFiles = files; g.mockFolders = folders;
  const need = (o, id) => { if (!o[id]) throw new Error('No item with the given ID could be found.'); return o[id]; };
  g.DriveApp = {
    getFileById: id => need(files, id),
    getFolderById: id => need(folders, id),
    createFolder(name) {
      const id = 'mockFolder' + String(Object.keys(folders).length).padStart(25, '0');
      return (folders[id] = {
        name, trashed: false, getId: () => id, isTrashed() { return this.trashed; },
        createFile(blob) {
          const f = 'mockFile' + String(Object.keys(files).length).padStart(25, '0');
          return (files[f] = { name: blob.name, folder: id, trashed: false, getBlob: () => blob,
            getUrl: () => `https://drive.google.com/file/d/${f}/view?usp=drivesdk`, setTrashed(t) { this.trashed = t; return this; } });
        },
      });
    },
  };
  g.ContentService = {
    MimeType: { JSON: 'application/json' },
    createTextOutput: text => ({ text, type: 'text/plain', setMimeType(t) { this.type = t; return this; } }),
  };
})(globalThis);
