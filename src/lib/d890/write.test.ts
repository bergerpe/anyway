/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { checksum, encodeWrite } from '../radio/protocol';
import { MemoryImage, parseBackup } from './backup';
import { ADDR, decodeContacts } from './codeplug';
import { CONTACT_SECTION, contactDataAddr, contactRecord } from './contacts';
import { checkRegions, contactRegions, isReserveSlot, readRegions, verifyRegions, writeRegions, type BlockDevice } from './write';
import round2 from './fixtures/round2-backup.json?raw';

const bytes = (s: string) => new Uint8Array(s.trim().split(/\s+/).map((x) => parseInt(x, 16)));

/**
 * Simuliertes Funkgerät mit dem Verhalten aus den Schreibtests: Schreiben landet in einem Puffer,
 * übernommen wird erst bei `end()` – und nur Bereiche, die lückenlos ab einer Tabellen-Startadresse geschrieben wurden.
 */
class FakeRadio implements BlockDevice {
  mem = new Map<number, Uint8Array>();
  pending = new Map<number, Uint8Array>();
  log: string[] = [];
  constructor(private tableStarts: number[]) {}
  async readBlock(addr: number, len = 16) {
    this.log.push(`R ${addr.toString(16)}`);
    const out = new Uint8Array(len).fill(0xff);
    for (let o = 0; o < len; o += 16) {
      const b = this.mem.get(addr + o);
      if (b) out.set(b.subarray(0, Math.min(16, len - o)), o);
    }
    return out;
  }
  async writeBlock(addr: number, data: Uint8Array) {
    this.log.push(`W ${addr.toString(16)}`);
    this.pending.set(addr, data.slice());
  }
  end() {
    for (const start of this.tableStarts) {
      if (!this.pending.has(start)) continue; // nicht ab Tabellenanfang → verworfen
      for (let a = start; this.pending.has(a); a += 16) this.mem.set(a, this.pending.get(a)!);
    }
    this.pending.clear();
  }
}

describe('Schreibbefehl', () => {
  it('entspricht dem Mitschnitt der Original-Software', () => {
    // erster Schreibbefehl aus d890/runde-7-mitschnitt (Kanal 1, Bytes 0–15)
    const data = bytes('43 55 25 00 00 00 00 00 1c 8a 15 15 ec 03 13 00');
    expect(encodeWrite(0x01000000, data)).toEqual(bytes('57 01 00 00 00 10 43 55 25 00 00 00 00 00 1c 8a 15 15 ec 03 13 00 a0 06'));
    expect(checksum(bytes('01 00 00 00 10'))).toBe(0x11);
    expect(() => encodeWrite(0x01000008, data)).toThrow(RangeError);
    expect(() => encodeWrite(0x01000000, data.subarray(0, 8))).toThrow(RangeError);
  });
});

describe('Bereiche schreiben', () => {
  it('erkennt Reserveplätze', () => {
    expect(isReserveSlot(0x01000000)).toBe(false);
    expect(isReserveSlot(0x01040000)).toBe(true);
    expect(isReserveSlot(0x00fc0000)).toBe(false); // unterhalb der Tabellen
    expect(isReserveSlot(0x07900000)).toBe(false);
    expect(isReserveSlot(0x07940000)).toBe(true);
    expect(() => checkRegions([{ addr: 0x01040000, data: new Uint8Array(16) }])).toThrow(/Reserveplatz/);
    expect(() => checkRegions([{ addr: 0x0793fff0, data: new Uint8Array(32) }])).toThrow(/Reserveplatz/);
    expect(() => checkRegions([{ addr: 0x01000008, data: new Uint8Array(16) }])).toThrow(/ausgerichtet/);
  });

  it('liest vorher 0x04F80020 und schreibt jeden Bereich lückenlos ab seinem Anfang', async () => {
    const dev = new FakeRadio([0x01000000]);
    const data = new Uint8Array(48).map((_, i) => i);
    await writeRegions(dev, [{ addr: 0x01000000, data }]);
    expect(dev.log).toEqual(['R 4f80020', 'W 1000000', 'W 1000010', 'W 1000020']);
    expect(await verifyRegions(dev, [{ addr: 0x01000000, data }])).toBe(0x01000000); // vor END: alter Stand
    dev.end();
    expect(await verifyRegions(dev, [{ addr: 0x01000000, data }])).toBeNull();
  });

  it('bricht ab, wenn das Signal gesetzt ist', async () => {
    const ctl = new AbortController();
    ctl.abort();
    await expect(writeRegions(new FakeRadio([]), [{ addr: 0x01000000, data: new Uint8Array(16) }], undefined, ctl.signal)).rejects.toThrow(/Abgebrochen/);
  });

  it('liest den alten Stand für die Rückgängig-Datei', async () => {
    const dev = new FakeRadio([0x01000000]);
    dev.mem.set(0x01000000, new Uint8Array(16).fill(7));
    const [old] = await readRegions(dev, [{ addr: 0x01000000, data: new Uint8Array(32) }]);
    expect([...old.data.subarray(0, 16)]).toEqual(Array(16).fill(7));
    expect([...old.data.subarray(16)]).toEqual(Array(16).fill(0xff));
  });
});

describe('Kontakte schreiben', () => {
  const contacts = [
    { id: 2320002, callsign: 'OE2TSU', name: 'Test Zwei' },
    { id: 2320001, callsign: 'OE2TST', name: 'Test Eins', city: 'Salzburg' },
  ];

  it('erzeugt genau die Bereiche, die die Original-Software geschrieben hat (Mitschnitt Runde 7)', () => {
    const mem = new MemoryImage(parseBackup(round2).regions);
    const regions = contactRegions(contacts);
    expect(regions.map((r) => [r.addr, r.data.length])).toEqual([
      [ADDR.contactHeader, 0x10], [ADDR.contactIndex, 0x10], [ADDR.contactData, 0x110],
    ]);
    for (const r of regions) expect([...r.data]).toEqual([...mem.read(r.addr, r.data.length)!]);
  });

  it('kommt über das simulierte Funkgerät lesbar an', async () => {
    const dev = new FakeRadio([ADDR.contactHeader, ADDR.contactIndex, ADDR.contactData]);
    const regions = contactRegions(contacts);
    await writeRegions(dev, regions);
    dev.end();
    const back = new MemoryImage(await readRegions(dev, regions));
    expect(decodeContacts(back).map((c) => c.callsign)).toEqual(['OE2TST', 'OE2TSU']);
  });

  // 3000 Kontakte zu je ~76 Bytes: mehr als ein Abschnitt (200 000 Bytes).
  const many = Array.from({ length: 3000 }, (_, i) => ({ id: 2320000 + i, callsign: `OE${i}`, name: 'Ein Name', city: 'Salzburg', country: 'Austria' }));

  it('teilt große Listen in Abschnitte zu 200 000 Bytes (Runde 9)', async () => {
    const regions = contactRegions(many);
    const total = regions.slice(2).reduce((s, r) => s + r.data.length, 0);
    expect(regions.map((r) => r.addr)).toEqual([ADDR.contactHeader, ADDR.contactIndex, 0x07900000, 0x07980000]);
    expect(regions[2].data.length).toBe(CONTACT_SECTION);
    expect(() => checkRegions(regions)).not.toThrow();
    // Kopf: echte Endadresse im zweiten Abschnitt
    const dataLen = new DataView(regions[0].data.buffer).getUint32(4, true);
    expect(dataLen).toBeGreaterThan(0x07980000);
    expect(contactDataAddr(CONTACT_SECTION + 5)).toBe(0x07980005);
    expect(total % 16).toBe(0);

    const dev = new FakeRadio(regions.map((r) => r.addr));
    await writeRegions(dev, regions);
    dev.end();
    const back = decodeContacts(new MemoryImage(await readRegions(dev, regions)));
    expect(back.length).toBe(many.length);
    expect(back.map((c) => c.callsign)).toEqual(many.map((c) => c.callsign)); // auch der über die Grenze laufende Datensatz
  });

  it('teilt den Index in Abschnitte zu 32 000 Einträgen und schreibt über 0x08000000 hinaus (Runde 10)', async () => {
    const big = Array.from({ length: 70000 }, (_, i) => ({ id: 2000000 + i, callsign: `X${i}`, name: 'Ein recht langer Name', city: 'Irgendwo', country: 'Europe' }));
    const regions = contactRegions(big);
    const idx = regions.filter((r) => r.addr >= 0x07080000 && r.addr < 0x07900000);
    expect(idx.map((r) => [r.addr, r.data.length])).toEqual([[0x07080000, 256000], [0x07100000, 256000], [0x07180000, 6000 * 8]]);
    expect(regions.at(-1)!.addr).toBeGreaterThanOrEqual(0x08000000);
    expect(() => checkRegions(regions)).not.toThrow();
    const back = decodeContacts(new MemoryImage(regions));
    expect(back.length).toBe(70000);
    expect([back[0].callsign, back[32000].callsign, back[69999].callsign]).toEqual(['X0', 'X32000', 'X69999']);
    expect(() => contactRegions(Array.from({ length: 500001 }, (_, i) => ({ id: 1000000 + i, callsign: 'X' })))).toThrow(/500 000/);
  });

  // Europa-Liste, wie die Original-Software sie geschrieben hat (Mitschnitt Runde 10, nur lokal vorhanden).
  const r10 = '../d890/runde-10/writes.json', r10csv = '../d890/runde-10/DMRDigitalContactList-Europa.CSV';
  it.skipIf(!existsSync(r10) || !existsSync(r10csv))('schreibt 116 236 Kontakte byte-gleich wie die Original-Software', () => {
    const text = new TextDecoder('windows-1252').decode(readFileSync(r10csv));
    const cells = (line: string) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1].replace(/""/g, '"'));
    const list = text.split('\r\n').slice(1).filter(Boolean).map(cells)
      .map(([, id, callsign, name, city, state, country]) => ({ id: Number(id), callsign, name, city, state, country }));
    expect(list.length).toBe(116236);
    const cps: Record<string, string> = JSON.parse(readFileSync(r10, 'utf8'));
    let blocks = 0;
    for (const r of contactRegions(list)) {
      for (let o = 0; o < r.data.length; o += 16, blocks++) {
        const want = cps['0x' + (r.addr + o).toString(16)];
        if (want !== Buffer.from(r.data.subarray(o, o + 16)).toString('hex')) throw new Error(`Abweichung bei 0x${(r.addr + o).toString(16)}`);
      }
    }
    expect(blocks).toBe(Object.keys(cps).length);
  });

  // Stand, den die Original-Software in Runde 9 geschrieben hat (nur lokal vorhanden, nicht im Repo).
  const cps = '../d890/runde-9/nachher.json';
  it.skipIf(!existsSync(cps))('liest den Stand der Original-Software (Runde 9) und rechnet das Ende wie sie', () => {
    const mem = new MemoryImage(parseBackup(readFileSync(cps, 'utf8')).regions);
    const read = decodeContacts(mem);
    expect(read.length).toBe(2706);
    // Die Original-Software hatte nur 200 000 Bytes gelesen; den Rest schrieb sie als leere Einträge mit ID 0 zurück.
    expect(read.filter((c) => c.id === 0).length).toBe(257);
    expect(read.find((c) => c.id === 2320006)?.city).toBe('Klagenfurt am W');
    const len = read.reduce((s, c) => s + contactRecord(c).length, 0);
    const head = mem.read(ADDR.contactHeader, 8)!;
    expect(new DataView(head.buffer, head.byteOffset).getUint32(4, true)).toBe(contactDataAddr(len)); // 0x0798121A
    // Hier füllte die Original-Software bis zur nächsten 0x100-Grenze + 0x10 auf, in Runde 10 bis 16er-Grenze + 0xA0 –
    // die Regel ist offen; Anyway folgt Runde 10 (byte-gleich geprüft). Die Nullen liegen hinter dem Ende im Kopf.
    const padded = len + (-len & 0xff) + 0x10;
    expect(mem.read(contactDataAddr(padded) - 1, 2)).toEqual(new Uint8Array([0, 0xff]));
  });
});
