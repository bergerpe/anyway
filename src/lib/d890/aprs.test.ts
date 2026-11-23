import { describe, expect, it } from 'vitest';
import { MemoryImage, parseBackup } from './backup';
import { decodeAprs } from './aprs';
import { decodeSettings } from './settings';
import round5 from './fixtures/round5-backup.json?raw';

const mem = new MemoryImage(parseBackup(round5).regions);
const a = decodeAprs(mem)!;

describe('APRS (Runde 5, Werte laut APRS.CSV)', () => {
  it('Rufzeichen, Pfad, Symbol, Text', () => {
    expect(a).toMatchObject({
      callsign: 'OE2PDR', ssid: 9, tocall: 'APAT81', tocallSsid: 0, path: 'WIDE1-1,WIDE2-1',
      symbolTable: '/', symbol: '>', text: 'ANYWAY TEST', txPowerIndex: 0,
    });
  });

  it('Intervalle', () => {
    expect(a.manualTxIntervalS).toBe(30);
    expect(a.autoTxIntervalIndex).toBe(5);
  });

  it('feste Position (unverändert 34°12.73′ N, 108°49.99′ E)', () => {
    expect(a.fixedPosition.lat).toBeCloseTo(34 + 12.73 / 60, 5);
    expect(a.fixedPosition.lon).toBeCloseTo(108 + 49.99 / 60, 5);
  });

  it('FIX 2: in der Original-Software mit Punkt eingegeben, bei deutscher Ländereinstellung als 90°/180° gespeichert', () => {
    expect(a.fixedPositions[0]).toEqual({ lat: 90, lon: 180 });
    expect(a.fixedPositions[1].lat).toBeCloseTo(34 + 12.73 / 60, 5);
  });

  it('Digitale APRS-Kanäle', () => {
    expect(a.digital[0]).toEqual({ channel: 12, talkgroup: 2322, slot: 2 });
    expect(a.digital[1]).toEqual({ channel: 4001, talkgroup: 5057, slot: 0 });
  });

  it('Sendefrequenzen', () => {
    expect(a.frequencies).toEqual([144.8, 144.64, 144.64, 144.64, 144.64, 144.64, 144.64, 144.64]);
  });

  it('Fixed Location Beacon = SateLocalKind (0x0350014E)', () => {
    expect(decodeSettings(mem)!.raw.SateLocalKind).toBe(2);
  });
});
