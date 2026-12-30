import { describe, expect, it } from 'vitest';
import { MemoryImage, parseBackup } from './backup';
import { decodeSettings } from './settings';
import { applySettings, defaultSettings } from './settingswrite';
import { SLOT } from './configwrite';
import round5 from './fixtures/round5-backup.json?raw';

const r5 = new MemoryImage(parseBackup(round5).regions);
const table = () => {
  const t = new Uint8Array(SLOT).fill(0xff);
  t.set(r5.read(0x03500000, 0x160)!, 0);
  t.set(r5.read(0x03500900, 0x60)!, 0x900);
  return t;
};

describe('Einstellungen: Anzeige', () => {
  it('setzt Paket „Klar“ und die Vorschläge', () => {
    const old = table();
    const t = applySettings(old, defaultSettings());
    expect([t[0xe3], t[0x109], t[0x10d], t[0x10e]]).toEqual([6, 6, 2, 2]); // channel white, zone yellow
    expect([t[0xc0], t[0x26], t[0x27], t[0xe0], t[0xe5], t[0x14d], t[0x2d], t[0x01], t[0x51], t[0x4d], t[0xaf], t[0x110] & 7])
      .toEqual([0, 2, 7, 5, 5, 0, 1, 0, 1, 2, 1, 7]);
  });

  it('ändert sonst nichts', () => {
    const old = table();
    const t = applySettings(old, defaultSettings());
    const touched = new Set([0x06, 0x28, 0x105, 0x30, 0x03, 0x0b, ...Array.from({ length: 0x40 }, (_, i) => 0x900 + i), 0x09, 0x0a, 0x08, 0x04, 0x10b, 0x2e, 0x10c, 0x49, 0x17, 0x18, 0x106, 0x00, 0x39, 0x31, 0x111, 0x36, 0x29, 0x2f, 0x3b, 0x52, 0x0f, 0x113, 0x147, 0x148, 0x149, 0x02, 0x10, 0x11, 0x12, 0x13, 0x14, 0x3c, 0x3e, 0x3f, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x01, 0x26, 0x27, 0x2d, 0x4d, 0x51, 0xaf, 0xbc, 0xc0, 0xe0, 0xe3, 0xe5, 0x109, 0x10d, 0x10e, 0x110, 0x14d, 0xb1]);
    for (let i = 0; i < SLOT; i++) if (!touched.has(i) && t[i] !== old[i]) throw new Error(`0x${i.toString(16)} geändert`);
    expect(old).toEqual(table());
  });

  it('Nacht-Paket: Standby-Schrift orange', () => {
    const s = defaultSettings();
    s.display.colors = 'night';
    expect(applySettings(table(), s)[0xc0]).toBe(2);
    expect(applySettings(table(), s)[0xbc]).toBe(0); // call sign orange
  });

  it('Rufzeichenfarbe: Klar gelb, Werkseinstellung rot (Runde 34)', () => {
    const s = defaultSettings();
    s.display.colors = 'clear';
    expect(applySettings(table(), s)[0xbc]).toBe(2);
    s.display.colors = 'factory';
    expect(applySettings(table(), s)[0xbc]).toBe(1);
  });

  it('Tasten wie besprochen, Fernfunktionen aus (Werte aus Runde 16/19)', () => {
    const t = applySettings(table(), defaultSettings());
    expect([...t.subarray(0x10, 0x15)]).toEqual([18, 51, 2, 19, 8]);
    expect([...t.subarray(0x41, 0x46)]).toEqual([10, 17, 48, 29, 4]);
    expect([t[0x46], t[0x02], t[0x3c], t[0x3e], t[0x3f]]).toEqual([0, 0, 0, 0, 0]);
  });

  it('Töne und Lautstärke (Werte wie in der Original-Software, Runde 19 gelesen)', () => {
    const t = applySettings(table(), defaultSettings());
    expect([t[0x00], t[0x39], t[0x31], t[0x111], t[0x36], t[0x29], t[0x2f], t[0x3b], t[0x52], t[0x0f], t[0x113], t[0x147], t[0x148], t[0x149]])
      .toEqual([0, 0, 1, 0, 0, 1, 1, 3, 3, 5, 5, 1, 0, 0]);
  });

  it('Funkbetrieb: Werkswerte außer TX Power AGC und Digital Monitor (Runde 19 gelesen)', () => {
    const t = applySettings(table(), defaultSettings());
    expect([t[0x09], t[0x0a], t[0x08], t[0x04], t[0x10b], t[0x2e], t[0x10c], t[0x49], t[0x17], t[0x18], t[0x106]])
      .toEqual([1, 1, 5, 4, 1, 2, 0, 0, 1, 2, 25]);
  });

  it('Einschalten, GPS (Runde 20: GPS 0x28, UTC+1 = 14), Strom sparen', () => {
    const t = applySettings(table(), defaultSettings('oe2pdr'));
    expect([t[0x06], t[0x28], t[0x105], t[0x30], t[0x03], t[0x0b]]).toEqual([2, 1, 0, 14, 0, 1]);
    const mem = new MemoryImage([{ addr: 0x03500000, data: t.subarray(0, 0x160) }, { addr: 0x03500900, data: t.subarray(0x900, 0x960) }]);
    expect(decodeSettings(mem)!.powerOnText).toEqual(['OE2PDR', '']);
    const s = defaultSettings();
    s.startup.text = ['Grüße', ''];
    expect(() => applySettings(table(), s)).toThrow(/Umlaute/);
  });

  it('lehnt ungültige Werte ab', () => {
    const s = defaultSettings();
    s.display.brightness = 6;
    expect(() => applySettings(table(), s)).toThrow(/Helligkeit/);
  });
});
