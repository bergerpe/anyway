import { describe, expect, it } from 'vitest';
import { MemoryImage, parseBackup } from './backup';
import { SETTING_BYTES, SETTING_BYTES_MINUS_ONE, decodeSettings, type SettingName } from './settings';
import round3 from './fixtures/round3-backup.json?raw';
import round4 from './fixtures/round4-backup.json?raw';
// OptionalSetting.CSV of the given round as an object column → value
import csv3 from './fixtures/round3-optional-setting.json';
import csv4 from './fixtures/round4-optional-setting.json';

const s3 = decodeSettings(new MemoryImage(parseBackup(round3).regions))!;
const s4 = decodeSettings(new MemoryImage(parseBackup(round4).regions))!;
const names = [...Object.keys(SETTING_BYTES), ...Object.keys(SETTING_BYTES_MINUS_ONE)] as SettingName[];

describe('Allgemeine Einstellungen', () => {
  it.each(names)('%s wie im CSV-Export (Runde 3 und 4)', (name) => {
    expect(s3.raw[name]).toBe(Number((csv3 as Record<string, string>)[name]));
    expect(s4.raw[name]).toBe(Number((csv4 as Record<string, string>)[name]));
  });

  it('Einschalttext und Passwort', () => {
    expect(s3.powerOnText).toEqual(['HALLO OE2PDR', 'ANYWAY']);
    expect(s3.password).toBe('12345678');
  });

  it('Hinweistöne', () => {
    expect(s3.alertTones[0]).toEqual([
      { hz: 701, ms: 160 }, { hz: 800, ms: 170 }, { hz: 900, ms: 180 }, { hz: 500, ms: 120 }, { hz: 400, ms: 130 },
    ]);
    expect(s3.alertTones[3]).toEqual([{ hz: 1200, ms: 100 }, { hz: 800, ms: 100 }]);
    expect(s3.alertTones[4]).toEqual([{ hz: 900, ms: 100 }, { hz: 1600, ms: 100 }]);
  });

  it('Frequenzbereiche', () => {
    expect(s3.vfoScan).toEqual({ uhf: [431, 439], vhf: [144.5, 145.5] });
    expect(s3.autoRepeater1).toEqual({ vhf: [137, 173], uhf: [401, 479] });
    expect(s3.autoRepeater2).toEqual({ vhf: [127, 163], uhf: [400, 480] });
  });
});
