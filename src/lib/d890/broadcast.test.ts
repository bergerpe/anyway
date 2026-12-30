import { describe, expect, it } from 'vitest';
import { MemoryImage, parseBackup } from './backup';
import { decodeExtras } from './extras';
import { AM_TABLE, FM_TABLE, applyAm, applyFm } from './broadcast';
import { SLOT } from './configwrite';
import { applyAllSettings, defaultSettings, settingsTables } from './settingswrite';
import round6 from './fixtures/round6-backup.json?raw';

const r6 = new MemoryImage(parseBackup(round6).regions);
const slot = (addr: number, parts: [number, number][]) => {
  const t = new Uint8Array(SLOT).fill(0xff);
  for (const [o, n] of parts) t.set(r6.read(addr + o, n)!, o);
  return t;
};
const fmOld = () => slot(FM_TABLE, [[0, 0x2000], [0x2040, 0x20]]);
const amOld = () => {
  const t = slot(AM_TABLE, [[0, 0x4000], [0x4200, 0x20]]);
  // AM zone 1 as in the radio (round 21)
  const z = new Uint8Array(0x80).fill(0xff);
  [...'AM ZONE 1'].forEach((c, i) => { z[i * 2] = c.charCodeAt(0); z[i * 2 + 1] = 0; });
  z.fill(0, 0x12, 0x22);
  for (let i = 0; i < 10; i++) { z[0x22 + i * 2] = i; z[0x23 + i * 2] = 0; }
  z.fill(0, 0x62, 0x80);
  t.set(z, 0x8000);
  return t;
};
const image = (m: Map<number, Uint8Array>) => new MemoryImage([...m].map(([addr, data]) => ({ addr, data })));

describe('UKW und Flugfunk', () => {
  it('UKW-Sender: Bytes wie Runde 6 (99,0 MHz „OE3“), alle im Suchlauf', () => {
    const t = applyFm(fmOld(), [{ mhz: 99, name: 'OE3' }, { mhz: 88.6, name: 'Radio Salzburg' }]);
    expect([...t.subarray(0, 0x0a)]).toEqual([0x00, 0x99, 0x00, 0x00, 0x4f, 0, 0x45, 0, 0x33, 0]);
    const x = decodeExtras(image(new Map([[FM_TABLE, t]])));
    expect(x.fm).toEqual([
      { number: 1, mhz: 99, name: 'OE3', scan: true },
      { number: 2, mhz: 88.6, name: 'Radio Salzburg', scan: true },
    ]);
    expect(t.subarray(100 * 0x40 - 0x40, 100 * 0x40).every((b) => b === 0xff)).toBe(true); // old position 100 cleared
  });

  it('Flugfunk mit 8,33-kHz-Kanal, AM-Zone mit allen Frequenzen', () => {
    const t = applyAm(amOld(), [{ mhz: 121.5, name: 'NOTFREQUENZ' }, { mhz: 118.105, name: 'SZG TWR' }]);
    const x = decodeExtras(image(new Map([[AM_TABLE, t]])));
    expect(x.am).toEqual([{ number: 1, mhz: 121.5, name: 'NOTFREQUENZ' }, { number: 2, mhz: 118.105, name: 'SZG TWR' }]);
    expect([...t.subarray(0x8020, 0x8028)]).toEqual([0, 0, 0, 0, 1, 0, 0xff, 0xff]);
    expect([...t.subarray(0x8062, 0x8080)].every((b) => b === 0)).toBe(true); // the rest of the zone stays
  });

  it('aus: nur die Einstellungs-Tabelle; an mit leerer UKW-Liste: UKW bleibt', () => {
    const s = defaultSettings();
    expect(settingsTables(s)).toEqual([0x03500000]);
    s.broadcast.enabled = true;
    expect(settingsTables(s)).toEqual([0x03500000, AM_TABLE]);
    const settings = new Uint8Array(SLOT);
    const out = applyAllSettings(new Map([[0x03500000, settings], [AM_TABLE, amOld()]]), s);
    expect([...out.keys()]).toEqual([0x03500000, AM_TABLE]);
    expect(out.get(0x03500000)![0x2b]).toBe(1);
  });

  it('lehnt falsche Frequenzen ab', () => {
    expect(() => applyFm(fmOld(), [{ mhz: 145.5, name: 'x' }])).toThrow(/UKW/);
    expect(() => applyAm(amOld(), [{ mhz: 145.5, name: 'x' }])).toThrow(/Flugfunk/);
    expect(() => applyAm(amOld(), [])).toThrow(/Mindestens/);
  });
});
