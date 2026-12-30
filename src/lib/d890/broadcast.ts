// Optional: FM broadcast and AM airband (not amateur radio). Formats from rounds 6 and 21 (docs/memory-map.md).
// A list is only written if it has entries; otherwise the table in the radio stays unchanged.

import { EXTRAS } from './extras';
import { tr } from '../i18n.svelte';

export const FM_TABLE = EXTRAS.fm; // 0x03400000, bit fields at +0x2040 (used) and +0x2050 (scan)
export const AM_TABLE = EXTRAS.am; // 0x03880000, bit field at +0x4200, AM zone 1 at +0x8000
export const FM_MAX = 100;
/** The original software put 10 airband channels into zone 1; more has not been tested. */
export const AM_MAX = 10;
const NAME_MAX = 16;

export interface Station { mhz: number; name: string }
export interface BroadcastSettings {
  fm: Station[];
  am: Station[];
  /** hear amateur radio calls while the FM radio is playing */
  fmMonitor: boolean;
}

export const defaultBroadcast = (): BroadcastSettings => ({
  fm: [],
  am: [{ mhz: 121.5, name: 'NOTFREQUENZ' }],
  fmMonitor: true,
});

const bcd = (value: number) => {
  const s = String(Math.round(value)).padStart(8, '0');
  return Uint8Array.from({ length: 4 }, (_, i) => parseInt(s.slice(i * 2, i * 2 + 2), 16));
};

function record(mhz: number, unitHz: number, name: string): Uint8Array {
  const r = new Uint8Array(0x40);
  r.set(bcd((mhz * 1e6) / unitHz), 0);
  const n = name.trim().slice(0, NAME_MAX);
  for (let i = 0; i < n.length; i++) { r[4 + i * 2] = n.charCodeAt(i) & 0xff; r[5 + i * 2] = n.charCodeAt(i) >> 8; }
  return r;
}

function setBits(bm: Uint8Array, count: number, bytes: number) {
  bm.fill(0, 0, bytes);
  for (let i = 0; i < count; i++) bm[i >> 3] |= 1 << (i & 7);
}

/** Fills the FM table (SLOT bytes from FM_TABLE) with the stations; all included in the scan. */
export function applyFm(table: Uint8Array, list: Station[]): Uint8Array {
  if (list.length > FM_MAX) throw new RangeError(tr(`Höchstens ${FM_MAX} UKW-Sender`, `At most ${FM_MAX} FM broadcast stations`));
  const t = table.slice();
  for (let i = 0; i < FM_MAX; i++) {
    const s = list[i];
    if (s && !(s.mhz >= 76 && s.mhz <= 108)) throw new RangeError(`UKW ${s.mhz} MHz liegt nicht zwischen 76 und 108 MHz`);
    if (s) t.set(record(s.mhz, 100, s.name), i * 0x40);
    else t.fill(0xff, i * 0x40, (i + 1) * 0x40);
  }
  setBits(t.subarray(0x2040), list.length, 13);
  setBits(t.subarray(0x2050), list.length, 13);
  return t;
}

/** Fills the airband table and puts all channels into AM zone 1 (A channel = the first one). */
export function applyAm(table: Uint8Array, list: Station[]): Uint8Array {
  if (!list.length) throw new RangeError('Mindestens eine Flugfunk-Frequenz');
  if (list.length > AM_MAX) throw new RangeError(tr(`Höchstens ${AM_MAX} Flugfunk-Frequenzen`, `At most ${AM_MAX} airband frequencies`));
  const t = table.slice();
  for (let i = 0; i < 256; i++) {
    const s = list[i];
    if (s && !(s.mhz >= 108 && s.mhz < 137)) throw new RangeError(`Flugfunk ${s.mhz} MHz liegt nicht zwischen 108 und 137 MHz`);
    if (s) t.set(record(s.mhz, 10, s.name), i * 0x40);
    else t.fill(0xff, i * 0x40, (i + 1) * 0x40);
  }
  setBits(t.subarray(0x4200), list.length, 32);
  // AM zone 1: name (0x20 bytes UTF-16), A channel u16 at +0x20, members u16 from +0x22 ending with ffff (round 21)
  const z = t.subarray(0x8000, 0x8062);
  z.fill(0, 0, 0x22);
  [...'FLUGFUNK'].forEach((c, i) => (z[i * 2] = c.charCodeAt(0)));
  z.fill(0xff, 0x22);
  for (let i = 0; i < list.length; i++) { z[0x22 + i * 2] = i; z[0x23 + i * 2] = 0; }
  return t;
}
