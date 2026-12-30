// Full backup of the AT-D890UV and the backup file format.
//
// Procedure (see docs/memory-map.md):
//  1. Scan: 16 bytes every 256 bytes between SCAN_START and SCAN_END.
//  2. Read every 64 KB block completely in which data shows up.
// This also catches data in the middle of a page whose beginning is empty.

import type { AnytoneLink } from '../radio/serial';
import { BLOCK, MAX_READ, type Identity } from '../radio/protocol';
import { tr } from '../i18n.svelte';

export const FORMAT = 'anyway.d890uv.backup';
export const SCAN_START = 0x00440000; // below: firmware resources
export const SCAN_END = 0x08000000; // only ff above that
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
// Empty, formatted blocks carry only marks: ten times 0x55 at +0, the bytes 0…9 at +0x1000.
const MARK_0 = [...Array(10).fill(0x55), ...Array(6).fill(0xff)];
const MARK_1000 = [...Array.from({ length: 10 }, (_, i) => i), ...Array(6).fill(0xff)];
const same = (b: Uint8Array, m: number[]) => b.length === m.length && b.every((x, i) => x === m[i]);
/** Does the sample at `addr` contain no user data? */
export const isEmptyProbe = (addr: number, b: Uint8Array) =>
  isErased(b) || (addr % BLOCK_SIZE === 0 && same(b, MARK_0)) || (addr % BLOCK_SIZE === 0x1000 && same(b, MARK_1000));
const checkAbort = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
};

export async function createBackup(link: AnytoneLink, radio: Identity, onProgress?: Progress, signal?: AbortSignal): Promise<Backup> {
  // 1. Scan – blocks in which data was already found are not scanned any further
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

  // 2. Read the used blocks completely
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

// ---- File: JSON with Base64 data, also readable for tools/*.py ----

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

/** Access by address across all regions of a backup. */
export class MemoryImage {
  private regions: Region[];
  constructor(regions: Region[]) {
    this.regions = [...regions].sort((a, b) => a.addr - b.addr);
  }
  /** `n` bytes from `addr`, or null if the range is not part of the backup. */
  read(addr: number, n: number): Uint8Array | null {
    const r = this.regions.find((x) => addr >= x.addr && addr + n <= x.addr + x.data.length);
    return r ? r.data.subarray(addr - r.addr, addr - r.addr + n) : null;
  }
  get size() {
    return this.regions.reduce((s, r) => s + r.data.length, 0);
  }
}
