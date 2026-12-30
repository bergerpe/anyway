// Satellite data for the pass prediction of the AT-D890UV (round 22, capture of the original software,
// "Tool → Satellite Data Update"). Table from 0x04A80000, 0x200 bytes per satellite, 25 positions:
//   +0x00  name, 8 ASCII characters (padded with spaces)
//   +0x08  orbital data as text: TLE line 1 columns 19–43, line 2 columns 9–68 (85 characters), then 00
//   +0x60  u32 downlink in 10 Hz, +0x64 u32 uplink in 10 Hz
//   +0x68  u16, +0x6A u16: subtone; both 1 for 67 Hz (original software), otherwise 0
// Orbital data: CelesTrak (free, CORS allowed), only on a button press.
import { tr } from '../i18n.svelte';

export const SAT_TABLE = 0x04a80000;
export const SAT_SLOTS = 25;
const SAT_SIZE = 0x200;

export const TLE_SOURCE = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=amateur&FORMAT=tle';
export const TLE_ATTRIBUTION = { text: 'Bahndaten: CelesTrak', href: 'https://celestrak.org' };

export interface SatelliteInfo {
  catalog: number; // NORAD catalogue number
  name: string; // at most 8 characters, as shown on the radio
  uplinkMHz: number;
  downlinkMHz: number;
  tone67: boolean; // 67 Hz subtone when transmitting
}

/** FM satellites (frequencies as in the original software or AMSAT). Whether they are active changes over time. */
export const FM_SATELLITES: SatelliteInfo[] = [
  { catalog: 25544, name: 'ISS', uplinkMHz: 145.99, downlinkMHz: 437.8, tone67: true },
  { catalog: 27607, name: 'SO-50', uplinkMHz: 145.85, downlinkMHz: 436.795, tone67: true },
  { catalog: 61781, name: 'AO-123', uplinkMHz: 145.85, downlinkMHz: 435.4, tone67: true },
  { catalog: 43017, name: 'AO-91', uplinkMHz: 435.25, downlinkMHz: 145.96, tone67: true },
  { catalog: 22825, name: 'AO-27', uplinkMHz: 145.85, downlinkMHz: 436.795, tone67: false },
  { catalog: 40908, name: 'LILACST2', uplinkMHz: 144.35, downlinkMHz: 437.2, tone67: false },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
    catalog: [63217, 63219, 63218, 63213, 63214, 63215, 63238, 63239, 63237][n - 1],
    name: `TEVEL2-${n}`, uplinkMHz: 145.97, downlinkMHz: 436.4, tone67: false,
  })),
];

export interface Tle { name: string; line1: string; line2: string }

/** TLE file (name + two lines) → by catalogue number. */
export function parseTle(text: string): Map<number, Tle> {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  const out = new Map<number, Tle>();
  for (let i = 0; i + 2 < lines.length + 1; i++) {
    const [n, l1, l2] = [lines[i], lines[i + 1], lines[i + 2]];
    if (l1?.startsWith('1 ') && l2?.startsWith('2 ') && l1.length >= 69 && l2.length >= 69 && !n.startsWith('1 ')) {
      out.set(Number(l1.slice(2, 7)), { name: n.trim(), line1: l1, line2: l2 });
      i += 2;
    }
  }
  return out;
}

/** Epoch of the TLE as a date (line 1, columns 19–32: YYDDD.dddddddd). */
export function tleEpoch(t: Tle): Date {
  const yy = Number(t.line1.slice(18, 20));
  const day = Number(t.line1.slice(20, 32));
  return new Date(Date.UTC(yy < 57 ? 2000 + yy : 1900 + yy, 0, 1) + (day - 1) * 86400e3);
}

export function encodeSatellite(info: SatelliteInfo, tle: Tle): Uint8Array {
  const r = new Uint8Array(SAT_SIZE);
  const text = info.name.slice(0, 8).padEnd(8, ' ') + tle.line1.slice(18, 43) + tle.line2.slice(8, 68);
  if (!/^[\x20-\x7e]{93}$/.test(text)) throw new RangeError(tr(`${info.name}: Bahndaten unvollständig`, `${info.name}: orbital data incomplete`));
  for (let i = 0; i < text.length; i++) r[i] = text.charCodeAt(i);
  const dv = new DataView(r.buffer);
  dv.setUint32(0x60, Math.round(info.downlinkMHz * 1e5), true);
  dv.setUint32(0x64, Math.round(info.uplinkMHz * 1e5), true);
  if (info.tone67) { dv.setUint16(0x68, 1, true); dv.setUint16(0x6a, 1, true); }
  return r;
}

/** Fills the table (SLOT bytes from SAT_TABLE) with up to 25 satellites; other positions 00 like the original software. */
export function applySatellites(table: Uint8Array, sats: { info: SatelliteInfo; tle: Tle }[]): Uint8Array {
  if (sats.length > SAT_SLOTS) throw new RangeError(tr(`Höchstens ${SAT_SLOTS} Satelliten`, `At most ${SAT_SLOTS} satellites`));
  const t = table.slice();
  t.fill(0, 0, SAT_SLOTS * SAT_SIZE);
  sats.forEach((s, i) => t.set(encodeSatellite(s.info, s.tle), i * SAT_SIZE));
  return t;
}
