// Zum Testen der Browser-App ohne Funkgerät, z. B. per Playwright addInitScript. Ersetzt navigator.serial.
// Simuliertes AT-D890UV für Web Serial (nur Test). Übernimmt Geschriebenes erst bei END,
// Eine beschriebene Tabelle enthält danach nur das Geschriebene (Reserveplatz wird vorher gelöscht).
(() => {
  const mem = new Map(); // addr -> Uint8Array(16)
  window.__fake = { mem, log: [], sessions: 0 };
  const hdr = new Uint8Array(16).fill(0xff); hdr.set([2,0,0,0,0x70,0,0x90,7]); mem.set(0x07000000, hdr);
  function makePort() {
    let pending = new Map(), inbuf = [], ctrl;
    const readable = new ReadableStream({ start(c) { ctrl = c; } });
    const reply = (arr) => ctrl.enqueue(new Uint8Array(arr));
    const handle = () => {
      for (;;) {
        if (!inbuf.length) return;
        const s = String.fromCharCode(...inbuf.slice(0, 7));
        if (s === 'PROGRAM') { inbuf.splice(0, 7); window.__fake.sessions++; reply([0x51,0x58,6]); continue; }
        if (s.startsWith('END') && inbuf.length >= 3) { inbuf.splice(0, 3);
          // Wie das echte Gerät: Reserveplatz gelöscht, nur Geschriebenes übernommen – je beschriebener Tabelle
          const tables = new Set([...pending.keys()].map((a) => a - (a % 0x80000)));
          for (const t of tables) { for (const a of [...mem.keys()]) if (a >= t && a < t + 0x40000) mem.delete(a); }
          for (const [a, d] of pending) mem.set(a, d);
          pending = new Map(); reply([6]); setTimeout(() => { try { ctrl.close(); } catch { /* schon getrennt */ } }, 10); continue; }
        if (inbuf[0] === 2) { inbuf.shift(); reply([0x49,0x44,0x38,0x39,0x30,0x55,0x56,0,3,0x56,0x31,0x30,0x30,0,0,6]); continue; }
        if (inbuf[0] === 0x52 && inbuf.length >= 6) {
          const c = inbuf.splice(0, 6); const a = ((c[1]<<24)|(c[2]<<16)|(c[3]<<8)|c[4])>>>0, n = c[5];
          const data = []; for (let o = 0; o < n; o += 16) { const b = mem.get(a+o) || new Uint8Array(16).fill(0xff); data.push(...b.subarray(0, Math.min(16, n-o))); }
          const body = [c[1],c[2],c[3],c[4],n,...data]; reply([0x57,...body, body.reduce((x,y)=>x+y,0)&255, 6]); continue; }
        if (inbuf[0] === 0x57 && inbuf.length >= 24) {
          const c = inbuf.splice(0, 24); const a = ((c[1]<<24)|(c[2]<<16)|(c[3]<<8)|c[4])>>>0;
          const ok = (c.slice(1,22).reduce((x,y)=>x+y,0)&255) === c[22];
          if (ok) pending.set(a, new Uint8Array(c.slice(6,22))); window.__fake.log.push(a); reply([ok?6:0x15]); continue; }
        return;
      }
    };
    const writable = new WritableStream({ write(chunk) { inbuf.push(...chunk); handle(); } });
    return { open: async () => {}, close: async () => {}, readable, writable, getInfo: () => ({ usbVendorId: 0x0483, usbProductId: 0x5740 }) };
  }
  Object.defineProperty(navigator, 'serial', { value: { requestPort: async () => makePort(), getPorts: async () => [] } });
})();
