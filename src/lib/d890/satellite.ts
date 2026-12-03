// Satellitendaten für die Überflugvorhersage des AT-D890UV (Runde 22, Mitschnitt der Original-Software,
// „Tool → Satellite Data Update“). Tabelle ab 0x04A80000, je Satellit 0x200 Bytes, 25 Plätze:
//   +0x00  Name, 8 Zeichen ASCII (mit Leerzeichen aufgefüllt)
//   +0x08  Bahndaten als Text: TLE-Zeile 1 Spalten 19–43, Zeile 2 Spalten 9–68 (85 Zeichen), dann 00
//   +0x60  u32 Downlink in 10 Hz, +0x64 u32 Uplink in 10 Hz
//   +0x68  u16, +0x6A u16: Subton; bei 67 Hz beide 1 (Original-Software), sonst 0
// Bahndaten: CelesTrak (frei, CORS erlaubt), nur auf Knopfdruck.
import { tr } from '../i18n.svelte';

export const SAT_TABLE = 0x04a80000;
export const SAT_SLOTS = 25;
const SAT_SIZE = 0x200;

export const TLE_SOURCE = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=amateur&FORMAT=tle';
export const TLE_ATTRIBUTION = { text: 'Bahndaten: CelesTrak', href: 'https://celestrak.org' };

export interface SatelliteInfo {
  catalog: number; // NORAD-Katalognummer
  name: string; // höchstens 8 Zeichen, so zeigt es das Gerät
  uplinkMHz: number;
  downlinkMHz: number;
  tone67: boolean; // 67-Hz-Subton beim Senden
}

/** FM-Satelliten (Frequenzen wie in der Original-Software bzw. AMSAT). Ob sie gerade aktiv sind, ändert sich. */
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

/** TLE-Datei (Name + zwei Zeilen) → nach Katalognummer. */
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

/** Epoche der TLE als Datum (Zeile 1, Spalten 19–32: JJTTT.tttttttt). */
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

/** Tabelle (SLOT Bytes ab SAT_TABLE) mit bis zu 25 Satelliten füllen; übrige Plätze 00 wie die Original-Software. */
export function applySatellites(table: Uint8Array, sats: { info: SatelliteInfo; tle: Tle }[]): Uint8Array {
  if (sats.length > SAT_SLOTS) throw new RangeError(tr(`Höchstens ${SAT_SLOTS} Satelliten`, `At most ${SAT_SLOTS} satellites`));
  const t = table.slice();
  t.fill(0, 0, SAT_SLOTS * SAT_SIZE);
  sats.forEach((s, i) => t.set(encodeSatellite(s.info, s.tle), i * SAT_SIZE));
  return t;
}
