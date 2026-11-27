import { describe, expect, it } from 'vitest';
import { applySatellites, encodeSatellite, parseTle, tleEpoch, FM_SATELLITES } from './satellite';

// TLE von CelesTrak mit derselben Epoche wie im Mitschnitt von Runde 22
const TLE = `EYESAT A (AO-27)
1 22825U 93061C   26330.64077381  .00000057  00000+0  38475-4 0  9990
2 22825  98.6704  37.8356 0008072 351.1753   8.9287 14.30977372730231
ISS (ZARYA)
1 25544U 98067A   26331.13747498  .00006288  00000+0  11956-3 0  9996
2 25544  51.6313 213.6849 0007382  69.8495 290.3287 15.49629659597014
`;
const hex = (s: string) => Uint8Array.from(s.match(/../g)!.map((x) => parseInt(x, 16)));
// Bytes 0x00–0x6F der beiden Einträge, wie die Original-Software sie geschrieben hat
const CPS_EYESAT = hex('455945534154204132363333302e363430373733383120202e30303030303035372039382e36373034202033372e383335362030303038303732203335312e31373533202020382e393238372031342e333039373733373237333032330000000c7f9a02a88cde000000000000000000');
const CPS_ISS = hex('49535320285a415232363333312e313337343734393820202e30303030363238382035312e36333133203231332e363834392030303037333832202036392e38343935203239302e333238372031352e34393632393635393539373031000000a0079c0258c3de000100010000000000');

describe('Satellitendaten (Runde 22)', () => {
  const tles = parseTle(TLE);
  it('liest TLE nach Katalognummer', () => {
    expect([...tles.keys()]).toEqual([22825, 25544]);
    expect(tleEpoch(tles.get(25544)!).toISOString().slice(0, 10)).toBe('2026-11-27');
  });

  it('kodiert byte-gleich wie die Original-Software', () => {
    const eyesat = encodeSatellite({ catalog: 22825, name: 'EYESAT A', uplinkMHz: 145.85, downlinkMHz: 436.795, tone67: false }, tles.get(22825)!);
    const iss = encodeSatellite({ catalog: 25544, name: 'ISS (ZAR', uplinkMHz: 145.99, downlinkMHz: 437.8, tone67: true }, tles.get(25544)!);
    expect(eyesat.subarray(0, 0x70)).toEqual(CPS_EYESAT);
    expect(iss.subarray(0, 0x70)).toEqual(CPS_ISS);
    expect(iss.subarray(0x70).every((b) => b === 0)).toBe(true);
  });

  it('kurze Namen mit Leerzeichen, freie Plätze 00', () => {
    const t = applySatellites(new Uint8Array(0x40000).fill(0xff), [{ info: FM_SATELLITES[0], tle: tles.get(25544)! }]);
    expect(String.fromCharCode(...t.subarray(0, 8))).toBe('ISS     ');
    expect(t.subarray(0x200, 25 * 0x200).every((b) => b === 0)).toBe(true);
    expect(t[25 * 0x200]).toBe(0xff);
  });
});
