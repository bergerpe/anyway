// Fixed channel numbers (direct dialling on the radio). Layout and register: tools/channel_slots.py.
//   0001 APRS   0002–0003 hotspot   0004–0016 DMR simplex (free)   0017–0047 2 m simplex (number = V channel)
//   0050–0079  70 cm simplex (50 + SU number)   0081–0096 PMR446 1–16 (80 + channel)
//   0100–3999  repeaters: one block of 100 per region (+00…+59 FM, +60…+99 DMR: TS1 and TS2 of each repeater side by side)
// Amateur radio first; PMR comes after the simplex channels, before the repeaters.
import type { RepeaterEntry } from './data/repeaters';
import { tr } from './i18n.svelte';

export const BLOCK = 100;
export const FM_SLOTS = 60;
export const DMR_PAIRS = (BLOCK - FM_SLOTS) / 2;
export const APRS_NUMBER = 1;
export const HOTSPOT_NUMBER = 2; // own hotspot: 0002 TS1, with duplex 0003 TS2
export const PMR_BASE = 80; // PMR channel n at 80 + n
export const FIRST_REPEATER = 100;
export const LAST_NUMBER = 3999;

/** Number of a standard channel from its name in the IARU list ("Ch05", "V40 (S20)", "U280 (SU20)"). */
export function standardNumber(e: RepeaterEntry): number | undefined {
  const name = e.name ?? '';
  if (e.band === 'pmr') { const m = /^Ch(\d+)/.exec(name); const v = m ? Number(m[1]) : NaN; return v >= 1 && v <= 16 ? PMR_BASE + v : undefined; }
  if (e.band === '2m') { const m = /^V(\d+)/.exec(name); const v = m ? Number(m[1]) : NaN; return v >= 17 && v <= 47 ? v : undefined; }
  if (e.band === '70cm') { const m = /\(SU(\d+)\)/.exec(name); const v = m ? 50 + Number(m[1]) : NaN; return v >= 50 && v <= 79 ? v : undefined; }
  return undefined;
}

/** Fixed number of a repeater channel in the block of its region, otherwise undefined. */
export function repeaterNumber(block: number | undefined, e: RepeaterEntry, mode: 'fm' | 'dmr', ts: 1 | 2 = 1): number | undefined {
  const pos = e.slot?.[mode];
  if (!block || pos == null) return undefined;
  if (mode === 'fm') return block * BLOCK + pos;
  // DMR: two channels per repeater (TS1 even, TS2 odd) – room for 20 repeaters per region, further ones without a fixed number
  return pos < DMR_PAIRS ? block * BLOCK + FM_SLOTS + pos * 2 + (ts - 1) : undefined;
}

/**
 * Assigns the numbers: fixed ones where they exist; channels without one (region without a block, duplicate number)
 * get free numbers from the end down to 0100. Returns how many channels have no fixed number.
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
