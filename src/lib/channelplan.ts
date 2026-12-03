// Feste Kanalplätze (Kurzwahl am Gerät). Aufbau und Register: tools/channel_slots.py.
//   0001 APRS   0002–0003 Hotspot   0004–0016 DMR-Simplex (frei)   0017–0047 2 m Simplex (Nummer = V-Kanal)
//   0050–0079  70 cm Simplex (50 + SU-Nummer)   0081–0096 PMR446 1–16 (80 + Kanal)
//   0100–3999  Repeater: je Region ein Block zu 100 (+00…+59 FM, +60…+99 DMR: je Repeater TS1 und TS2 nebeneinander)
// Amateurfunk zuerst; PMR steht hinter den Simplexkanälen, vor den Repeatern.
import type { RepeaterEntry } from './data/repeaters';
import { tr } from './i18n.svelte';

export const BLOCK = 100;
export const FM_SLOTS = 60;
export const DMR_PAIRS = (BLOCK - FM_SLOTS) / 2;
export const APRS_NUMBER = 1;
export const HOTSPOT_NUMBER = 2; // eigener Hotspot: 0002 TS1, bei Duplex 0003 TS2
export const PMR_BASE = 80; // PMR-Kanal n auf 80 + n
export const FIRST_REPEATER = 100;
export const LAST_NUMBER = 3999;

/** Nummer eines Standardkanals aus seinem Namen in der IARU-Liste („Ch05“, „V40 (S20)“, „U280 (SU20)“). */
export function standardNumber(e: RepeaterEntry): number | undefined {
  const name = e.name ?? '';
  if (e.band === 'pmr') { const m = /^Ch(\d+)/.exec(name); const v = m ? Number(m[1]) : NaN; return v >= 1 && v <= 16 ? PMR_BASE + v : undefined; }
  if (e.band === '2m') { const m = /^V(\d+)/.exec(name); const v = m ? Number(m[1]) : NaN; return v >= 17 && v <= 47 ? v : undefined; }
  if (e.band === '70cm') { const m = /\(SU(\d+)\)/.exec(name); const v = m ? 50 + Number(m[1]) : NaN; return v >= 50 && v <= 79 ? v : undefined; }
  return undefined;
}

/** Fester Platz eines Repeaterkanals im Block seiner Region, sonst undefined. */
export function repeaterNumber(block: number | undefined, e: RepeaterEntry, mode: 'fm' | 'dmr', ts: 1 | 2 = 1): number | undefined {
  const pos = e.slot?.[mode];
  if (!block || pos == null) return undefined;
  if (mode === 'fm') return block * BLOCK + pos;
  // DMR: zwei Kanäle je Repeater (TS1 gerade, TS2 ungerade) – Platz für 20 Repeater je Region, weitere ohne festen Platz
  return pos < DMR_PAIRS ? block * BLOCK + FM_SLOTS + pos * 2 + (ts - 1) : undefined;
}

/**
 * Nummern vergeben: feste, wo es sie gibt; Kanäle ohne festen Platz (Region ohne Block, doppelte Nummer) bekommen
 * freie Plätze ab 0100 von hinten. Gibt die Anzahl der Kanäle ohne festen Platz zurück.
 */
export function assignNumbers(list: { number?: number }[]): number {
  const used = new Set<number>();
  const loose: { number?: number }[] = [];
  for (const c of list) {
    if (c.number != null && !used.has(c.number)) used.add(c.number);
    else { c.number = undefined; loose.push(c); }
  }
  let next = LAST_NUMBER;
  for (const c of loose) {
    while (next >= FIRST_REPEATER && used.has(next)) next--;
    if (next < FIRST_REPEATER) throw new RangeError(tr('Keine freien Kanalplätze mehr', 'No free channel numbers left'));
    c.number = next;
    used.add(next);
  }
  return loose.length;
}
