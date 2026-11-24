import { describe, expect, it } from 'vitest';
import { MemoryImage, parseBackup } from './backup';
import { applySettings, defaultSettings } from './settingswrite';
import { SLOT } from './configwrite';
import round5 from './fixtures/round5-backup.json?raw';

const r5 = new MemoryImage(parseBackup(round5).regions);
const table = () => {
  const t = new Uint8Array(SLOT).fill(0xff);
  t.set(r5.read(0x03500000, 0x160)!, 0);
  return t;
};

describe('Einstellungen: Anzeige', () => {
  it('setzt Paket „Klar“ und die Vorschläge', () => {
    const old = table();
    const t = applySettings(old, defaultSettings());
    expect([t[0xe3], t[0x109], t[0x10d], t[0x10e]]).toEqual([6, 6, 2, 2]); // Kanal weiß, Zone gelb
    expect([t[0xc0], t[0x26], t[0x27], t[0xe0], t[0xe5], t[0x14d], t[0x2d], t[0x01], t[0x51], t[0x4d], t[0xaf], t[0x110] & 7])
      .toEqual([0, 2, 7, 5, 5, 0, 1, 0, 1, 2, 1, 7]);
  });

  it('ändert sonst nichts', () => {
    const old = table();
    const t = applySettings(old, defaultSettings());
    const touched = new Set([0x01, 0x26, 0x27, 0x2d, 0x4d, 0x51, 0xaf, 0xc0, 0xe0, 0xe3, 0xe5, 0x109, 0x10d, 0x10e, 0x110, 0x14d]);
    for (let i = 0; i < SLOT; i++) if (!touched.has(i) && t[i] !== old[i]) throw new Error(`0x${i.toString(16)} geändert`);
    expect(old).toEqual(table());
  });

  it('Nacht-Paket: Standby-Schrift orange', () => {
    const s = defaultSettings();
    s.display.colors = 'night';
    expect(applySettings(table(), s)[0xc0]).toBe(2);
  });

  it('lehnt ungültige Werte ab', () => {
    const s = defaultSettings();
    s.display.brightness = 6;
    expect(() => applySettings(table(), s)).toThrow(/Helligkeit/);
  });
});
