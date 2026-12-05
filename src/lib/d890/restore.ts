// Restoring a full backup to the AT-D890UV.
//
// Rules (docs/memory-map.md, "Writing"):
//  - only the main tables X (0x80000-aligned, 0x01000000–0x08000000), never the reserve slots X ± 0x40000
//  - each table is written like the original software does it: all used 16-byte blocks, without the slot markers
//  - only tables that differ from the radio's current state are written
//  - firmware areas below 0x01000000 and 0x04F80000 (read before every write, purpose unknown) are never touched
// A table that is empty in the backup but used on the radio cannot be emptied this way (untested) – it is reported.
// Undo files hold only the tables of one write: there, tables outside the file are left alone.

import type { Backup, Region } from './backup';
import { SLOT, usedRegions } from './configwrite';
import { tr } from '../i18n.svelte';

export const TABLE_STEP = 0x80000;
export const FIRST_TABLE = 0x01000000;
export const END_TABLES = 0x08000000;
/** Tables that restore never writes. */
export const NEVER = new Set([0x04f80000]);

/** Known tables (docs/memory-map.md); everything else is "unknown" and only written on request. */
export function tableName(addr: number): string | null {
  if (addr >= 0x01000000 && addr <= 0x01f80000) return tr(`Kanäle (Bank ${(addr - 0x01000000) / TABLE_STEP + 1})`, `Channels (bank ${(addr - 0x01000000) / TABLE_STEP + 1})`);
  if (addr >= 0x07080000 && addr < 0x07900000) return tr('Kontakt-Index', 'Contact index');
  if (addr >= 0x07900000 && addr < END_TABLES) return tr('Kontakte', 'Contacts');
  const names: Record<number, [string, string]> = {
    0x02000000: ['Zonen-Mitglieder', 'Zone members'],
    0x02080000: ['Roaming', 'Roaming'],
    0x02100000: ['Scanlisten', 'Scan lists'],
    0x03180000: ['SMS-Vorlagen', 'SMS templates'],
    0x03400000: ['UKW-Rundfunk', 'FM broadcast'],
    0x03480000: ['Belegung', 'Occupancy'],
    0x03500000: ['Einstellungen, APRS, GPS-Roaming', 'Settings, APRS, GPS roaming'],
    0x03600000: ['Zonen-Namen', 'Zone names'],
    0x03680000: ['Radio-IDs', 'Radio IDs'],
    0x03700000: ['Statusmeldungen, Schnelltasten', 'Status messages, hot keys'],
    0x03780000: ['RX-Gruppenlisten', 'RX group lists'],
    0x03800000: ['Analoges Adressbuch', 'Analog address book'],
    0x03880000: ['Flugfunk (AM)', 'Airband (AM)'],
    0x03900000: ['Sprechgruppen-Reihenfolge', 'Talk group order'],
    0x03a00000: ['Sprechgruppen', 'Talk groups'],
    0x03f00000: ['Sprechgruppen-Index', 'Talk group index'],
    0x03f80000: ['Startbild', 'Boot image'],
    0x04a80000: ['Satelliten', 'Satellites'],
    0x07000000: ['Kontakte (Kopf)', 'Contacts (header)'],
  };
  const n = names[addr];
  return n ? tr(n[0], n[1]) : null;
}

/** Main slot of table X (0x40000 bytes) from the backup regions; missing parts are erased (ff). */
export function tableOf(regions: Region[], addr: number): Uint8Array {
  const t = new Uint8Array(SLOT).fill(0xff);
  for (const r of regions) {
    const from = Math.max(r.addr, addr), to = Math.min(r.addr + r.data.length, addr + SLOT);
    if (from < to) t.set(r.data.subarray(from - r.addr, to - r.addr), from - addr);
  }
  return t;
}

export interface TableChange {
  addr: number;
  name: string | null; // null = unknown table
  /** 'write': will be written · 'unknown': unknown table, skipped · 'cannot-clear': empty in the backup, used on the
   *  radio · 'error': not writable (unknown data next to the slot markers) */
  action: 'write' | 'unknown' | 'cannot-clear' | 'error';
  blocks: number; // 16-byte blocks to write
  reason?: string;
}

export interface RestorePlan {
  changes: TableChange[];
  regions: Region[];
}

const usedBlocks = (rs: Region[]) => rs.reduce((s, r) => s + r.data.length / 16, 0);
const sameBlocks = (a: Region[], b: Region[]) =>
  a.length === b.length && a.every((r, i) => r.addr === b[i].addr && r.data.length === b[i].data.length && r.data.every((x, j) => x === b[i].data[j]));

/** Is the backup from a radio that Anyway may restore it to? Returns a reason or null. */
export function incompatibleReason(target: Backup['radio'], radio: Backup['radio']): string | null {
  if (target.model !== radio.model) return tr(`Die Sicherung stammt von einem AT-${target.model}, angeschlossen ist ein AT-${radio.model}.`, `The backup is from an AT-${target.model}, the connected radio is an AT-${radio.model}.`);
  if (target.variant !== radio.variant || target.hardware !== radio.hardware)
    return tr(`Die Sicherung stammt von Hardware ${target.hardware} Variante 0x${target.variant.toString(16)}, angeschlossen ist ${radio.hardware} Variante 0x${radio.variant.toString(16)}.`,
      `The backup is from hardware ${target.hardware} variant 0x${target.variant.toString(16)}, the connected radio is ${radio.hardware} variant 0x${radio.variant.toString(16)}.`);
  return null;
}

/** A full backup always holds firmware resources below 0x01000000; undo files never do. */
export const isFullBackup = (regions: Region[]) => regions.some((r) => r.addr < FIRST_TABLE);
const covers = (regions: Region[], addr: number) => regions.some((r) => r.addr < addr + SLOT && r.addr + r.data.length > addr);

/**
 * Compares the backup (`target`) with the radio's current state (`current`, a fresh full backup) table by table.
 * Unknown tables are only written with `includeUnknown`. For undo files only the tables they contain are compared.
 */
export function planRestore(target: Region[], current: Region[], includeUnknown = false): RestorePlan {
  const changes: TableChange[] = [];
  const regions: Region[] = [];
  const full = isFullBackup(target);
  for (let addr = FIRST_TABLE; addr < END_TABLES; addr += TABLE_STEP) {
    if (NEVER.has(addr) || (!full && !covers(target, addr))) continue;
    const name = tableName(addr);
    let want: Region[], have: Region[];
    try {
      want = usedRegions(addr, tableOf(target, addr));
      have = usedRegions(addr, tableOf(current, addr));
    } catch (e) {
      changes.push({ addr, name, action: 'error', blocks: 0, reason: (e as Error).message });
      continue;
    }
    if (sameBlocks(want, have)) continue;
    if (!want.length) { changes.push({ addr, name, action: 'cannot-clear', blocks: 0 }); continue; }
    if (name == null && !includeUnknown) {
      changes.push({ addr, name, action: 'unknown', blocks: usedBlocks(want) });
      continue;
    }
    changes.push({ addr, name, action: 'write', blocks: usedBlocks(want) });
    regions.push(...want);
  }
  return { changes, regions };
}
