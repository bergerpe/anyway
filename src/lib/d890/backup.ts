// Komplette Sicherung des AT-D890UV und das Sicherungsdateiformat.
//
// Verfahren (siehe docs/memory-map.md):
//  1. Abtasten: je 16 Bytes alle 256 Bytes zwischen SCAN_START und SCAN_END.
//  2. Jeden 64-KB-Block, in dem dabei Daten auftauchen, vollständig lesen.
// So werden auch Daten mitten in einer Seite erfasst, deren Anfang leer ist.

import type { AnytoneLink } from '../radio/serial';
import { BLOCK, MAX_READ, type Identity } from '../radio/protocol';
import { tr } from '../i18n.svelte';

export const FORMAT = 'anyway.d890uv.backup';
export const SCAN_START = 0x00440000; // darunter: Firmware-Ressourcen
export const SCAN_END = 0x08000000; // darüber nur noch ff
export const PROBE_STEP = 0x100;
export const BLOCK_SIZE = 0x10000;

export interface Region { addr: number; data: Uint8Array }

export interface Backup {
  createdAt: string;
  radio: Pick<Identity, 'model' | 'variant' | 'hardware'>;
  regions: Region[];
}

export type Phase = 'scan' | 'read';
export type Progress = (phase: Phase, done: number, total: number) => void;

const isErased = (b: Uint8Array) => b.every((x) => x === 0xff);
// Leere, formatierte Blöcke tragen nur Markierungen: bei +0 zehnmal 0x55, bei +0x1000 die Bytes 0…9.
const MARK_0 = [...Array(10).fill(0x55), ...Array(6).fill(0xff)];
const MARK_1000 = [...Array.from({ length: 10 }, (_, i) => i), ...Array(6).fill(0xff)];
const same = (b: Uint8Array, m: number[]) => b.length === m.length && b.every((x, i) => x === m[i]);
/** Enthält die Probe bei `addr` keine Nutzdaten? */
export const isEmptyProbe = (addr: number, b: Uint8Array) =>
  isErased(b) || (addr % BLOCK_SIZE === 0 && same(b, MARK_0)) || (addr % BLOCK_SIZE === 0x1000 && same(b, MARK_1000));
const checkAbort = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
};

export async function createBackup(link: AnytoneLink, radio: Identity, onProgress?: Progress, signal?: AbortSignal): Promise<Backup> {
  // 1. Abtasten – Blöcke, in denen schon Daten gefunden wurden, nicht weiter abtasten
  const used = new Set<number>();
  const probes = (SCAN_END - SCAN_START) / PROBE_STEP;
  let done = 0;
  for (let addr = SCAN_START; addr < SCAN_END; addr += PROBE_STEP, done++) {
    const block = addr - (addr % BLOCK_SIZE);
    if (used.has(block)) continue;
    checkAbort(signal);
    if (!isEmptyProbe(addr, await link.readBlock(addr, BLOCK))) used.add(block);
    if (done % 256 === 0) onProgress?.('scan', done, probes);
  }
  onProgress?.('scan', probes, probes);

  // 2. Belegte Blöcke vollständig lesen
  const blocks = [...used].sort((a, b) => a - b);
  const total = blocks.length * BLOCK_SIZE;
  const regions: Region[] = [];
  let read = 0;
  for (const addr of blocks) {
    const data = new Uint8Array(BLOCK_SIZE);
    for (let off = 0; off < BLOCK_SIZE; off += MAX_READ) {
      checkAbort(signal);
      data.set(await link.readBlock(addr + off, MAX_READ), off);
      read += MAX_READ;
      if (read % 0x2000 === 0) onProgress?.('read', read, total);
    }
    regions.push({ addr, data });
  }
  onProgress?.('read', total, total);

  return {
    createdAt: new Date().toISOString(),
    radio: { model: radio.model, variant: radio.variant, hardware: radio.hardware },
    regions,
  };
}

// ---- Datei: JSON mit Base64-Daten, lesbar auch für tools/*.py ----

function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function serializeBackup(b: Backup): string {
  return JSON.stringify({
    format: FORMAT,
    version: 1,
    createdAt: b.createdAt,
    radio: b.radio,
    regions: b.regions.map((r) => ({ addr: r.addr.toString(16).toUpperCase().padStart(8, '0'), data: toBase64(r.data) })),
  });
}

export function parseBackup(text: string): Backup {
  let j: unknown;
  try { j = JSON.parse(text); } catch { throw new Error(tr('Keine Anyway-Sicherungsdatei (kein gültiges JSON).', 'Not an Anyway backup file (no valid JSON).')); }
  const o = j as { format?: string; version?: number; createdAt?: string; radio?: Backup['radio']; regions?: { addr: string; data: string }[] };
  if (o.format !== FORMAT) throw new Error(tr('Keine Sicherungsdatei für das AT-D890UV.', 'Not a backup file for the AT-D890UV.'));
  if (o.version !== 1) throw new Error(tr(`Sicherungsformat Version ${o.version} wird nicht unterstützt.`, `Backup format version ${o.version} is not supported.`));
  return {
    createdAt: o.createdAt ?? '',
    radio: o.radio ?? { model: 'D890UV', variant: 0, hardware: '' },
    regions: (o.regions ?? []).map((r) => ({ addr: parseInt(r.addr, 16), data: fromBase64(r.data) })),
  };
}

/** Zugriff auf Adressen über alle Bereiche einer Sicherung. */
export class MemoryImage {
  private regions: Region[];
  constructor(regions: Region[]) {
    this.regions = [...regions].sort((a, b) => a.addr - b.addr);
  }
  /** `n` Bytes ab `addr`, oder null, wenn der Bereich nicht in der Sicherung liegt. */
  read(addr: number, n: number): Uint8Array | null {
    const r = this.regions.find((x) => addr >= x.addr && addr + n <= x.addr + x.data.length);
    return r ? r.data.subarray(addr - r.addr, addr - r.addr + n) : null;
  }
  get size() {
    return this.regions.reduce((s, r) => s + r.data.length, 0);
  }
}
