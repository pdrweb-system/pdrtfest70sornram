// จำลองบริการของ Google เท่าที่ Code.gs ใช้ สำหรับทดสอบและทำหน้าตัวอย่าง (ไม่ต้องนำไปใส่ใน Apps Script)
(function (g) {
  function Sheet() { this.cells = []; }
  const parse = v => typeof v === 'string' && v[0] === "'" ? v.slice(1) : v;
  Sheet.prototype = {
    getLastRow() { return this.cells.length; },
    setFrozenRows() {}, hideColumns() {}, setColumnWidth() {},
    getRange(r, c, nr = 1, nc = 1) {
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
      };
      ['setNumberFormat', 'setFontWeight', 'setBackground', 'setFontColor'].forEach(k => { range[k] = () => range; });
      return range;
    },
  };
  const sheets = {}, props = {}, cache = {};
  g.mockSheets = sheets; g.mockProps = props;
  g.SpreadsheetApp = {
    getActiveSpreadsheet: () => ({
      setSpreadsheetTimeZone() {},
      getSheetByName: n => sheets[n] || null,
      insertSheet: n => (sheets[n] = new Sheet()),
    }),
    getUi() { throw new Error('Cannot call SpreadsheetApp.getUi() from this context.'); },
    flush() {},
  };
  g.PropertiesService = { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) };
  g.CacheService = { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) };
  g.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) };
  g.Utilities = {
    computeHmacSha256Signature: (v, k) => 'mock:' + v + ':' + k,
    base64EncodeWebSafe: s => s,
    formatDate(d) {
      const p = n => String(n).padStart(2, '0');
      const t = new Date(d.getTime() + 7 * 3600e3);
      return `${t.getUTCDate()}/${t.getUTCMonth() + 1}/${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`;
    },
  };
  // google.script.run: ส่งค่าผ่าน JSON เหมือนของจริง (Date ส่งผ่านไม่ได้)
  function runner(ok, bad) {
    return new Proxy({}, {
      get(_, name) {
        if (name === 'withSuccessHandler') return f => runner(f, bad);
        if (name === 'withFailureHandler') return f => runner(ok, f);
        return (...args) => setTimeout(() => {
          if (g.mockOffline) return bad && bad(new Error('offline'));
          let res;
          try { res = JSON.parse(JSON.stringify(g[name](...JSON.parse(JSON.stringify(args))))); } catch (e) { return bad && bad(e); }
          if (g.mockLoseReply) { g.mockLoseReply = false; return bad && bad(new Error('reply lost')); }
          ok && ok(res);
        }, 120);
      },
    });
  }
  g.google = { script: { run: runner() } };
})(globalThis);
