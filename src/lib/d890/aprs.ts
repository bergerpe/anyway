// APRS settings of the AT-D890UV from 0x03501000 (change round 5, docs/memory-map.md).

import type { MemoryImage } from './backup';
import { utf16 } from './codeplug';

export const APRS = 0x03501000;

const ascii = (b: Uint8Array) => {
  let s = '';
  for (const c of b) {
    if (!c || c === 0xff) break;
    s += String.fromCharCode(c);
  }
  return s;
};
const bcd = (b: Uint8Array) => Number(Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''));
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);

export interface D890Aprs {
  manualTxIntervalS: number;
  autoTxIntervalIndex: number; // Selection list of the original software (CSV value)
  fixedPosition: { lat: number; lon: number }; // "FIX 1", degrees, south/west negative
  /** "FIX 2" to "FIX 8" (choice for the fixed location beacon) */
  fixedPositions: { lat: number; lon: number }[];
  tocall: string;
  tocallSsid: number;
  callsign: string;
  ssid: number;
  path: string;
  symbolTable: string;
  symbol: string;
  txPowerIndex: number; // 0 Low … (CSV value)
  /** Digital APRS channels 1–8: channel number (4001 = VFO A), talk group */
  digital: { channel: number; talkgroup: number; slot: number }[];
  /** Analoge Sendefrequenzen 1–8 in MHz */
  frequencies: number[];
  text: string;
}

export function decodeAprs(mem: MemoryImage): D890Aprs | null {
  const b = mem.read(APRS, 0x108);
  const t = mem.read(APRS + 0x200, 0x80);
  if (!b || !t) return null;
  const coord = (deg: number, min: number, frac: number, neg: number) =>
    (neg ? -1 : 1) * Math.round((deg + (min + frac / 100) / 60) * 1e6) / 1e6;
  return {
    manualTxIntervalS: b[0x0a],
    autoTxIntervalIndex: b[0x0b],
    fixedPosition: { lat: coord(b[0x0e], b[0x0f], b[0x10], b[0x11]), lon: coord(b[0x12], b[0x13], b[0x14], b[0x15]) },
    // 7 bytes per field side by side: degrees, minutes, hundredths, N/S, then longitude likewise
    fixedPositions: Array.from({ length: 7 }, (_, i) => ({
      lat: coord(b[0xcd + i], b[0xd4 + i], b[0xdb + i], b[0xe2 + i]),
      lon: coord(b[0xe9 + i], b[0xf0 + i], b[0xf7 + i], b[0xfe + i]),
    })),
    tocall: ascii(b.subarray(0x16, 0x1c)),
    tocallSsid: b[0x1c],
    callsign: ascii(b.subarray(0x1d, 0x23)),
    ssid: b[0x23],
    path: ascii(b.subarray(0x24, 0x39)),
    symbolTable: String.fromCharCode(b[0x39]),
    symbol: String.fromCharCode(b[0x3a]),
    txPowerIndex: b[0x3b],
    digital: Array.from({ length: 8 }, (_, i) => ({
      channel: u16(b, 0x40 + i * 2) + 1,
      talkgroup: bcd(b.subarray(0x50 + i * 4, 0x54 + i * 4)),
      slot: b[0x79 + i],
    })),
    frequencies: Array.from({ length: 8 }, (_, i) => bcd(b.subarray(0xac + i * 4, 0xb0 + i * 4)) / 1e5),
    text: utf16(t.subarray(0, 0x80)),
  };
}
