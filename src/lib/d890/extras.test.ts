import { describe, expect, it } from 'vitest';
import { MemoryImage, parseBackup } from './backup';
import { decodeExtras } from './extras';
import { decodeAprs } from './aprs';
import round6 from './fixtures/round6-backup.json?raw';

const mem = new MemoryImage(parseBackup(round6).regions);
const x = decodeExtras(mem);

describe('Runde 6 (Werte laut CSV-Export)', () => {
  it('SMS-Vorlagen', () => {
    expect(x.sms.slice(0, 3).map((s) => s.text)).toEqual(['Gruss aus Salzburg!', 'Welcome!', 'Thank you!']);
  });

  it('UKW-Rundfunk', () => {
    expect(x.fm).toEqual([
      { number: 1, mhz: 108, name: 'FM CH 1', scan: true },
      { number: 100, mhz: 99, name: 'OE3', scan: true },
    ]);
  });

  it('AM-Flugfunk', () => {
    expect(x.am).toHaveLength(11);
    expect(x.am[0]).toEqual({ number: 1, mhz: 125.55, name: 'AM CH 001' });
    expect(x.am.at(-1)).toEqual({ number: 256, mhz: 118.1, name: 'SZG TWR' });
  });

  it('GPS-Roaming', () => {
    expect(x.gpsRoaming).toHaveLength(1);
    expect(x.gpsRoaming[0]).toMatchObject({ on: true, zone: 0, radiusM: 5000 });
    expect(x.gpsRoaming[0].lat).toBeCloseTo(47 + 48.12 / 60, 5);
    expect(x.gpsRoaming[0].lon).toBeCloseTo(13 + 2.34 / 60, 5);
  });

  it('Hot Keys', () => {
    expect(x.hotKeys.slice(0, 3)).toEqual([
      { key: 1, mode: 1, menu: 1 }, // Menu / SMS
      { key: 2, mode: 1, menu: 2 }, // Menu / New SMS
      { key: 3, mode: 0, menu: 1 }, // Call
    ]);
  });

  it('APRS FIX 2 mit US-Ländereinstellung: 47.802 / 13.039 → 47°48.12′ / 13°02.34′', () => {
    const p = decodeAprs(mem)!.fixedPositions[0];
    expect(p.lat).toBeCloseTo(47.802, 6);
    expect(p.lon).toBeCloseTo(13.039, 6);
  });
});
