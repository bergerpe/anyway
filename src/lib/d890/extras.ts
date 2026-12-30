// Further tables of the AT-D890UV (change round 6, docs/memory-map.md):
// SMS templates, FM broadcast, AM airband, GPS roaming, hot keys.

import type { MemoryImage } from './backup';
import { utf16 } from './codeplug';

export const EXTRAS = {
  sms: 0x03180000, // 0x200 bytes each, UTF-16
  fm: 0x03400000, // 0x40 each: 4 bytes BCD in 100 Hz, name UTF-16
  fmBitmap: 0x03402040, // used; +0x10: included in the scan ("Add")
  am: 0x03880000, // 0x40 each: 4 bytes BCD in 10 Hz, name UTF-16
  amBitmap: 0x03884200,
  gpsRoaming: 0x03502000, // 0x10 each
  hotKeys: 0x03701000, // 0x30 each
} as const;

const bcd = (b: Uint8Array) => Number(Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''));
const bit = (bm: Uint8Array, i: number) => !!(bm[i >> 3] & (1 << (i & 7)));
const erased = (b: Uint8Array) => b.every((x) => x === 0xff);

export interface D890Extras {
  sms: { index: number; text: string }[];
  fm: { number: number; mhz: number; name: string; scan: boolean }[];
  am: { number: number; mhz: number; name: string }[];
  gpsRoaming: { index: number; on: boolean; zone: number; lat: number; lon: number; radiusM: number }[];
  hotKeys: { key: number; mode: number; menu: number }[]; // mode 0 = Call, 1 = Menu; menu 1 = SMS, 2 = New SMS
}

function channels(mem: MemoryImage, base: number, bitmapAddr: number, count: number, unitHz: number) {
  const bm = mem.read(bitmapAddr, count / 8);
  const out: { number: number; mhz: number; name: string }[] = [];
  for (let i = 0; bm && i < count; i++) {
    if (!bit(bm, i)) continue;
    const r = mem.read(base + i * 0x40, 0x40);
    if (r) out.push({ number: i + 1, mhz: (bcd(r.subarray(0, 4)) * unitHz) / 1e6, name: utf16(r.subarray(4, 0x24)).trim() });
  }
  return out;
}

export function decodeExtras(mem: MemoryImage): D890Extras {
  const sms: D890Extras['sms'] = [];
  for (let i = 0; i < 100; i++) {
    const r = mem.read(EXTRAS.sms + i * 0x200, 0x200);
    if (!r || erased(r.subarray(0, 2))) continue;
    const text = utf16(r);
    if (text) sms.push({ index: i, text });
  }

  const scan = mem.read(EXTRAS.fmBitmap + 0x10, 13);
  const fm = channels(mem, EXTRAS.fm, EXTRAS.fmBitmap, 104, 100).map((c) => ({ ...c, scan: !!scan && bit(scan, c.number - 1) }));
  const am = channels(mem, EXTRAS.am, EXTRAS.amBitmap, 256, 10);

  const gpsRoaming: D890Extras['gpsRoaming'] = [];
  for (let i = 0; i < 32; i++) {
    const r = mem.read(EXTRAS.gpsRoaming + i * 0x10, 0x10);
    if (!r || erased(r) || !r[0]) continue;
    const coord = (d: number, m: number, f: number, neg: number) => (neg ? -1 : 1) * Math.round((d + (m + f / 100) / 60) * 1e6) / 1e6;
    gpsRoaming.push({
      index: i, on: r[0] === 1, zone: r[1],
      lat: coord(r[2], r[3], r[4], r[5]), lon: coord(r[6], r[7], r[8], r[9]),
      radiusM: r[0x0c] | (r[0x0d] << 8),
    });
  }

  const hotKeys: D890Extras['hotKeys'] = [];
  for (let i = 0; i < 18; i++) {
    const r = mem.read(EXTRAS.hotKeys + i * 0x30, 2);
    if (r) hotKeys.push({ key: i + 1, mode: r[0], menu: r[1] });
  }
  return { sms, fm, am, gpsRoaming, hotKeys };
}
