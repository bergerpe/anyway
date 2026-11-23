import { describe, expect, it } from 'vitest';
import { MemoryImage, parseBackup } from './backup';
import { SETTING_BYTES, decodeSettings, type SettingName } from './settings';
import round3 from './fixtures/round3-backup.json?raw';
// OptionalSetting.CSV aus Runde 3 als Objekt Spalte → Wert
import csv from './fixtures/round3-optional-setting.json';

const s = decodeSettings(new MemoryImage(parseBackup(round3).regions))!;

describe('Allgemeine Einstellungen (Runde 3)', () => {
  it.each(Object.keys(SETTING_BYTES) as SettingName[])('%s wie im CSV-Export', (name) => {
    expect(s.raw[name]).toBe(Number((csv as Record<string, string>)[name]));
  });

  it('Einschalttext und Passwort', () => {
    expect(s.powerOnText).toEqual(['HALLO OE2PDR', 'ANYWAY']);
    expect(s.password).toBe('12345678');
  });

  it('Hinweistöne', () => {
    expect(s.alertTones[0]).toEqual([
      { hz: 701, ms: 160 }, { hz: 800, ms: 170 }, { hz: 900, ms: 180 }, { hz: 500, ms: 120 }, { hz: 400, ms: 130 },
    ]);
    expect(s.alertTones[3]).toEqual([{ hz: 1200, ms: 100 }, { hz: 800, ms: 100 }]);
    expect(s.alertTones[4]).toEqual([{ hz: 900, ms: 100 }, { hz: 1600, ms: 100 }]);
  });

  it('Frequenzbereiche', () => {
    expect(s.vfoScan).toEqual({ uhf: [431, 439], vhf: [144.5, 145.5] });
    expect(s.autoRepeater1).toEqual({ vhf: [137, 173], uhf: [401, 479] });
    expect(s.autoRepeater2).toEqual({ vhf: [127, 163], uhf: [400, 480] });
  });
});
